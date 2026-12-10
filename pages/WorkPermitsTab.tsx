import React, { useState, useMemo, useCallback, useEffect } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Plus,
  Search,
  Trash2,
  Edit3,
  X,
  Printer,
  CheckCircle2,
  AlertTriangle,
  ArrowRightCircle,
  ScrollText,
  Layers,
  Zap,
  HardHat,
  PauseCircle,
  PlayCircle,
  CheckSquare,
  MapPin,
  Wrench,
  FileSignature,
  LayoutGrid,
  Table2,
  Eye,
  CalendarClock,
  Save,
  Compass,
  FileCheck2,
  Send,
  Lock,
  UserCheck,
  Stamp,
  Link2,
  ListChecks,
} from 'lucide-react';
import {
  Project,
  WorkPermit,
  WorkPermitCategory,
  WorkPermitChecklistResponse,
  ApprovalDetail,
  WorkflowStatus,
  WorkflowAction,
} from '../types';
import { WorkPermit as HseSafePermit } from '../types/hse';
import { OrganizationType, SystemUser } from '../systemAdminTypes';
import { WorkflowService } from '../services/workflowService';
import { NotificationService } from '../services/notificationService';
import { SystemAdminService } from '../services/systemAdminService';
import { DocumentCascadeService } from '../services/documentCascadeService';
import { HRService } from '../services/hrService';
import { HseService } from '../services/hseService';
import { DccService } from '../services/dccService';
import { DatabaseBackupService } from '../services/databaseBackupService';
import { ShamsiDatePicker } from '../components/ShamsiDatePicker';
import { formatUserDisplayFormal } from '../src/utils/userFormatter';
import WorkPermitsOfficialPrintModal, {
  WorkPermitsPrintModalInitialState,
} from '../src/components/technical-office/WorkPermitsOfficialPrintModal';
import {
  WorkPermitPrintEnrichedItem,
  WorkPermitWorkspaceInput,
} from '../services/workPermitsReportTemplate';
import {
  WorkflowCustodyBadge,
  WorkflowActionToolbar,
  WorkflowPipelineStepper,
} from '../src/components/workflow/WorkflowCustodyBadge';

export interface PermitCategoryConfig {
  id: WorkPermitCategory;
  label: string;
  shortLabel: string;
  enLabel: string;
  defaultRisk: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  requiredDisciplines: string[];
  requiresHseByDefault: boolean;
  requiresSurvey: boolean;
  requiresClashCheck: boolean;
  requiresConcretingSpecs?: boolean;
  defaultQcTests: string;
  checklist: string[];
}

export interface ConsultantChecklistTemplate {
  id: string;
  category?: WorkPermitCategory;
  operationTitle: string;
  items: string[];
  updatedBy?: string;
  updatedAt?: string;
}

export const ENHANCED_PERMIT_CATEGORIES: PermitCategoryConfig[] = [
  {
    id: 'CONCRETING',
    label: 'بتن‌ریزی سازه‌ای و فونداسیون',
    shortLabel: 'بتن‌ریزی',
    enLabel: 'Structural Concreting',
    defaultRisk: 'HIGH',
    requiredDisciplines: ['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'],
    requiresHseByDefault: true,
    requiresSurvey: true,
    requiresClashCheck: true,
    requiresConcretingSpecs: true,
    defaultQcTests: 'کنترل اسلامپ و دما، نمونه‌گیری بتن و کنترل قالب و آرماتور',
    checklist: [
      'کنترل آخرین ویرایش نقشه اجرایی مصوب (IFC)، ابعاد، آکس و تراز قالب‌بندی',
      'کنترل پیش‌نیازهای فنی، آرماتوربندی، کاور بتن و عدم تداخل اسلیوها/لوله‌های دفنی',
      'تامین الزامات ایمنی محیط کار، تجهیزات حفاظت فردی (PPE) و ضوابط HSE',
      'آمادگی کامل اکیپ اجرایی، ویبراتور، پمپ بتن و برنامه تامین مصالح پای کار',
    ],
  },
  {
    id: 'EXCAVATION',
    label: 'خاکبرداری، گودبرداری و تثبیت بستر',
    shortLabel: 'خاکبرداری و گود',
    enLabel: 'Excavation & Earthwork',
    defaultRisk: 'CRITICAL',
    requiredDisciplines: ['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'],
    requiresHseByDefault: true,
    requiresSurvey: true,
    requiresClashCheck: true,
    defaultQcTests: 'تراکم بستر، کنترل شیب و پایداری دیواره گود',
    checklist: [
      'کنترل نقشه اجرایی مصوب (IFC)، حدود گودبرداری و کدهای ارتفاعی نقشه‌برداری',
      'استعلام و اطمینان از عدم تداخل با تاسیسات زیرسطحی (کابل برق، لوله مکانیک/گاز/آب)',
      'تامین الزامات ایمنی گودبرداری، سازه نگهبان، حریم ایمن و ضوابط HSE',
      'آمادگی کامل ماشین‌آلات حفاری، اکیپ اجرایی و مسیر تردد ایمن',
    ],
  },
  {
    id: 'STEEL_STRUCTURE',
    label: 'نصب اسکلت فلزی، پیچ و جوش سازه‌ای',
    shortLabel: 'اسکلت فلزی',
    enLabel: 'Steel Structure Erection',
    defaultRisk: 'HIGH',
    requiredDisciplines: ['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'],
    requiresHseByDefault: true,
    requiresSurvey: true,
    requiresClashCheck: true,
    defaultQcTests: 'تست جوش (VT/UT)، کنترل گشتاور پیچ و شاقول‌گذاری',
    checklist: [
      'کنترل نقشه شاپ و اجرایی مصوب (IFC)، تراز بیس‌پلیت‌ها و انکربولت‌ها',
      'کنترل پیش‌نیازهای فنی جوشکاری (WPS)، اتصالات و عدم تداخل با تاسیسات',
      'تامین الزامات ایمنی کار در ارتفاع، کار گرم، باربرداری و ضوابط HSE',
      'آمادگی کامل اکیپ نصب، جرثقیل و تجهیزات اجرایی کالیبره پای کار',
    ],
  },
  {
    id: 'REBAR_FORMWORK',
    label: 'آرماتوربندی، قالب‌بندی و پیش‌تنیدگی',
    shortLabel: 'آرماتور و قالب',
    enLabel: 'Rebar & Formwork',
    defaultRisk: 'MEDIUM',
    requiredDisciplines: ['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'],
    requiresHseByDefault: true,
    requiresSurvey: true,
    requiresClashCheck: true,
    defaultQcTests: 'کنترل لیستوفر، قطر و فاصله میلگرد، کاور و شاقول قالب',
    checklist: [
      'تطبیق نقشه اجرایی مصوب (IFC)، لیستوفر آرماتور و پیاده‌سازی محورها',
      'هماهنگی و جاگذاری اقلام مدفون برق و مکانیک (اسلیو، ارت، لوله عبوری)',
      'تامین الزامات ایمنی کارگاه، مهار ایمن قالب‌ها و ضوابط HSE',
      'آمادگی کامل اکیپ آرماتوربند/قالب‌بند و تایید اصالت مصالح پای کار',
    ],
  },
  {
    id: 'PIPING_MECHANICAL',
    label: 'لوله‌گذاری، پایپینگ و تاسیسات مکانیکی',
    shortLabel: 'مکانیک و پایپینگ',
    enLabel: 'Piping & Mechanical',
    defaultRisk: 'HIGH',
    requiredDisciplines: ['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'],
    requiresHseByDefault: true,
    requiresSurvey: true,
    requiresClashCheck: true,
    defaultQcTests: 'تست فشار هیدرواستاتیک، کنترل شیب‌بندی و بازرسی جوش',
    checklist: [
      'کنترل نقشه ایزومتریک/پلان مصوب (IFC) و تراز و شیب مسیر لوله‌کشی',
      'کنترل عدم تداخل با المان‌های سازه‌ای (سیویل) و مسیرهای کابل‌کشی (برق)',
      'تامین الزامات ایمنی کار گرم / فضای بسته و ضوابط HSE',
      'آمادگی کامل اکیپ پایپینگ، تجهیزات تست و متریال استاندارد پای کار',
    ],
  },
  {
    id: 'ELECTRICAL',
    label: 'کابل‌کشی، ارتینگ و تجهیزات برقی',
    shortLabel: 'برق و ابزاردقیق',
    enLabel: 'Electrical & Instrumentation',
    defaultRisk: 'HIGH',
    requiredDisciplines: ['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'],
    requiresHseByDefault: true,
    requiresSurvey: false,
    requiresClashCheck: true,
    defaultQcTests: 'تست عایق (مگر)، تست پیوستگی و مقاومت سیستم ارت',
    checklist: [
      'کنترل نقشه اجرایی برق (IFC)، مسیر سینی کابل، ترانشه و تابلوها',
      'کنترل عدم تداخل با لوله‌کشی مکانیک و بازشوهای ابنیه/سازه',
      'تامین الزامات ایمنی الکتریکی، قفل‌گذاری (LOTO) و ضوابط HSE',
      'آمادگی کامل اکیپ برق، ابزار دقیق و متریال تاییدشده پای کار',
    ],
  },
  {
    id: 'ASPHALT_ROAD',
    label: 'زیرسازی، روسازی، جدول‌گذاری و آسفالت',
    shortLabel: 'روسازی و آسفالت',
    enLabel: 'Pavement & Asphalt',
    defaultRisk: 'MEDIUM',
    requiredDisciplines: ['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'],
    requiresHseByDefault: true,
    requiresSurvey: true,
    requiresClashCheck: true,
    defaultQcTests: 'تست تراکم لایه‌ها، دمای آسفالت و کنترل پروفیل طولی/عرضی',
    checklist: [
      'کنترل نقشه پروفیل مصوب (IFC) و تایید کدهای ارتفاعی توسط نقشه‌برداری',
      'اطمینان از تکمیل کلیه معابر تاسیساتی زیرزمینی (برق و مکانیک) قبل از روسازی',
      'تامین علائم ایمنی تردد ماشین‌آلات، حریم کارگاهی و ضوابط HSE',
      'آمادگی کامل فینیشر، غلتک‌ها، اکیپ اجرایی و مصالح استاندارد',
    ],
  },
  {
    id: 'FINISHING_INSULATION',
    label: 'عایق‌کاری، آب‌بندی و عملیات نازک‌کاری',
    shortLabel: 'عایق و نازک‌کاری',
    enLabel: 'Finishing & Waterproofing',
    defaultRisk: 'LOW',
    requiredDisciplines: ['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'],
    requiresHseByDefault: false,
    requiresSurvey: false,
    requiresClashCheck: true,
    defaultQcTests: 'تست آب‌بندی، کنترل ضخامت و کیفیت زیرسازی سطح',
    checklist: [
      'کنترل نقشه دیتیل اجرایی مصوب (IFC) و ترازهای معماری/نقشه‌برداری',
      'تایید اتمام و تست لوله‌کشی مکانیک و قوطی‌گذاری/کابل‌کشی برق پیش از پوشش',
      'تامین تهویه، ایمنی محیط کار و ضوابط HSE',
      'آمادگی کامل سطح زیرکار، اکیپ اجرایی و مصالح مصوب',
    ],
  },
  {
    id: 'COMMISSIONING',
    label: 'تست‌های فنی، پیش‌راه‌اندازی و تحویل',
    shortLabel: 'تست و پیش‌راه‌اندازی',
    enLabel: 'Testing & Commissioning',
    defaultRisk: 'CRITICAL',
    requiredDisciplines: ['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'],
    requiresHseByDefault: true,
    requiresSurvey: false,
    requiresClashCheck: true,
    defaultQcTests: 'چک‌لیست پیش‌راه‌اندازی، رفع پانچ‌لیست و تست عملکردی',
    checklist: [
      'کنترل مدارک آخرین وضعیت (As-Built / IFC) و دستورالعمل تست مصوب',
      'رفع کامل نواقص و تایید آمادگی مشترک سیویل، مکانیک و برق',
      'تامین ایمنی برق‌دار کردن / تست فشار (LOTO) و حضور واحد HSE',
      'آمادگی کامل تیم راه‌اندازی و تجهیزات اندازه‌گیری کالیبره',
    ],
  },
  {
    id: 'GENERAL',
    label: 'سایر عملیات مهندسی و اجرایی کارگاه',
    shortLabel: 'عملیات مهندسی',
    enLabel: 'General Engineering Operation',
    defaultRisk: 'MEDIUM',
    requiredDisciplines: ['Dcc', 'Surveyor', 'Civil', 'Mechanical', 'Electrical', 'Hse'],
    requiresHseByDefault: true,
    requiresSurvey: true,
    requiresClashCheck: true,
    defaultQcTests: 'بازرسی انطباق اجرایی با نقشه مصوب و مشخصات فنی',
    checklist: [
      'کنترل آخرین ویرایش نقشه اجرایی مصوب (IFC) و حدود و تراز نقشه‌برداری',
      'کنترل پیش‌نیازهای فنی و اطمینان از عدم تداخل بین سیویل، برق و مکانیک',
      'تامین الزامات ایمنی محیط کار، تجهیزات فردی (PPE) و ضوابط HSE',
      'آمادگی کامل اکیپ اجرایی، ماشین‌آلات و مصالح مورد نیاز پای کار',
    ],
  },
];

const LEGACY_CATEGORY_ALIASES: Record<string, { label: string; mapTo: WorkPermitCategory }> = {
  HOT_WORK: { label: 'عملیات جوشکاری / کار گرم', mapTo: 'STEEL_STRUCTURE' },
  HEIGHT: { label: 'عملیات ارتفاع / سازه', mapTo: 'REBAR_FORMWORK' },
  CONFINED_SPACE: { label: 'عملیات کانال و فضای بسته', mapTo: 'PIPING_MECHANICAL' },
  LIFTING: { label: 'نصب و باربرداری سنگین', mapTo: 'STEEL_STRUCTURE' },
  NIGHT_WORK: { label: 'عملیات اجرایی شیفت شب', mapTo: 'GENERAL' },
  CHEMICAL: { label: 'پوشش و مواد شیمیایی', mapTo: 'FINISHING_INSULATION' },
};

export const resolveCategoryConfig = (catId?: WorkPermitCategory): PermitCategoryConfig => {
  const direct = ENHANCED_PERMIT_CATEGORIES.find((c) => c.id === catId);
  if (direct) return direct;
  const alias = catId ? LEGACY_CATEGORY_ALIASES[catId] : undefined;
  if (alias) {
    const mapped =
      ENHANCED_PERMIT_CATEGORIES.find((c) => c.id === alias.mapTo) ||
      ENHANCED_PERMIT_CATEGORIES[ENHANCED_PERMIT_CATEGORIES.length - 1];
    return { ...mapped, shortLabel: alias.label.split(' ')[0] || mapped.shortLabel };
  }
  return ENHANCED_PERMIT_CATEGORIES[ENHANCED_PERMIT_CATEGORIES.length - 1];
};

// All 6 mandatory disciplines present in every engineering work permit
export const PERMIT_DISCIPLINES = [
  {
    key: 'Dcc',
    short: 'DCC / دفتر فنی',
    label: '۱. دفتر فنی و کنترل مدارک (DCC)',
    engRole: 'تایید اعتبار آخرین ویرایش نقشه اجرایی (IFC)',
    keywords: ['dcc', 'مدارک', 'مستندات', 'اسناد', 'آرشیو', 'دفتر فنی', 'کنترل پروژه'],
  },
  {
    key: 'Surveyor',
    short: 'نقشه‌برداری',
    label: '۲. نقشه‌برداری (Surveying)',
    engRole: 'کنترل مختصات، آکس، کد ارتفاعی و حدود اجرا',
    keywords: ['نقشه بردار', 'نقشه‌بردار', 'نقشه برداری', 'نقشه‌برداری', 'survey', 'مساح', 'توپوگرافی', 'ژئودزی'],
  },
  {
    key: 'Civil',
    short: 'عمران / سیویل',
    label: '۳. عمران و سازه (Civil)',
    engRole: 'کنترل سازه، قالب، آرماتور، بستر و ابنیه',
    keywords: ['عمران', 'سیویل', 'civil', 'سازه', 'ابنیه', 'ساختمان', 'بتن'],
  },
  {
    key: 'Mechanical',
    short: 'مکانیک',
    label: '۴. مکانیک و تاسیسات (Mechanical)',
    engRole: 'کنترل لوله‌کشی، اسلیوها و عدم تداخل مکانیکی',
    keywords: ['مکانیک', 'mechanical', 'تاسیسات', 'پایپینگ', 'لوله', 'تهویه'],
  },
  {
    key: 'Electrical',
    short: 'برق',
    label: '۵. برق و ابزار دقیق (Electrical)',
    engRole: 'کنترل ارتینگ، کاندوئیت‌ها و عدم تداخل برقی',
    keywords: ['برق', 'الکتریک', 'electrical', 'ابزار دقیق', 'الکترونیک', 'کابل'],
  },
  {
    key: 'Hse',
    short: 'ایمنی HSE',
    label: '۶. ایمنی و بهداشت (HSE)',
    engRole: 'تایید ایمنی محیط کار، تجهیزات فردی و مجوز HSE',
    keywords: ['hse', 'ایمنی', 'بهداشت', 'محیط زیست', 'safety'],
  },
];

const RISK_LEVEL_META: Record<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL', { label: string; badge: string }> = {
  LOW: { label: 'ریسک کم', badge: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  MEDIUM: { label: 'ریسک متوسط', badge: 'text-amber-800 bg-amber-50 border-amber-200' },
  HIGH: { label: 'حساس / بالا', badge: 'text-orange-800 bg-orange-50 border-orange-200' },
  CRITICAL: { label: 'حیاتی / Hold Point', badge: 'text-rose-800 bg-rose-50 border-rose-200' },
};

const toEngDigits = (str?: string): string =>
  String(str || '')
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d).toString())
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString());

const normalizeShamsiDateNum = (dateStr?: string): number => {
  const clean = toEngDigits(dateStr).replace(/[^\d/]/g, '').trim();
  const parts = clean.split('/').map((p) => parseInt(p, 10) || 0);
  if (parts.length !== 3 || parts[0] < 1300) return 0;
  return parts[0] * 10000 + parts[1] * 100 + parts[2];
};

const parseTimeMinutes = (t?: string, fallbackMins = 1020): number => {
  const clean = toEngDigits(t).trim();
  const m = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallbackMins;
  return Number(m[1]) * 60 + Number(m[2]);
};

export type EffectivePermitValidity =
  | 'VALID'
  | 'EXPIRING_SOON'
  | 'EXTENDED'
  | 'EXPIRED'
  | 'SUSPENDED'
  | 'CLOSED';

export const computeEffectivePermitValidity = (p: WorkPermit): EffectivePermitValidity => {
  if (p.closeOut?.isClosed || p.validityStatus === 'CLOSED') return 'CLOSED';
  if (p.validityStatus === 'SUSPENDED' || p.suspensionReason) return 'SUSPENDED';
  if (p.validityStatus === 'EXPIRED') return 'EXPIRED';

  const todayStr = new Date().toLocaleDateString('fa-IR');
  const todayNum = normalizeShamsiDateNum(todayStr);
  const permitEndNum = normalizeShamsiDateNum(p.endDate || p.date);
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const endMinutes = parseTimeMinutes(p.endTime, 17 * 60);

  if (permitEndNum > 0 && todayNum > 0) {
    if (permitEndNum < todayNum) return 'EXPIRED';
    if (permitEndNum === todayNum) {
      if (nowMinutes > endMinutes) return 'EXPIRED';
      if (endMinutes - nowMinutes <= 60) return 'EXPIRING_SOON';
    }
  }
  return p.validityStatus === 'EXTENDED' ? 'EXTENDED' : 'VALID';
};

const VALIDITY_META: Record<EffectivePermitValidity, { label: string; style: string }> = {
  VALID: { label: 'معتبر و مجاز به اجرا', style: 'text-emerald-800 bg-emerald-50 border-emerald-200' },
  EXPIRING_SOON: { label: 'نزدیک به انقضا', style: 'text-amber-800 bg-amber-50 border-amber-300' },
  EXTENDED: { label: 'تمدید شده', style: 'text-sky-800 bg-sky-50 border-sky-200' },
  EXPIRED: { label: 'منقضی شده', style: 'text-rose-800 bg-rose-50 border-rose-200' },
  SUSPENDED: { label: 'متوقف (Hold)', style: 'text-rose-900 bg-rose-100 border-rose-300' },
  CLOSED: { label: 'اختتام یافته (بسته شده)', style: 'text-stone-700 bg-stone-100 border-stone-300' },
};

export type HseGateStatus = 'NOT_REQUIRED' | 'MISSING_LINK' | 'HSE_BLOCKED' | 'HSE_PENDING' | 'HSE_CLEARED';

const HSE_GATE_META: Record<HseGateStatus, { label: string; style: string }> = {
  NOT_REQUIRED: { label: 'فاقد الزام مجوز خاص HSE', style: 'text-stone-600 bg-stone-50 border-stone-200' },
  MISSING_LINK: { label: 'در انتظار مجوز HSE', style: 'text-amber-800 bg-amber-50 border-amber-300' },
  HSE_BLOCKED: { label: 'مسدود توسط HSE', style: 'text-rose-800 bg-rose-50 border-rose-300' },
  HSE_PENDING: { label: 'مجوز HSE در جریان', style: 'text-sky-800 bg-sky-50 border-sky-200' },
  HSE_CLEARED: { label: 'ایمنی HSE تایید', style: 'text-emerald-800 bg-emerald-50 border-emerald-200' },
};

const emptyApproval = (): ApprovalDetail => ({
  isApproved: false,
  comment: '',
  approvalStatus: 'PENDING',
});

const loadSafeJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw && raw !== 'undefined' ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

const normPersian = (s?: string): string =>
  (s || '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .trim()
    .toLowerCase();

const buildInitialConsultantTemplates = (): ConsultantChecklistTemplate[] =>
  ENHANCED_PERMIT_CATEGORIES.map((c) => ({
    id: `tpl-${c.id}`,
    category: c.id,
    operationTitle: c.label,
    items: [...c.checklist],
    updatedBy: 'استاندارد پایه دستگاه نظارت',
  }));

/**
 * Determine which specific technical discipline(s) a user's jobTitle/department explicitly belongs to.
 * This ensures a Civil Engineer cannot approve Electrical or Mechanical, and vice-versa.
 */
export const detectUserExplicitDisciplines = (user: SystemUser): string[] => {
  const hrProfile = HRService.getUserHRProfile(user);
  const text = `${normPersian(hrProfile?.personnel?.jobTitle || user.jobTitle)} ${normPersian(
    hrProfile?.personnel?.department || user.department,
  )}`;
  const matched: string[] = [];
  PERMIT_DISCIPLINES.forEach((d) => {
    if (d.keywords.some((kw) => text.includes(normPersian(kw)))) {
      matched.push(d.key);
    }
  });
  return matched;
};

export const isUserSiteOrProjectManager = (user?: SystemUser | null): boolean => {
  if (!user) return false;
  if (user.role === 'SYSTEM_ADMIN' || user.role === 'ORG_ADMIN' || user.role === 'ORG_MANAGER') {
    return true;
  }
  const hrProfile = HRService.getUserHRProfile(user);
  const combined = `${normPersian(hrProfile?.personnel?.jobTitle || user.jobTitle)} ${normPersian(
    hrProfile?.personnel?.jobLevel || user.jobLevel,
  )}`;
  return (
    combined.includes('مدیر پروژه') ||
    combined.includes('سرپرست کارگاه') ||
    combined.includes('رئیس کارگاه') ||
    combined.includes('مدیر کارگاه') ||
    combined.includes('سرپرست نظارت') ||
    combined.includes('رئیس دستگاه نظارت') ||
    combined.includes('سرپرست دستگاه نظارت') ||
    combined.includes('مدیر طرح')
  );
};

export interface WorkPermitsTabProps {
  selectedProjectId: string;
  currentProject?: Project;
  workPermits?: WorkPermit[];
  setWorkPermits?: React.Dispatch<React.SetStateAction<WorkPermit[]>>;
  cbsNodes?: any[];
  currentUser?: SystemUser | null;
  orgUsers?: SystemUser[];
  openWorkflowModal?: (item: any, action: WorkflowAction) => void;
  handlePrintOfficial?: (type: string, data?: any) => void;
  onOpenHistory?: (item: any) => void;
  highlightedRecordId?: string | null;
  canCreate?: boolean;
  unreadRecordIds?: Set<string>;
  onRecordClick?: (recordId: string) => void;
}

export const WorkPermitsTab: React.FC<WorkPermitsTabProps> = ({
  selectedProjectId,
  currentProject,
  workPermits: propPermits,
  setWorkPermits: propSetPermits,
  cbsNodes: propCbsNodes,
  currentUser,
  openWorkflowModal,
  onOpenHistory,
  highlightedRecordId,
  canCreate: propCanCreate,
  unreadRecordIds,
  onRecordClick,
}) => {
  const [internalPermits, setInternalPermits] = useState<WorkPermit[]>(() =>
    loadSafeJson<WorkPermit[]>('hamyar_permits', []),
  );
  const workPermits = propPermits !== undefined ? propPermits : internalPermits;

  const [internalCbsNodes, setInternalCbsNodes] = useState<any[]>(() =>
    loadSafeJson<any[]>('hamyar_cbs_nodes', []),
  );
  const cbsNodes = propCbsNodes !== undefined ? propCbsNodes : internalCbsNodes;

  const [consultantChecklists, setConsultantChecklists] = useState<ConsultantChecklistTemplate[]>(() =>
    loadSafeJson<ConsultantChecklistTemplate[]>(
      'hamyar_permit_consultant_checklists',
      buildInitialConsultantTemplates(),
    ),
  );

  const persistConsultantChecklists = useCallback((next: ConsultantChecklistTemplate[]) => {
    setConsultantChecklists(next);
    localStorage.setItem('hamyar_permit_consultant_checklists', JSON.stringify(next));
  }, []);

  const [hseSafePermits, setHseSafePermits] = useState<HseSafePermit[]>(() =>
    HseService.getWorkPermits(selectedProjectId),
  );
  const [dccDocs, setDccDocs] = useState<any[]>(() =>
    DccService.getApprovedOrLatestDrawings(selectedProjectId),
  );
  const [estimates, setEstimates] = useState<any[]>(() =>
    loadSafeJson<any[]>('hamyar_estimates', []),
  );
  const [allSystemUsers, setAllSystemUsers] = useState<SystemUser[]>(() =>
    SystemAdminService.getUsers(),
  );
  const [allOrgs, setAllOrgs] = useState(() => SystemAdminService.getOrganizations());

  const refreshCrossRefs = useCallback(() => {
    setHseSafePermits(HseService.getWorkPermits(selectedProjectId));
    setDccDocs(DccService.getApprovedOrLatestDrawings(selectedProjectId));
    setEstimates(loadSafeJson<any[]>('hamyar_estimates', []));
    setInternalCbsNodes(loadSafeJson<any[]>('hamyar_cbs_nodes', []));
    setAllSystemUsers(SystemAdminService.getUsers());
    setAllOrgs(SystemAdminService.getOrganizations());
  }, [selectedProjectId]);

  useEffect(() => {
    refreshCrossRefs();
    const evs = [
      'storage',
      'permits-updated',
      'hse-records-updated',
      'cbs-nodes-updated',
      'drawings-updated',
      'dcc-documents-updated',
    ];
    evs.forEach((ev) => window.addEventListener(ev, refreshCrossRefs));
    return () => {
      evs.forEach((ev) => window.removeEventListener(ev, refreshCrossRefs));
    };
  }, [refreshCrossRefs]);

  const persistPermits = useCallback(
    (updater: WorkPermit[] | ((prev: WorkPermit[]) => WorkPermit[]), touchedPermit?: WorkPermit) => {
      const resolveNext = (prev: WorkPermit[]) => (typeof updater === 'function' ? updater(prev) : updater);
      // Always read the freshest list from localStorage first to avoid stale closure overwrites across users/tabs
      const storedNow = loadSafeJson<WorkPermit[]>('hamyar_permits', []);
      const baseList =
        storedNow.length > 0
          ? storedNow
          : propPermits !== undefined
            ? propPermits
            : internalPermits;
      const nowTs = Date.now();
      const rawNext = resolveNext(baseList);

      // Preserve any concurrent discipline approvals recorded in storedNow while stamping updatedAt
      const storedMap = new Map<string, WorkPermit>();
      storedNow.forEach((sp) => {
        if (sp?.id) storedMap.set(sp.id, sp);
      });

      const next = rawNext.map((item) => {
        if (!item?.id) return item;
        const isTouched = Boolean(touchedPermit && touchedPermit.id === item.id);
        const storedItem = storedMap.get(item.id);
        if (!storedItem && !isTouched) return item;

        const mergedItem: any = {
          ...(storedItem || {}),
          ...item,
          ...(isTouched ? { updatedAt: nowTs } : {}),
        };

        // Never allow an untouched discipline field to erase an already-decided discipline from another user
        // unless it was explicitly reopened by a manager or reset by a return-to-contractor action.
        if (storedItem) {
          const itemStatusUpper = String(item.workflowStatus || item.status || '').toUpperCase();
          const isReturnedToContractor = itemStatusUpper === 'REJECTED';
          PERMIT_DISCIPLINES.forEach((d) => {
            (['contractor', 'consultant'] as const).forEach((orgPref) => {
              if (isReturnedToContractor && orgPref === 'consultant') return;
              const dk = `${orgPref}${d.key}` as keyof WorkPermit;
              const storedDet = storedItem[dk] as ApprovalDetail | undefined;
              const incDet = item[dk] as ApprovalDetail | undefined;
              const storedDecidedAt = Number((storedDet as any)?.decidedAt || 0);
              const incDecidedAt = Number((incDet as any)?.decidedAt || 0);
              const wasExplicitlyReopened = Boolean(
                (incDet as any)?.reopenedByManager && incDecidedAt >= storedDecidedAt,
              );
              if (
                (storedDet?.isApproved || storedDet?.approvalStatus === 'REJECTED') &&
                !wasExplicitlyReopened &&
                !incDet?.isApproved &&
                incDet?.approvalStatus !== 'REJECTED'
              ) {
                mergedItem[dk] = storedDet;
              }
            });
          });
        }

        // If all 6 contractor disciplines are approved while the permit is in active Contractor stage
        // (NOT REJECTED / returned by Consultant!), ensure no specialist assigneeId lingers.
        const mergedStatus = String(mergedItem.workflowStatus || mergedItem.status || '').toUpperCase();
        const isContractorStage =
          !mergedStatus ||
          mergedStatus === WorkflowStatus.DRAFT ||
          mergedStatus === WorkflowStatus.IN_REVIEW ||
          mergedStatus === WorkflowStatus.APPROVED_INTERNAL;
        const allContApproved = PERMIT_DISCIPLINES.every((d) =>
          Boolean((mergedItem[`contractor${d.key}`] as ApprovalDetail | undefined)?.isApproved),
        );
        if (isContractorStage && allContApproved) {
          mergedItem.assigneeId = '';
          mergedItem.assigneeName = '';
          mergedItem.disciplineRoutingStage = 'CONTRACTOR_MANAGER';
          if (
            mergedStatus === WorkflowStatus.DRAFT ||
            mergedStatus === WorkflowStatus.IN_REVIEW
          ) {
            mergedItem.status = WorkflowStatus.APPROVED_INTERNAL;
            mergedItem.workflowStatus = WorkflowStatus.APPROVED_INTERNAL;
          }
        }
        return mergedItem as WorkPermit;
      });

      localStorage.setItem('hamyar_permits', JSON.stringify(next));
      if (propSetPermits) {
        propSetPermits(next);
      } else {
        setInternalPermits(next);
      }
      if (touchedPermit) {
        HseService.syncExecPermitToHse(touchedPermit);
      }
      window.dispatchEvent(new Event('permits-updated'));
      void DatabaseBackupService.flushPendingSync(['hamyar_permits']);
    },
    [propPermits, propSetPermits, internalPermits],
  );

  const userHrProfile = useMemo(
    () => (currentUser ? HRService.getUserHRProfile(currentUser) : null),
    [currentUser],
  );
  const userOrgType =
    userHrProfile?.orgType ||
    (currentUser?.orgId ? SystemAdminService.getOrganization(currentUser.orgId)?.type : undefined);

  const isContractorOrAdmin =
    !currentUser || currentUser.role === 'SYSTEM_ADMIN' || userOrgType === OrganizationType.CONTRACTOR;
  const isConsultantOrAdmin =
    currentUser?.role === 'SYSTEM_ADMIN' || userOrgType === OrganizationType.CONSULTANT;
  const canCreate = propCanCreate !== undefined ? propCanCreate : isContractorOrAdmin;
  const isCurrentUserSiteOrPM = useMemo(() => isUserSiteOrProjectManager(currentUser), [currentUser]);

  const currentUserDetectedDisciplines = useMemo(
    () => (currentUser ? detectUserExplicitDisciplines(currentUser) : []),
    [currentUser],
  );
  const currentUserDetectedDisciplineLabels = useMemo(
    () =>
      currentUserDetectedDisciplines
        .map((k) => PERMIT_DISCIPLINES.find((d) => d.key === k)?.short || k)
        .join('، '),
    [currentUserDetectedDisciplines],
  );

  /**
   * Look up a Consultant-defined checklist template matching an operation title or category
   */
  const findMatchingConsultantChecklist = useCallback(
    (operationTitle?: string, catId?: WorkPermitCategory): ConsultantChecklistTemplate | undefined => {
      const cleanOp = normPersian(operationTitle);
      if (cleanOp) {
        const exactByTitle = consultantChecklists.find(
          (tpl) => normPersian(tpl.operationTitle) === cleanOp,
        );
        if (exactByTitle) return exactByTitle;

        const matchingStdCat = ENHANCED_PERMIT_CATEGORIES.find(
          (c) => normPersian(c.label) === cleanOp || normPersian(c.shortLabel) === cleanOp,
        );
        if (matchingStdCat) {
          const byCat = consultantChecklists.find((tpl) => tpl.category === matchingStdCat.id);
          if (byCat) return byCat;
        }
      }
      if (catId && !cleanOp) {
        return consultantChecklists.find((tpl) => tpl.category === catId);
      }
      return undefined;
    },
    [consultantChecklists],
  );

  /**
   * Filter eligible users in a given organization (CONTRACTOR or CONSULTANT) for a specific discipline.
   */
  const getEligibleOrgUsersForDiscipline = useCallback(
    (orgTypeTarget: OrganizationType, disciplineKey: string): SystemUser[] => {
      // Strictly scope to the participating organization for the selected project (or current user's org when matching type)
      const participating = SystemAdminService.resolveProjectParticipatingOrgs(
        currentProject || { id: selectedProjectId },
      );
      const projectTargetOrg =
        orgTypeTarget === OrganizationType.CONSULTANT
          ? participating.consultantOrg
          : orgTypeTarget === OrganizationType.EMPLOYER
            ? participating.employerOrg
            : participating.contractorOrg;

      const currentUserMatchesType =
        currentUser?.orgId &&
        allOrgs.some((o) => o.id === currentUser.orgId && o.type === orgTypeTarget);

      let targetOrgIds: string[] = [];
      if (currentUserMatchesType && currentUser?.orgId) {
        targetOrgIds = [currentUser.orgId];
      } else if (projectTargetOrg?.id) {
        targetOrgIds = [projectTargetOrg.id];
      } else {
        targetOrgIds = allOrgs.filter((o) => o.type === orgTypeTarget).map((o) => o.id);
      }

      const orgScopedUsers = allSystemUsers.filter(
        (u) =>
          u.isActive !== false &&
          targetOrgIds.includes(u.orgId) &&
          (!u.projectIds ||
            u.projectIds.length === 0 ||
            u.projectIds.includes(String(selectedProjectId))),
      );

      // Prioritize subordinate non-manager specialists first so auto-selection never picks the PM/Site Manager
      // while keeping ALL org experts selectable in the dropdown.
      const exactNonManagers: SystemUser[] = [];
      const generalNonManagers: SystemUser[] = [];
      const otherNonManagers: SystemUser[] = [];
      const managersMatching: SystemUser[] = [];
      const otherManagers: SystemUser[] = [];

      orgScopedUsers.forEach((u) => {
        const isMgr = isUserSiteOrProjectManager(u);
        const explicitDiscs = detectUserExplicitDisciplines(u);
        if (!isMgr) {
          if (explicitDiscs.includes(disciplineKey)) {
            exactNonManagers.push(u);
          } else if (explicitDiscs.length === 0) {
            generalNonManagers.push(u);
          } else {
            otherNonManagers.push(u);
          }
        } else {
          if (explicitDiscs.includes(disciplineKey)) {
            managersMatching.push(u);
          } else {
            otherManagers.push(u);
          }
        }
      });

      return [
        ...exactNonManagers,
        ...generalNonManagers,
        ...otherNonManagers,
        ...managersMatching,
        ...otherManagers,
      ];
    },
    [allOrgs, allSystemUsers, selectedProjectId, currentProject, currentUser],
  );

  /**
   * Can `currentUser` approve `disciplineKey` for `orgTab` ('contractor' | 'consultant') on `permit`?
   * - Strictly locked once a decision (Approved / No-Clash / Rejected) has been recorded on that discipline,
   *   unless re-opened / re-dispatched by the Site Manager or Project Manager before sending to Consultant!
   * - Enforces active organization custody (Contractor disciplines only in Contractor court; Consultant disciplines only in Consultant court after Consultant Manager dispatches).
   */
  const canUserApproveDisciplineRow = useCallback(
    (
      permitObj: Partial<WorkPermit>,
      orgTab: 'contractor' | 'consultant',
      disciplineKey: string,
    ): { allowed: boolean; reason: string; isManagerOverride?: boolean } => {
      if (!currentUser) return { allowed: false, reason: 'کاربر وارد نشده است' };

      const st = WorkflowService.getStatus(permitObj as any);
      const isIssued =
        Boolean(permitObj.isFinalFrozen) ||
        st === WorkflowStatus.APPROVED_BY_CONSULTANT ||
        st === WorkflowStatus.APPROVED_BY_EMPLOYER;
      if (isIssued) {
        return { allowed: false, reason: 'مجوز کار صادر نهایی شده و غیرقابل تغییر است' };
      }

      if (orgTab === 'contractor') {
        if (st === WorkflowStatus.SENT_TO_CONSULTANT || st === WorkflowStatus.IN_CONSULTANT_REVIEW) {
          return { allowed: false, reason: 'سند به سازمان مهندس مشاور ارسال شده و دیسیپلین‌های پیمانکار قفل است' };
        }
        // Returned permits enter Contractor Site Manager / Project Manager's cartable first
        if (
          st === WorkflowStatus.REJECTED &&
          permitObj.disciplineRoutingStage === 'CONTRACTOR_MANAGER' &&
          !isCurrentUserSiteOrPM &&
          currentUser.role !== 'SYSTEM_ADMIN'
        ) {
          return {
            allowed: false,
            reason: 'سند عودت شده در کارتابل سرپرست کارگاه / مدیر پروژه پیمانکار جهت بررسی و تصمیم‌گیری قرار دارد',
          };
        }
      } else {
        if (
          st === WorkflowStatus.DRAFT ||
          st === WorkflowStatus.IN_REVIEW ||
          st === WorkflowStatus.APPROVED_INTERNAL ||
          st === WorkflowStatus.REJECTED
        ) {
          return {
            allowed: false,
            reason: 'سند در کارتابل سازمان پیمانکار است (هنوز به مشاور ارسال نشده یا عودت داده شده است)',
          };
        }
        // In Consultant stage: if still in Consultant PM/Supervision Manager inbox before being dispatched to Consultant discipline supervisors
        if (
          st === WorkflowStatus.SENT_TO_CONSULTANT &&
          permitObj.disciplineRoutingStage !== 'CONSULTANT_DISCIPLINES' &&
          !isCurrentUserSiteOrPM &&
          currentUser.role !== 'SYSTEM_ADMIN'
        ) {
          return {
            allowed: false,
            reason: 'در انتظار بررسی اولیه و ارجاع به ناظران دیسیپلین توسط سرپرست نظارت / مدیر پروژه مشاور',
          };
        }
      }

      const fieldKey = `${orgTab}${disciplineKey}` as keyof WorkPermit;
      const detail = permitObj[fieldKey] as ApprovalDetail | undefined;

      // Once a discipline is signed/approved OR rejected, hide/lock the decision buttons for ALL users
      // until the Site Manager or Project Manager explicitly re-opens / re-dispatches that discipline.
      if (detail?.isApproved || detail?.approvalStatus === 'REJECTED') {
        return {
          allowed: false,
          reason: detail?.isApproved
            ? `امضا و تایید شده توسط ${detail.userName || 'کارشناس دیسیپلین'} — جهت تغییر رای نیاز به ارجاع مجدد توسط سرپرست کارگاه/مدیر پروژه است`
            : `رد شده توسط ${detail?.userName || 'کارشناس دیسیپلین'} — جهت ثبت رای جدید نیاز به ارجاع مجدد توسط سرپرست کارگاه/مدیر پروژه است`,
        };
      }

      if (currentUser.role === 'SYSTEM_ADMIN') {
        return { allowed: true, reason: 'مدیر سیستم', isManagerOverride: true };
      }

      const requiredOrgType =
        orgTab === 'contractor' ? OrganizationType.CONTRACTOR : OrganizationType.CONSULTANT;
      if (userOrgType !== requiredOrgType) {
        return {
          allowed: false,
          reason: orgTab === 'contractor' ? 'مخصوص سازمان پیمانکار' : 'مخصوص سازمان مهندس مشاور',
        };
      }

      // Site Manager / Project Manager responsibility override: can approve any undecided discipline in their own organization
      if (isCurrentUserSiteOrPM) {
        return {
          allowed: true,
          reason:
            orgTab === 'contractor'
              ? 'اختیار تایید مستقیم با مسئولیت سرپرست کارگاه / مدیر پروژه پیمانکار'
              : 'اختیار تایید مستقیم با مسئولیت سرپرست دستگاه نظارت / مدیر پروژه مشاور',
          isManagerOverride: true,
        };
      }

      // 1. Explicit manager assignment takes priority over job-title keyword lockout
      //    so an expert explicitly chosen by their manager ALWAYS receives approval authority.
      if (detail?.assignedUserId) {
        if (detail.assignedUserId === currentUser.id) {
          return { allowed: true, reason: 'ارجاع شده به شما جهت تایید دیسیپلین' };
        }
        return {
          allowed: false,
          reason: `ارجاع شده به: ${detail.assignedUserName || 'کارشناس دیگر'}`,
        };
      }

      // 2. If unassigned, enforce specialty keyword matching
      const explicitDiscs = detectUserExplicitDisciplines(currentUser);
      if (explicitDiscs.length > 0 && !explicitDiscs.includes(disciplineKey)) {
        const discMeta = PERMIT_DISCIPLINES.find((d) => d.key === disciplineKey);
        return {
          allowed: false,
          reason: `قفل تخصصی: تخصص شما (${currentUserDetectedDisciplineLabels || 'سایر'}) با دیسیپلین «${discMeta?.short || disciplineKey}» منطبق نیست`,
        };
      }

      if (explicitDiscs.includes(disciplineKey)) {
        return { allowed: true, reason: 'منطبق با تخصص دیسیپلین شما' };
      }

      return {
        allowed: false,
        reason: 'ابتدا باید کارشناس این دیسیپلین انتخاب شود یا توسط سرپرست کارگاه تایید گردد',
      };
    },
    [currentUser, userOrgType, isCurrentUserSiteOrPM, currentUserDetectedDisciplineLabels],
  );

  const projectPermits = useMemo(
    () =>
      workPermits.filter((p) => {
        if (String(p.projectId) !== String(selectedProjectId)) return false;
        if (!currentUser || currentUser.role === 'SYSTEM_ADMIN') return true;
        const st = WorkflowService.getStatus(p);

        if (userOrgType === OrganizationType.CONSULTANT) {
          // If the permit is in Contractor's court (DRAFT, IN_REVIEW, APPROVED_INTERNAL)
          // or was returned by Consultant to Contractor (REJECTED), it exits the Consultant user's cartable completely.
          if (
            st === WorkflowStatus.DRAFT ||
            st === WorkflowStatus.IN_REVIEW ||
            st === WorkflowStatus.APPROVED_INTERNAL ||
            st === WorkflowStatus.REJECTED
          ) {
            return false;
          }
          // Step 1 in Consultant org: When first sent to Consultant (SENT_TO_CONSULTANT) before Consultant PM/Supervision Manager dispatches it
          // to Consultant discipline engineers, only the Consultant PM / Supervision Manager sees it in their inbox.
          if (
            st === WorkflowStatus.SENT_TO_CONSULTANT &&
            p.disciplineRoutingStage !== 'CONSULTANT_DISCIPLINES' &&
            !isCurrentUserSiteOrPM
          ) {
            return false;
          }
        } else if (userOrgType === OrganizationType.EMPLOYER) {
          if (
            st !== WorkflowStatus.APPROVED_BY_CONSULTANT &&
            st !== WorkflowStatus.SENT_TO_EMPLOYER &&
            st !== WorkflowStatus.IN_EMPLOYER_REVIEW &&
            st !== WorkflowStatus.APPROVED_BY_EMPLOYER &&
            !p.isFinalFrozen
          ) {
            return false;
          }
        }
        return true;
      }),
    [workPermits, selectedProjectId, currentUser, userOrgType, isCurrentUserSiteOrPM],
  );
  const projectWbsNodes = useMemo(
    () => cbsNodes.filter((n) => String(n.projectId) === String(selectedProjectId)),
    [cbsNodes, selectedProjectId],
  );
  const projectEstimates = useMemo(
    () => estimates.filter((e) => String(e.projectId || '1') === String(selectedProjectId)),
    [estimates, selectedProjectId],
  );
  const projectIfcDrawings = useMemo(
    () =>
      dccDocs.filter(
        (d) =>
          (!d.projectId || String(d.projectId) === String(selectedProjectId)) &&
          !d.isSuperseded,
      ),
    [dccDocs, selectedProjectId],
  );

  /**
   * Evaluate Prerequisite Permit Gate (منوط بودن مجوز شروع کار به تایید مرحله قبلی و چک‌لیست‌های آن)
   */
  const evaluatePrerequisitePermit = useCallback(
    (
      p: Partial<WorkPermit>,
    ): {
      hasPrerequisite: boolean;
      prereqPermit?: WorkPermit;
      isCleared: boolean;
      reason: string;
    } => {
      if (!p.prerequisitePermitId && !p.prerequisitePermitNumber) {
        return {
          hasPrerequisite: false,
          isCleared: true,
          reason: 'اولین مرحله عملیات (فاقد مجوز پیش‌نیاز)',
        };
      }
      const prereq = projectPermits.find(
        (x) =>
          (p.prerequisitePermitId && x.id === p.prerequisitePermitId) ||
          (p.prerequisitePermitNumber && x.number === p.prerequisitePermitNumber),
      );
      if (!prereq) {
        return {
          hasPrerequisite: true,
          isCleared: false,
          reason: `مجوز پیش‌نیاز (${p.prerequisitePermitNumber || p.prerequisitePermitId}) در لیست مجوزهای پروژه یافت نشد`,
        };
      }
      const prereqChecklist = prereq.checklistResponses || [];
      const allChecklistPassed =
        prereqChecklist.length > 0 && prereqChecklist.every((c) => c.status === 'YES');
      const prereqStatus = WorkflowService.getStatus(prereq);
      const isPrereqIssued =
        prereq.isFinalFrozen ||
        prereqStatus === WorkflowStatus.APPROVED_BY_CONSULTANT ||
        prereqStatus === WorkflowStatus.APPROVED_BY_EMPLOYER;

      if (!allChecklistPassed) {
        const passedCnt = prereqChecklist.filter((c) => c.status === 'YES').length;
        return {
          hasPrerequisite: true,
          prereqPermit: prereq,
          isCleared: false,
          reason: `چک‌لیست‌های مجوز مرحله قبلی «${prereq.number}» (${prereq.operationTypeCustom || prereq.description}) هنوز کامل تایید نشده است (${passedCnt} از ${prereqChecklist.length})`,
        };
      }
      if (!isPrereqIssued) {
        return {
          hasPrerequisite: true,
          prereqPermit: prereq,
          isCleared: false,
          reason: `مجوز مرحله قبلی «${prereq.number}» (${prereq.operationTypeCustom || prereq.description}) هنوز توسط مهندس مشاور تایید نهایی و صادر نشده است`,
        };
      }
      return {
        hasPrerequisite: true,
        prereqPermit: prereq,
        isCleared: true,
        reason: `مجوز مرحله قبلی «${prereq.number}» و تمامی چک‌لیست‌های آن تایید شده است ✓`,
      };
    },
    [projectPermits],
  );

  const resolveHseLinkInfo = useCallback(
    (p: Partial<WorkPermit>): { status: HseGateStatus; hsePermit?: HseSafePermit } => {
      const matched = hseSafePermits.find(
        (h) =>
          (p.linkedHsePermitId && h.id === p.linkedHsePermitId) ||
          (p.linkedHsePermitNumber && h.permitNumber === p.linkedHsePermitNumber),
      );
      const catCfg = resolveCategoryConfig(p.category);
      const isRequired = p.requiresHsePermit ?? catCfg.requiresHseByDefault;

      if (!matched) {
        return { status: isRequired ? 'MISSING_LINK' : 'NOT_REQUIRED' };
      }
      const hseVal = matched.validityStatus || 'ACTIVE';
      if (
        hseVal === 'SUSPENDED' ||
        hseVal === 'SUSPENDED_SWO' ||
        hseVal === 'EXPIRED' ||
        matched.workflowStatus === WorkflowStatus.REJECTED
      ) {
        return { status: 'HSE_BLOCKED', hsePermit: matched };
      }
      if (hseVal === 'CLOSED') {
        return { status: p.closeOut?.isClosed ? 'HSE_CLEARED' : 'HSE_BLOCKED', hsePermit: matched };
      }
      return { status: 'HSE_CLEARED', hsePermit: matched };
    },
    [hseSafePermits],
  );

  // View state & filters
  const [viewMode, setViewMode] = useState<'TABLE' | 'LIVE_BOARD'>('TABLE');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [validityFilter, setValidityFilter] = useState<string>('ALL');
  const [workflowFilter, setWorkflowFilter] = useState<string>('ALL');
  const [onlyPendingMyAction, setOnlyPendingMyAction] = useState<boolean>(false);

  const [notice, setNotice] = useState<{ message: string; type: 'success' | 'warning' | 'error' } | null>(null);
  const showNotice = (message: string, type: 'success' | 'warning' | 'error' = 'success') => {
    setNotice({ message, type });
    setTimeout(() => {
      setNotice((prev) => (prev?.message === message ? null : prev));
    }, 5500);
  };

  // Enrich permits with 6/6 discipline progress, prerequisite status, and action flags
  const enrichedPermits = useMemo(() => {
    const todayNum = normalizeShamsiDateNum(new Date().toLocaleDateString('fa-IR'));
    const orgPrefix: 'contractor' | 'consultant' =
      userOrgType === OrganizationType.CONSULTANT ? 'consultant' : 'contractor';

    return projectPermits.map((p) => {
      const catCfg = resolveCategoryConfig(p.category);
      const operationLabel = p.operationTypeCustom?.trim() || catCfg.label;
      const operationShortLabel = p.operationTypeCustom?.trim() || catCfg.shortLabel;
      const effectiveValidity = computeEffectivePermitValidity(p);
      const st = WorkflowService.getStatus(p);
      const isIssuedAndApproved =
        p.isFinalFrozen ||
        st === WorkflowStatus.APPROVED_BY_CONSULTANT ||
        st === WorkflowStatus.APPROVED_BY_EMPLOYER;

      const isActiveToday =
        isIssuedAndApproved &&
        (effectiveValidity === 'VALID' || effectiveValidity === 'EXPIRING_SOON' || effectiveValidity === 'EXTENDED') &&
        normalizeShamsiDateNum(p.date) <= todayNum &&
        normalizeShamsiDateNum(p.endDate || p.date) >= todayNum;

      const hseLink = resolveHseLinkInfo(p);
      const prereqGate = evaluatePrerequisitePermit(p);

      // Count 6/6 Contractor and 6/6 Consultant discipline approvals
      const contractorApprovedCount = PERMIT_DISCIPLINES.filter(
        (d) => !!(p[`contractor${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined)?.isApproved,
      ).length;
      const consultantApprovedCount = PERMIT_DISCIPLINES.filter(
        (d) => !!(p[`consultant${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined)?.isApproved,
      ).length;
      const allContractorDiscApproved = contractorApprovedCount === 6;
      const allConsultantDiscApproved = consultantApprovedCount === 6;

      // Check which discipline(s) the current user can immediately approve on this permit
      const myPendingDisciplines =
        currentUser && !isIssuedAndApproved
          ? PERMIT_DISCIPLINES.filter((d) => {
              const detail = p[`${orgPrefix}${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
              if (detail?.isApproved || detail?.approvalStatus === 'REJECTED') return false;
              const check = canUserApproveDisciplineRow(p, orgPrefix, d.key);
              if (check.isManagerOverride && detail?.assignedUserId && detail.assignedUserId !== currentUser.id) {
                return false; // Don't clutter row with 6 mini buttons for manager; manager gets the 1-click "Approve All 6" button!
              }
              return check.allowed;
            })
          : [];

      const isLockedForSender =
        !!currentUser && WorkflowService.isWorkPermitLockedForSender(p, currentUser);

      // Keep SENT_TO_CONSULTANT & IN_CONSULTANT_REVIEW permits visible in Consultant PM / Supervision Manager's
      // active cartable tracking even after dispatching to subordinate Consultant discipline experts!
      const pendingConsultantManagerTracking =
        !isIssuedAndApproved &&
        (userOrgType === OrganizationType.CONSULTANT || currentUser?.role === 'SYSTEM_ADMIN') &&
        isCurrentUserSiteOrPM &&
        (st === WorkflowStatus.SENT_TO_CONSULTANT || st === WorkflowStatus.IN_CONSULTANT_REVIEW);

      // Keep returned (REJECTED) permits directly in Contractor Site Manager / Project Manager's active cartable
      const pendingContractorManagerReturned =
        !isIssuedAndApproved &&
        (userOrgType === OrganizationType.CONTRACTOR || currentUser?.role === 'SYSTEM_ADMIN') &&
        isCurrentUserSiteOrPM &&
        st === WorkflowStatus.REJECTED;

      const pendingWorkflow =
        !isLockedForSender &&
        !!currentUser &&
        (pendingConsultantManagerTracking ||
          pendingContractorManagerReturned ||
          WorkflowService.getAvailableActions(p, currentUser, userOrgType).length > 0);

      const needsMyAction = isLockedForSender
        ? false
        : myPendingDisciplines.length > 0 || pendingWorkflow;

      const checklistItems = p.checklistResponses || [];
      const failedChecklistCount = checklistItems.filter((c) => c.status === 'NO').length;
      const passedChecklistCount = checklistItems.filter((c) => c.status === 'YES').length;

      const hasAttentionIssue =
        effectiveValidity === 'EXPIRED' ||
        effectiveValidity === 'EXPIRING_SOON' ||
        effectiveValidity === 'SUSPENDED' ||
        failedChecklistCount > 0 ||
        !prereqGate.isCleared;

      return {
        permit: p,
        catCfg,
        operationLabel,
        operationShortLabel,
        effectiveValidity,
        isIssuedAndApproved,
        isActiveToday,
        hseLink,
        prereqGate,
        contractorApprovedCount,
        consultantApprovedCount,
        allContractorDiscApproved,
        allConsultantDiscApproved,
        myPendingDisciplines,
        simopsConflicts: [] as WorkPermit[],
        relatedNcrs: [] as any[],
        failedChecklistCount,
        passedChecklistCount,
        checklistTotal: checklistItems.length,
        reqDiscs: PERMIT_DISCIPLINES.map((d) => d.key),
        needsMyAction,
        hasAttentionIssue,
      };
    });
  }, [
    projectPermits,
    userOrgType,
    currentUser,
    resolveHseLinkInfo,
    evaluatePrerequisitePermit,
    canUserApproveDisciplineRow,
  ]);

  const kpis = useMemo(() => {
    const total = enrichedPermits.length;
    const finalized = enrichedPermits.filter((e) => e.isIssuedAndApproved).length;
    const activeToday = enrichedPermits.filter((e) => e.isActiveToday).length;
    const pendingMine = enrichedPermits.filter((e) => e.needsMyAction).length;
    const attentionCount = enrichedPermits.filter((e) => e.hasAttentionIssue).length;
    return { total, finalized, activeToday, pendingMine, attentionCount };
  }, [enrichedPermits]);

  const filteredList = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return enrichedPermits.filter((e) => {
      const p = e.permit;
      if (categoryFilter !== 'ALL' && (p.category || 'GENERAL') !== categoryFilter) return false;
      if (validityFilter === 'ATTENTION') {
        if (!e.hasAttentionIssue) return false;
      } else if (validityFilter !== 'ALL' && e.effectiveValidity !== validityFilter) {
        return false;
      }
      if (workflowFilter !== 'ALL') {
        const pStatus = WorkflowService.getStatus(p);
        if (workflowFilter === WorkflowStatus.SENT_TO_CONSULTANT) {
          if (
            pStatus !== WorkflowStatus.SENT_TO_CONSULTANT &&
            pStatus !== WorkflowStatus.IN_CONSULTANT_REVIEW
          ) {
            return false;
          }
        } else if (pStatus !== workflowFilter) {
          return false;
        }
      }
      if (onlyPendingMyAction && !e.needsMyAction) return false;
      if (q) {
        const hay = `${p.number} ${e.operationLabel} ${p.location} ${p.axisRange || ''} ${p.description} ${p.wbsCode || ''} ${p.linkedDrawingNumber || ''} ${p.subcontractorName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedPermits, categoryFilter, validityFilter, workflowFilter, onlyPendingMyAction, searchTerm]);

  // --- Form Modal State (Single-Page Clean Form OR Official Permit Dossier View) ---
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingPermitId, setEditingPermitId] = useState<string | null>(null);
  const [forceReadOnlyMode, setForceReadOnlyMode] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [disciplineOrgTab, setDisciplineOrgTab] = useState<'contractor' | 'consultant'>('contractor');
  const [permitForm, setPermitForm] = useState<Partial<WorkPermit>>({});
  const [newConsultantCheckItemText, setNewConsultantCheckItemText] = useState('');

  // --- Consultant Checklist Bank Modal State ---
  const [isChecklistBankOpen, setIsChecklistBankOpen] = useState(false);
  const [selectedBankTplId, setSelectedBankTplId] = useState<string>('');
  const [newBankOperationTitle, setNewBankOperationTitle] = useState('');
  const [newBankChecklistItem, setNewBankChecklistItem] = useState('');

  // Operational Modals State
  const [extendTarget, setExtendTarget] = useState<WorkPermit | null>(null);
  const [extendNewEndTime, setExtendNewEndTime] = useState('20:00');
  const [extendNewEndDate, setExtendNewEndDate] = useState('');
  const [extendReason, setExtendReason] = useState('');

  const [suspendTarget, setSuspendTarget] = useState<WorkPermit | null>(null);
  const [suspendReason, setSuspendReason] = useState('');

  const [closeOutTarget, setCloseOutTarget] = useState<WorkPermit | null>(null);
  const [closeOutCreateMinute, setCloseOutCreateMinute] = useState<boolean>(true);
  const [closeOutDraft, setCloseOutDraft] = useState({
    executedPerIfc: true,
    qcInspectionPassed: true,
    asBuiltUpdated: true,
    readyForMetre: true,
    remarks: '',
  });

  const [deleteTarget, setDeleteTarget] = useState<WorkPermit | null>(null);
  const [printModalState, setPrintModalState] =
    useState<WorkPermitsPrintModalInitialState | null>(null);

  const hasActiveFilters = useMemo(
    () =>
      Boolean(searchTerm.trim()) ||
      categoryFilter !== 'ALL' ||
      validityFilter !== 'ALL' ||
      workflowFilter !== 'ALL' ||
      onlyPendingMyAction,
    [searchTerm, categoryFilter, validityFilter, workflowFilter, onlyPendingMyAction],
  );

  const activeFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (searchTerm.trim()) parts.push(`جستجو: "${searchTerm.trim()}"`);
    if (categoryFilter !== 'ALL') {
      const cat = ENHANCED_PERMIT_CATEGORIES.find((c) => c.id === categoryFilter);
      parts.push(`عملیات: ${cat?.shortLabel || categoryFilter}`);
    }
    if (validityFilter !== 'ALL') {
      parts.push(
        validityFilter === 'ATTENTION'
          ? 'نیازمند توجه'
          : `اعتبار: ${VALIDITY_META[validityFilter as EffectivePermitValidity]?.label || validityFilter}`,
      );
    }
    if (workflowFilter !== 'ALL') parts.push(`گردش کار: ${workflowFilter}`);
    if (onlyPendingMyAction) parts.push('در انتظار اقدام من');
    return parts.join(' · ');
  }, [searchTerm, categoryFilter, validityFilter, workflowFilter, onlyPendingMyAction]);

  const printWorkspaceInput: WorkPermitWorkspaceInput = useMemo(() => {
    const mapItem = (e: (typeof enrichedPermits)[number]): WorkPermitPrintEnrichedItem => ({
      permit: e.permit,
      catLabel: e.operationLabel,
      catShortLabel: e.operationShortLabel,
      catEnLabel: e.catCfg.enLabel,
      effectiveValidity: e.effectiveValidity,
      validityLabel: VALIDITY_META[e.effectiveValidity].label,
      isActiveToday: e.isActiveToday,
      hseStatus: e.hseLink.status,
      hseLabel: HSE_GATE_META[e.hseLink.status].label,
      hsePermitNumber:
        e.hseLink.hsePermit?.permitNumber || e.permit.linkedHsePermitNumber || undefined,
      prerequisiteNumber:
        e.prereqGate.prereqPermit?.number || e.permit.prerequisitePermitNumber || undefined,
      prerequisiteCleared: e.prereqGate.hasPrerequisite ? e.prereqGate.isCleared : undefined,
      prerequisiteReason: e.prereqGate.reason,
      contractorApprovedCount: e.contractorApprovedCount,
      consultantApprovedCount: e.consultantApprovedCount,
      simopsConflictsCount: 0,
      simopsConflictNumbers: [],
      relatedNcrsCount: 0,
      relatedNcrNumbers: [],
      failedChecklistCount: e.failedChecklistCount,
      passedChecklistCount: e.passedChecklistCount,
      checklistTotal: e.checklistTotal,
      reqDiscs: e.reqDiscs,
      needsMyAction: e.needsMyAction,
      hasAttentionIssue: e.hasAttentionIssue,
    });

    return {
      project: currentProject,
      enrichedPermits: enrichedPermits.map(mapItem),
      filteredEnrichedPermits: filteredList.map(mapItem),
      disciplines: PERMIT_DISCIPLINES.map((d) => ({
        key: d.key,
        short: d.short,
        label: d.label,
        engRole: d.engRole,
      })),
      wbsNodes: projectWbsNodes,
    };
  }, [currentProject, enrichedPermits, filteredList, projectWbsNodes]);

  const getNextPermitNumber = () => {
    const nums = workPermits.map((p) => {
      const m = toEngDigits(p.number).replace(/\D/g, '');
      return parseInt(m, 10) || 0;
    });
    const next = Math.max(100, ...nums) + 1;
    return `EWP-${next}`;
  };

  const buildChecklistFromStrings = useCallback(
    (items: string[], prefix = 'chk'): WorkPermitChecklistResponse[] =>
      items.map((q, idx) => ({
        id: `${prefix}-${idx}-${Date.now()}`,
        question: q,
        status: 'YES',
        comment: '',
        checkedBy: currentUser ? formatUserDisplayFormal(currentUser) : '',
        checkedAt: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
        isMandatory: true,
      })),
    [currentUser],
  );

  /**
   * Build default 6-discipline ApprovalDetail objects, pre-selecting the specialist
   * if there is a matching specialist in that organization.
   */
  const buildDefaultDisciplineMap = useCallback(
    (orgTypeTarget: OrganizationType, prefix: 'contractor' | 'consultant') => {
      const result: Record<string, ApprovalDetail> = {};
      PERMIT_DISCIPLINES.forEach((d) => {
        if (prefix === 'consultant') {
          // Never pre-assign Consultant disciplines during Contractor creation;
          // Consultant PM / Supervision Manager selects subordinate Consultant discipline experts upon receipt.
          result[`${prefix}${d.key}`] = emptyApproval();
          return;
        }
        const eligible = getEligibleOrgUsersForDiscipline(orgTypeTarget, d.key);
        const nonMgrEligible = eligible.filter((u) => !isUserSiteOrProjectManager(u));
        const defaultUser = nonMgrEligible[0] || eligible[0];
        result[`${prefix}${d.key}`] = {
          isApproved: false,
          comment: '',
          approvalStatus: 'PENDING',
          assignedUserId: defaultUser?.id,
          assignedUserName: defaultUser ? formatUserDisplayFormal(defaultUser) : undefined,
          assignedUserDepartment: defaultUser?.department || defaultUser?.jobTitle,
        };
      });
      return result;
    },
    [getEligibleOrgUsersForDiscipline],
  );

  const openCreateForm = () => {
    setFormError(null);
    setEditingPermitId(null);
    setForceReadOnlyMode(false);
    setNewConsultantCheckItemText('');
    setDisciplineOrgTab(userOrgType === OrganizationType.CONSULTANT ? 'consultant' : 'contractor');
    const cfg = ENHANCED_PERMIT_CATEGORIES[0]; // CONCRETING default template
    const matchedTpl = findMatchingConsultantChecklist(cfg.label, cfg.id);
    const today = new Date().toLocaleDateString('fa-IR');
    const contractorDefaults = buildDefaultDisciplineMap(OrganizationType.CONTRACTOR, 'contractor');
    const consultantDefaults = buildDefaultDisciplineMap(OrganizationType.CONSULTANT, 'consultant');

    setPermitForm({
      number: getNextPermitNumber(),
      date: today,
      endDate: today,
      category: cfg.id,
      operationTypeCustom: cfg.label,
      prerequisitePermitId: '',
      prerequisitePermitNumber: '',
      checklistDefinedByConsultant: Boolean(matchedTpl && matchedTpl.items.length > 0),
      supervisorConditions: '',
      disciplineRoutingStage: 'DRAFT',
      riskLevel: cfg.defaultRisk,
      startTime: '08:00',
      endTime: '17:00',
      validityStatus: 'VALID',
      location: '',
      axisRange: '',
      elevationLevel: '',
      description: '',
      wbsCode: '',
      estimateItemCode: '',
      linkedDrawingNumber: '',
      drawingRevision: 'Rev.00 - IFC',
      subcontractorName: '',
      permitReceiverName: currentUser ? formatUserDisplayFormal(currentUser) : '',
      requiredDisciplines: PERMIT_DISCIPLINES.map((d) => d.key),
      checklistResponses: matchedTpl
        ? buildChecklistFromStrings(matchedTpl.items, cfg.id)
        : buildChecklistFromStrings(cfg.checklist, cfg.id),
      ...contractorDefaults,
      ...consultantDefaults,
      contractorExpertApproval: emptyApproval(),
      contractorUnitHeadApproval: emptyApproval(),
      contractorSiteManagerApproval: emptyApproval(),
      consultantExpertApproval: emptyApproval(),
      consultantUnitHeadApproval: emptyApproval(),
      consultantSiteManagerApproval: emptyApproval(),
      employerExpertApproval: emptyApproval(),
      employerUnitHeadApproval: emptyApproval(),
      employerSiteManagerApproval: emptyApproval(),
      contractorManagerApproved: false,
      supervisorManagerApproved: false,
      status: WorkflowStatus.DRAFT,
    });
    setIsFormOpen(true);
  };

  const preparePermitFormFromRecord = (p: WorkPermit, readOnly: boolean) => {
    setFormError(null);
    setEditingPermitId(p.id);
    setForceReadOnlyMode(readOnly);
    setNewConsultantCheckItemText('');
    setDisciplineOrgTab(userOrgType === OrganizationType.CONSULTANT ? 'consultant' : 'contractor');

    // Mark any unread notifications on this permit as read for the viewing user
    if (p.id && currentUser) {
      NotificationService.markDocumentAsRead(p.id, currentUser.id, currentUser.username);
    }

    // Read the freshest copy from localStorage so we never overwrite another specialist's recent approval
    const storedList = loadSafeJson<WorkPermit[]>('hamyar_permits', []);
    const freshestRecord = storedList.find((x) => x.id === p.id) || p;

    const clone: Partial<WorkPermit> = JSON.parse(JSON.stringify(freshestRecord));
    const catId = (clone.category || 'GENERAL') as WorkPermitCategory;
    const cfg = resolveCategoryConfig(catId);

    if (!clone.operationTypeCustom) {
      clone.operationTypeCustom = cfg.label;
    }
    const matchedTpl = findMatchingConsultantChecklist(clone.operationTypeCustom, catId);
    if ((!clone.checklistResponses || clone.checklistResponses.length === 0) && matchedTpl) {
      clone.checklistResponses = buildChecklistFromStrings(matchedTpl.items, catId);
      clone.checklistDefinedByConsultant = true;
    } else if (clone.checklistResponses && clone.checklistResponses.length > 0 && clone.checklistDefinedByConsultant === undefined) {
      clone.checklistDefinedByConsultant = true;
    }
    clone.requiredDisciplines = PERMIT_DISCIPLINES.map((d) => d.key);

    const cloneStatus = WorkflowService.getStatus(clone as any);
    const isConsultantInitialInbox =
      cloneStatus === WorkflowStatus.SENT_TO_CONSULTANT &&
      clone.disciplineRoutingStage !== 'CONSULTANT_DISCIPLINES';

    PERMIT_DISCIPLINES.forEach((d) => {
      const cKey = `contractor${d.key}` as keyof WorkPermit;
      const sKey = `consultant${d.key}` as keyof WorkPermit;
      if (!clone[cKey]) {
        const eligible = getEligibleOrgUsersForDiscipline(OrganizationType.CONTRACTOR, d.key);
        const nonMgr = eligible.filter((u) => !isUserSiteOrProjectManager(u));
        const defU = nonMgr[0] || eligible[0];
        (clone as any)[cKey] = {
          ...emptyApproval(),
          assignedUserId: defU?.id,
          assignedUserName: defU ? formatUserDisplayFormal(defU) : undefined,
          assignedUserDepartment: defU?.department || defU?.jobTitle,
        };
      }
      if (!clone[sKey]) {
        (clone as any)[sKey] = emptyApproval();
      } else if (isConsultantInitialInbox) {
        // Clear any legacy auto-assigned manager ID on Consultant disciplines before Consultant Manager dispatches
        const sDet = clone[sKey] as ApprovalDetail;
        if (!sDet.isApproved && sDet.assignedUserId) {
          const prevAssigned = allSystemUsers.find((u) => u.id === sDet.assignedUserId);
          if (!prevAssigned || isUserSiteOrProjectManager(prevAssigned)) {
            (clone as any)[sKey] = {
              ...sDet,
              assignedUserId: undefined,
              assignedUserName: undefined,
              assignedUserDepartment: undefined,
            };
          }
        }
      }
    });

    setPermitForm(clone);
    setIsFormOpen(true);
  };

  const openEditForm = (p: WorkPermit) => {
    if (currentUser && WorkflowService.isWorkPermitLockedForSender(p, currentUser)) {
      preparePermitFormFromRecord(p, true);
      return;
    }
    preparePermitFormFromRecord(p, false);
  };

  const openViewDossier = (p: WorkPermit) => {
    preparePermitFormFromRecord(p, true);
  };

  // Compute scoped editing level based on workflow status, organization custody, and user role
  const editScope = useMemo<'FULL_CONTRACTOR' | 'CONSULTANT_REVIEW' | 'READ_ONLY'>(() => {
    if (forceReadOnlyMode) return 'READ_ONLY';
    if (!editingPermitId) return 'FULL_CONTRACTOR';
    const existing = workPermits.find((x) => x.id === editingPermitId);
    if (!existing) return 'FULL_CONTRACTOR';
    const st = WorkflowService.getStatus(existing);
    if (
      existing.isFinalFrozen ||
      existing.closeOut?.isClosed ||
      existing.validityStatus === 'CLOSED' ||
      st === WorkflowStatus.APPROVED_BY_CONSULTANT ||
      st === WorkflowStatus.APPROVED_BY_EMPLOYER
    ) {
      return 'READ_ONLY';
    }
    if (currentUser?.role === 'SYSTEM_ADMIN') {
      return 'FULL_CONTRACTOR';
    }
    if (
      userOrgType === OrganizationType.CONSULTANT &&
      (st === WorkflowStatus.SENT_TO_CONSULTANT || st === WorkflowStatus.IN_CONSULTANT_REVIEW)
    ) {
      return 'CONSULTANT_REVIEW';
    }
    if (
      (!userOrgType || userOrgType === OrganizationType.CONTRACTOR) &&
      (st === WorkflowStatus.DRAFT ||
        st === WorkflowStatus.REJECTED ||
        st === WorkflowStatus.IN_REVIEW ||
        st === WorkflowStatus.APPROVED_INTERNAL)
    ) {
      return 'FULL_CONTRACTOR';
    }
    return 'READ_ONLY';
  }, [forceReadOnlyMode, editingPermitId, workPermits, currentUser, userOrgType]);

  const canEditContractorFields = editScope === 'FULL_CONTRACTOR';
  const canEditConsultantFields = editScope === 'CONSULTANT_REVIEW' || currentUser?.role === 'SYSTEM_ADMIN';
  const isReadOnlyDossier = editScope === 'READ_ONLY';

  const canIssueOrLiftHold = useMemo(() => {
    if (!currentUser) return true;
    if (currentUser.role === 'SYSTEM_ADMIN') return true;
    if (userOrgType === OrganizationType.CONSULTANT || userOrgType === OrganizationType.EMPLOYER) return true;
    const t = `${currentUser.jobTitle || ''} ${currentUser.department || ''}`.toLowerCase();
    return t.includes('hse') || t.includes('ایمنی');
  }, [currentUser, userOrgType]);

  /**
   * When Contractor types a free-text operation or clicks a quick tag, match against Consultant's Checklist Bank.
   * If the operation is new and not yet in the Consultant's bank, clear checklist items and mark `checklistDefinedByConsultant = false`
   * so the Consultant defines it upon receiving the permit!
   */
  const handleOperationTypeInputChange = (val: string, explicitCatId?: WorkPermitCategory) => {
    const matchedTpl = findMatchingConsultantChecklist(val, explicitCatId);
    const stdCat = explicitCatId
      ? ENHANCED_PERMIT_CATEGORIES.find((c) => c.id === explicitCatId)
      : ENHANCED_PERMIT_CATEGORIES.find(
          (c) => normPersian(c.label) === normPersian(val) || normPersian(c.shortLabel) === normPersian(val),
        );

    setPermitForm((prev) => ({
      ...prev,
      category: stdCat?.id || (explicitCatId ?? 'GENERAL'),
      operationTypeCustom: val,
      riskLevel: stdCat?.defaultRisk || prev.riskLevel || 'MEDIUM',
      checklistDefinedByConsultant: Boolean(matchedTpl && matchedTpl.items.length > 0),
      checklistResponses:
        matchedTpl && matchedTpl.items.length > 0
          ? buildChecklistFromStrings(matchedTpl.items, matchedTpl.id)
          : [],
    }));
  };

  /**
   * Consultant defines or adds a checklist item directly inside the permit AND saves it to the Consultant Checklist Bank
   */
  const handleConsultantAddChecklistItemToPermit = () => {
    const text = newConsultantCheckItemText.trim();
    if (!text) return;
    const newItem: WorkPermitChecklistResponse = {
      id: `chk-cons-${Date.now()}`,
      question: text,
      status: 'YES',
      comment: '',
      checkedBy: currentUser ? formatUserDisplayFormal(currentUser) : 'مهندس مشاور',
      checkedAt: new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
      isMandatory: true,
    };

    const nextChecklist = [...(permitForm.checklistResponses || []), newItem];
    setPermitForm((prev) => ({
      ...prev,
      checklistDefinedByConsultant: true,
      checklistResponses: nextChecklist,
    }));
    setNewConsultantCheckItemText('');

    // Auto-save/sync this operation type's checklist into the Consultant Checklist Bank
    const opTitle = (permitForm.operationTypeCustom || '').trim();
    if (opTitle) {
      const existingTpl = consultantChecklists.find(
        (t) => normPersian(t.operationTitle) === normPersian(opTitle),
      );
      const actorName = currentUser ? formatUserDisplayFormal(currentUser) : 'دستگاه نظارت';
      const today = new Date().toLocaleDateString('fa-IR');
      if (existingTpl) {
        const updatedBank = consultantChecklists.map((t) =>
          t.id === existingTpl.id
            ? {
                ...t,
                items: nextChecklist.map((c) => c.question),
                updatedBy: actorName,
                updatedAt: today,
              }
            : t,
        );
        persistConsultantChecklists(updatedBank);
      } else {
        const createdTpl: ConsultantChecklistTemplate = {
          id: `tpl-custom-${Date.now()}`,
          operationTitle: opTitle,
          items: nextChecklist.map((c) => c.question),
          updatedBy: actorName,
          updatedAt: today,
        };
        persistConsultantChecklists([createdTpl, ...consultantChecklists]);
      }
      showNotice(
        `بند چک‌لیست توسط دستگاه نظارت اضافه شد و در بانک چک‌لیست‌های عملیات «${opTitle}» نیز ذخیره گردید.`,
        'success',
      );
    }
  };

  const handleConsultantRemoveChecklistItemFromPermit = (idxToRemove: number) => {
    const nextChecklist = (permitForm.checklistResponses || []).filter((_, i) => i !== idxToRemove);
    setPermitForm((prev) => ({
      ...prev,
      checklistResponses: nextChecklist,
    }));
    const opTitle = (permitForm.operationTypeCustom || '').trim();
    if (opTitle) {
      const existingTpl = consultantChecklists.find(
        (t) => normPersian(t.operationTitle) === normPersian(opTitle),
      );
      if (existingTpl) {
        persistConsultantChecklists(
          consultantChecklists.map((t) =>
            t.id === existingTpl.id ? { ...t, items: nextChecklist.map((c) => c.question) } : t,
          ),
        );
      }
    }
  };

  /**
   * Direct Discipline Approval / No-Clash / Reject handler
   */
  const handleDisciplineDecision = (
    targetPermit: Partial<WorkPermit>,
    orgTab: 'contractor' | 'consultant',
    disciplineKey: string,
    decision: 'APPROVED_TECH' | 'APPROVED_NO_CLASH' | 'REJECTED',
    customComment?: string,
    saveImmediatelyToStorage = false,
  ) => {
    // Always merge against the freshest record in localStorage so concurrent approvals from other users are never lost
    const permitId = targetPermit.id || editingPermitId;
    const storedList = loadSafeJson<WorkPermit[]>('hamyar_permits', []);
    const freshestStored = permitId ? storedList.find((x) => x.id === permitId) : undefined;
    const effectiveTarget: Partial<WorkPermit> = freshestStored
      ? {
          ...freshestStored,
          ...targetPermit,
          // Preserve all other 11 discipline fields from freshestStored so a stale render state never wipes another user's stamp
          ...PERMIT_DISCIPLINES.reduce((acc, d) => {
            (['contractor', 'consultant'] as const).forEach((pref) => {
              const k = `${pref}${d.key}` as keyof WorkPermit;
              const sDet = freshestStored[k] as ApprovalDetail | undefined;
              const tDet = targetPermit[k] as ApprovalDetail | undefined;
              acc[k as string] = sDet?.isApproved ? sDet : tDet || sDet;
            });
            return acc;
          }, {} as Record<string, any>),
        }
      : targetPermit;

    const auth = canUserApproveDisciplineRow(effectiveTarget, orgTab, disciplineKey);
    if (!auth.allowed) {
      showNotice(auth.reason, 'error');
      return;
    }

    const fieldKey = `${orgTab}${disciplineKey}` as keyof WorkPermit;
    const prevDetail = (effectiveTarget[fieldKey] as ApprovalDetail) || emptyApproval();
    const stampTime = `${new Date().toLocaleDateString('fa-IR')} ${new Date().toLocaleTimeString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
    const actorName = currentUser ? formatUserDisplayFormal(currentUser) : 'کارشناس دیسیپلین';
    const isApproved = decision === 'APPROVED_TECH' || decision === 'APPROVED_NO_CLASH';
    const defaultComment = auth.isManagerOverride
      ? isApproved
        ? 'تایید مستقیم دیسیپلین با مسئولیت سرپرست کارگاه / مدیر پروژه'
        : 'عدم تایید توسط سرپرست کارگاه / مدیر پروژه'
      : decision === 'APPROVED_TECH'
        ? 'تایید فنی مشخصات و پیش‌نیازهای دیسیپلین'
        : decision === 'APPROVED_NO_CLASH'
          ? 'تایید عدم تداخل تاسیسات/عملیات و بلامانع بودن اجرا (No-Clash)'
          : 'اعلام نقص فنی / عدم تایید دیسیپلین';

    const updatedDetail: ApprovalDetail = {
      ...prevDetail,
      isApproved,
      approvalStatus: decision,
      comment: customComment !== undefined && customComment.trim() ? customComment : prevDetail.comment || defaultComment,
      date: stampTime,
      userId: currentUser?.id,
      userName: actorName,
      userRole: currentUser?.jobTitle || currentUser?.department || currentUser?.role,
      signature: userHrProfile?.signature || currentUser?.signature,
      decidedAt: Date.now(),
      reopenedByManager: false,
    } as ApprovalDetail;

    const nextPermitState: Partial<WorkPermit> = {
      ...effectiveTarget,
      [fieldKey]: updatedDetail,
      updatedAt: Date.now(),
    } as any;

    const allSixApproved = PERMIT_DISCIPLINES.every((d) => {
      const k = `${orgTab}${d.key}` as keyof WorkPermit;
      return Boolean((nextPermitState[k] as ApprovalDetail | undefined)?.isApproved);
    });

    // Sync pending (undecided) discipline assignees into assigneeId/assigneeName for cartable & table custody badge
    const pendingAssignees = PERMIT_DISCIPLINES.reduce(
      (acc, d) => {
        const det = nextPermitState[`${orgTab}${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
        if (det?.assignedUserId && !det.isApproved && det.approvalStatus !== 'REJECTED') {
          acc.ids.add(det.assignedUserId);
          if (det.assignedUserName) acc.names.add(det.assignedUserName);
        }
        return acc;
      },
      { ids: new Set<string>(), names: new Set<string>() },
    );

    if (allSixApproved) {
      nextPermitState.assigneeId = '';
      nextPermitState.assigneeName = '';
      if (orgTab === 'contractor') {
        nextPermitState.disciplineRoutingStage = 'CONTRACTOR_MANAGER';
        const currSt = nextPermitState.workflowStatus || nextPermitState.status;
        if (
          !currSt ||
          currSt === WorkflowStatus.DRAFT ||
          currSt === WorkflowStatus.IN_REVIEW
        ) {
          nextPermitState.status = WorkflowStatus.APPROVED_INTERNAL;
          nextPermitState.workflowStatus = WorkflowStatus.APPROVED_INTERNAL;
        }
      } else {
        nextPermitState.disciplineRoutingStage = 'CONSULTANT_MANAGER';
      }
    } else {
      const idArr = Array.from(pendingAssignees.ids);
      const nameArr = Array.from(pendingAssignees.names);
      nextPermitState.assigneeId = idArr.length > 0 ? idArr.join(',') : '';
      nextPermitState.assigneeName = nameArr.length > 0 ? nameArr.join('، ') : '';
    }

    if (!saveImmediatelyToStorage) {
      setPermitForm(nextPermitState);
    }

    if (saveImmediatelyToStorage && permitId) {
      const baseHistory = freshestStored?.workflowHistory || effectiveTarget.workflowHistory || [];
      const fullSaved = {
        ...(freshestStored || (effectiveTarget as WorkPermit)),
        ...nextPermitState,
        id: permitId,
        updatedAt: Date.now(),
        workflowHistory: [
          ...baseHistory,
          {
            id: Math.random().toString(36).slice(2, 11),
            timestamp: Date.now(),
            action: (isApproved ? 'APPROVE' : 'REJECT') as any,
            toStatus: (nextPermitState.status || effectiveTarget.status || WorkflowStatus.IN_REVIEW) as WorkflowStatus,
            actorUserId: currentUser?.id || 'admin',
            actorName,
            comment: `${PERMIT_DISCIPLINES.find((d) => d.key === disciplineKey)?.short || disciplineKey}: ${updatedDetail.comment}`,
          },
        ],
      } as WorkPermit;

      persistPermits((prev) => prev.map((x) => (x.id === fullSaved.id ? fullSaved : x)), fullSaved);
      if (editingPermitId === fullSaved.id) {
        setPermitForm(fullSaved);
      }

      // Mark notifications on this permit as read for the acting user so they never pop up again on re-login
      if (currentUser) {
        NotificationService.markDocumentAsRead(fullSaved.id, currentUser.id, currentUser.username);
      }

      if (allSixApproved) {
        const targetOrgType =
          orgTab === 'contractor' ? OrganizationType.CONTRACTOR : OrganizationType.CONSULTANT;
        const targetOrgIds = allOrgs.filter((o) => o.type === targetOrgType).map((o) => o.id);
        const orgManagers = allSystemUsers.filter(
          (u) => u.isActive !== false && targetOrgIds.includes(u.orgId) && isUserSiteOrProjectManager(u),
        );
        const fallbackActor: SystemUser = currentUser || {
          id: 'admin',
          username: 'admin',
          fullName: actorName,
          orgId: fullSaved.currentOrgId || 'org-contractor',
          isActive: true,
          role: 'SYSTEM_ADMIN',
        };
        orgManagers.forEach((mgr) => {
          NotificationService.sendDocumentNotification({
            type: 'WORKFLOW',
            action: 'APPROVE',
            module: 'PERMITS',
            item: fullSaved,
            actor: fallbackActor,
            targetUserId: mgr.id,
            targetOrgId: mgr.orgId,
            documentTitle: `تکمیل تایید ۶ از ۶ دیسیپلین مجوز کار ${fullSaved.number}`,
            documentCode: fullSaved.number,
            message:
              orgTab === 'contractor'
                ? `تمامی ۶ دیسیپلین فنی پیمانکار مجوز کار «${fullSaved.number}» (${fullSaved.location}) را تایید کردند. اکنون دکمه ارسال رسمی به سازمان مهندس مشاور فعال است.`
                : `تمامی ۶ دیسیپلین نظارت مجوز کار «${fullSaved.number}» را تایید کردند. آماده صدور نهایی مجوز توسط سرپرست دستگاه نظارت است.`,
            priority: 'HIGH',
          });
        });
        showNotice(
          orgTab === 'contractor'
            ? `هر ۶ دیسیپلین پیمانکار تکمیل شدند! اکنون دکمه «ارسال رسمی به سازمان مهندس مشاور» برای سرپرست کارگاه / مدیر پروژه فعال است.`
            : `هر ۶ دیسیپلین مشاور تکمیل شدند! اکنون دکمه «تایید نهایی و صدور مجوز کار» برای سرپرست دستگاه نظارت فعال است.`,
          'success',
        );
      } else {
        showNotice(
          `وضعیت دیسیپلین «${PERMIT_DISCIPLINES.find((d) => d.key === disciplineKey)?.short}» با موفقیت ثبت شد.`,
          isApproved ? 'success' : 'warning',
        );
      }
    }
  };

  /**
   * Re-open / Re-dispatch an already signed or rejected discipline by Site Manager or Project Manager
   * so that the specialist's Approve / No-Clash / Reject buttons become active again to update their decision.
   */
  const handleManagerReopenDiscipline = (
    targetPermit: Partial<WorkPermit>,
    orgTab: 'contractor' | 'consultant',
    disciplineKey: string,
    saveImmediatelyToStorage = true,
  ) => {
    if (!isCurrentUserSiteOrPM && currentUser?.role !== 'SYSTEM_ADMIN') {
      showNotice('ارجاع مجدد دیسیپلین جهت بازنگری و فعال‌سازی مجدد دکمه‌ها انحصاراً در اختیار سرپرست کارگاه یا مدیر پروژه است.', 'error');
      return;
    }

    const permitId = targetPermit.id || editingPermitId;
    const storedList = loadSafeJson<WorkPermit[]>('hamyar_permits', []);
    const freshestStored = permitId ? storedList.find((x) => x.id === permitId) : undefined;
    const effectiveTarget: Partial<WorkPermit> = freshestStored
      ? { ...freshestStored, ...targetPermit }
      : targetPermit;

    const st = WorkflowService.getStatus(effectiveTarget as any);
    if (
      orgTab === 'contractor' &&
      (st === WorkflowStatus.SENT_TO_CONSULTANT ||
        st === WorkflowStatus.IN_CONSULTANT_REVIEW ||
        st === WorkflowStatus.APPROVED_BY_CONSULTANT ||
        st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
        effectiveTarget.isFinalFrozen)
    ) {
      showNotice('پس از ارسال مجوز کار به سازمان مهندس مشاور، امکان بازگشایی دیسیپلین‌های پیمانکار وجود ندارد.', 'error');
      return;
    }

    const fieldKey = `${orgTab}${disciplineKey}` as keyof WorkPermit;
    const prevDetail = (effectiveTarget[fieldKey] as ApprovalDetail) || emptyApproval();
    const discMeta = PERMIT_DISCIPLINES.find((d) => d.key === disciplineKey);
    const nowTs = Date.now();
    const actorName = currentUser ? formatUserDisplayFormal(currentUser) : 'سرپرست کارگاه / مدیر پروژه';

    const reopenedDetail: ApprovalDetail = {
      isApproved: false,
      approvalStatus: 'PENDING',
      comment: prevDetail.comment || '',
      assignedUserId: prevDetail.assignedUserId,
      assignedUserName: prevDetail.assignedUserName,
      assignedUserDepartment: prevDetail.assignedUserDepartment,
      decidedAt: nowTs,
      reopenedByManager: true,
    } as ApprovalDetail;

    const nextStatus =
      orgTab === 'contractor' ? WorkflowStatus.IN_REVIEW : WorkflowStatus.IN_CONSULTANT_REVIEW;

    const nextPermitState: Partial<WorkPermit> = {
      ...effectiveTarget,
      [fieldKey]: reopenedDetail,
      status: nextStatus,
      workflowStatus: nextStatus,
      disciplineRoutingStage:
        orgTab === 'contractor' ? 'CONTRACTOR_DISCIPLINES' : 'CONSULTANT_DISCIPLINES',
      updatedAt: nowTs,
    };

    const pendingAssignees = PERMIT_DISCIPLINES.reduce(
      (acc, d) => {
        const det = nextPermitState[`${orgTab}${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
        if (det?.assignedUserId && !det.isApproved && det.approvalStatus !== 'REJECTED') {
          acc.ids.add(det.assignedUserId);
          if (det.assignedUserName) acc.names.add(det.assignedUserName);
        }
        return acc;
      },
      { ids: new Set<string>(), names: new Set<string>() },
    );
    const idArr = Array.from(pendingAssignees.ids);
    const nameArr = Array.from(pendingAssignees.names);
    nextPermitState.assigneeId = idArr.length > 0 ? idArr.join(',') : '';
    nextPermitState.assigneeName = nameArr.length > 0 ? nameArr.join('، ') : '';

    setPermitForm(nextPermitState);

    if (saveImmediatelyToStorage && permitId) {
      const baseHistory = freshestStored?.workflowHistory || effectiveTarget.workflowHistory || [];
      const fullSaved: WorkPermit = {
        ...(freshestStored || (effectiveTarget as WorkPermit)),
        ...(nextPermitState as WorkPermit),
        id: permitId,
        updatedAt: nowTs,
        workflowHistory: [
          ...baseHistory,
          {
            id: Math.random().toString(36).slice(2, 11),
            timestamp: nowTs,
            action: 'REASSIGN' as any,
            toStatus: nextStatus,
            actorUserId: currentUser?.id || 'admin',
            actorName,
            assigneeUserId: reopenedDetail.assignedUserId,
            assigneeName: reopenedDetail.assignedUserName,
            comment: `ارجاع مجدد دیسیپلین «${discMeta?.short || disciplineKey}» توسط مدیریت جهت بازنگری و فعال‌سازی مجدد دکمه‌های تایید/رد`,
          },
        ],
      };

      persistPermits((prev) => prev.map((x) => (x.id === fullSaved.id ? fullSaved : x)), fullSaved);
      setPermitForm(fullSaved);

      if (reopenedDetail.assignedUserId && currentUser) {
        NotificationService.sendDocumentNotification({
          type: 'WORKFLOW',
          action: 'REASSIGN',
          module: 'PERMITS',
          item: fullSaved,
          actor: currentUser,
          targetUserId: reopenedDetail.assignedUserId,
          targetOrgId: currentUser.orgId,
          documentTitle: `ارجاع مجدد دیسیپلین ${discMeta?.short || ''} — مجوز ${fullSaved.number}`,
          documentCode: fullSaved.number,
          message: `دیسیپلین «${discMeta?.label || disciplineKey}» در مجوز کار «${fullSaved.number}» توسط ${actorName} جهت بازنگری و ثبت رای مجدد به کارتابل شما ارجاع گردید.`,
          priority: 'HIGH',
        });
      }
    }

    showNotice(
      `دیسیپلین «${discMeta?.short || disciplineKey}» جهت بازنگری مجدد بازگشایی شد و دکمه‌های تایید / عدم تداخل / رد برای کارشناس مربوطه فعال گردید.`,
      'success',
    );
  };

  /**
   * One-Click Site Manager / Project Manager Responsibility Override:
   * Only stamps the unapproved remaining disciplines of the active organization with the Site Manager / Project Manager's direct responsibility,
   * strictly preserving any discipline that was already approved by its specialist!
   */
  const handleManagerApproveAllSixDisciplines = (orgTab: 'contractor' | 'consultant') => {
    if (!isCurrentUserSiteOrPM && currentUser?.role !== 'SYSTEM_ADMIN') {
      showNotice('تایید یکجای دیسیپلین‌ها با مسئولیت مستقیم، مخصوص سرپرست کارگاه یا مدیر پروژه است.', 'error');
      return;
    }

    const storedList = loadSafeJson<WorkPermit[]>('hamyar_permits', []);
    const freshestStored = editingPermitId ? storedList.find((x) => x.id === editingPermitId) : undefined;
    const basePermit: Partial<WorkPermit> = freshestStored
      ? { ...freshestStored, ...permitForm }
      : permitForm;

    const stampTime = `${new Date().toLocaleDateString('fa-IR')} ${new Date().toLocaleTimeString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
    const actorName = currentUser ? formatUserDisplayFormal(currentUser) : 'سرپرست کارگاه / مدیر پروژه';
    const overrideNote =
      orgTab === 'contractor'
        ? 'تایید مستقیم با مسئولیت سرپرست کارگاه / مدیر پروژه پیمانکار'
        : 'تایید مستقیم با مسئولیت سرپرست دستگاه نظارت / مدیر پروژه مشاور';

    const updates: Record<string, ApprovalDetail> = {};
    const newlyOverriddenDisciplineShorts: string[] = [];

    PERMIT_DISCIPLINES.forEach((d) => {
      const k = `${orgTab}${d.key}` as keyof WorkPermit;
      const storedDetail = freshestStored ? (freshestStored[k] as ApprovalDetail | undefined) : undefined;
      const formDetail = permitForm[k] as ApprovalDetail | undefined;
      // If either stored or form already has this discipline approved by its specialist, strictly keep that specialist's approval untouched!
      const existing =
        storedDetail?.isApproved
          ? storedDetail
          : formDetail?.isApproved
            ? formDetail
            : storedDetail || formDetail || emptyApproval();

      if (existing.isApproved) {
        updates[k as string] = existing;
      } else {
        newlyOverriddenDisciplineShorts.push(d.short);
        updates[k as string] = {
          ...existing,
          isApproved: true,
          approvalStatus: 'APPROVED_TECH',
          comment: existing.comment || overrideNote,
          date: stampTime,
          userId: currentUser?.id,
          userName: actorName,
          userRole: currentUser?.jobTitle || 'سرپرست کارگاه / مدیر پروژه',
          signature: userHrProfile?.signature || currentUser?.signature,
        };
      }
    });

    const nextStatus =
      orgTab === 'contractor'
        ? WorkflowStatus.APPROVED_INTERNAL
        : basePermit.status || WorkflowStatus.IN_CONSULTANT_REVIEW;

    const nextPermitState: Partial<WorkPermit> = {
      ...basePermit,
      ...updates,
      assigneeId: '',
      assigneeName: '',
      status: nextStatus,
      workflowStatus: nextStatus,
      disciplineRoutingStage: orgTab === 'contractor' ? 'CONTRACTOR_MANAGER' : 'CONSULTANT_MANAGER',
    };

    setPermitForm(nextPermitState);

    const overriddenCount = newlyOverriddenDisciplineShorts.length;
    const overriddenLabel =
      overriddenCount > 0
        ? `تایید ${overriddenCount.toLocaleString('fa-IR')} دیسیپلین باقی‌مانده (${newlyOverriddenDisciplineShorts.join('، ')})`
        : 'تمامی دیسیپلین‌ها از قبل تایید شده بودند';

    if (editingPermitId) {
      const existingRec = freshestStored || workPermits.find((x) => x.id === editingPermitId);
      if (existingRec) {
        const fullSaved: WorkPermit = {
          ...existingRec,
          ...(nextPermitState as WorkPermit),
          id: editingPermitId,
          workflowHistory: [
            ...(existingRec.workflowHistory || []),
            {
              id: Math.random().toString(36).slice(2, 11),
              timestamp: Date.now(),
              action: 'APPROVE',
              toStatus: nextStatus,
              actorUserId: currentUser?.id || 'admin',
              actorName,
              comment: `${overrideNote} — ${overriddenLabel}`,
            },
          ],
        };
        persistPermits((prev) => prev.map((x) => (x.id === editingPermitId ? fullSaved : x)), fullSaved);
        setPermitForm(fullSaved);
        if (currentUser) {
          NotificationService.markDocumentAsRead(fullSaved.id, currentUser.id, currentUser.username);
        }
      }
    }

    showNotice(
      orgTab === 'contractor'
        ? `${overriddenLabel} با مسئولیت مستقیم شما ثبت شد (تاییدهای قبلی کارشناسان حفظ گردید). اکنون می‌توانید سند را به مشاور ارسال نمایید.`
        : `${overriddenLabel} با مسئولیت مستقیم شما ثبت شد (تاییدهای قبلی ناظران حفظ گردید). اکنون می‌توانید مجوز کار را صادر نمایید.`,
      'success',
    );
  };

  /**
   * Standard Technical Office Send to Consultant (`SEND_TO_CONSULTANT`) by Contractor Site Manager / Project Manager:
   * Enforces Prerequisite Permit Gate & 6/6 Contractor Disciplines, saves any pending form changes,
   * and opens the unified Technical Office Workflow Modal (`openWorkflowModal(permit, 'SEND_TO_CONSULTANT')`)
   * for selecting the Consultant recipient, entering hamesh/comments, and attaching digital signature.
   */
  const handleSendPermitToConsultant = (targetPermitSource?: Partial<WorkPermit>) => {
    const rawTarget = targetPermitSource || permitForm;
    const permitId = rawTarget.id || editingPermitId || `ewp-${Date.now()}`;
    const storedList = loadSafeJson<WorkPermit[]>('hamyar_permits', []);
    const freshestStored = storedList.find((x) => x.id === permitId);
    const target: Partial<WorkPermit> = freshestStored
      ? { ...freshestStored, ...rawTarget }
      : { ...rawTarget };

    if (freshestStored) {
      PERMIT_DISCIPLINES.forEach((d) => {
        const k = `contractor${d.key}` as keyof WorkPermit;
        const storedDet = freshestStored[k] as ApprovalDetail | undefined;
        const rawDet = rawTarget[k] as ApprovalDetail | undefined;
        if (storedDet?.isApproved && !rawDet?.isApproved) {
          (target as any)[k] = storedDet;
        }
      });
    }

    if (!target.number?.trim() || !target.location?.trim() || !target.description?.trim()) {
      setFormError('شماره مجوز، محل اجرا و شرح عملیات پیش از ارسال به مهندس مشاور الزامی است.');
      showNotice('شماره مجوز، محل اجرا و شرح عملیات پیش از ارسال به مهندس مشاور الزامی است.', 'error');
      return;
    }

    // 1. Check Prerequisite Permit Gate
    const prereqCheck = evaluatePrerequisitePermit(target);
    if (!prereqCheck.isCleared) {
      setFormError(`مانع پیش‌نیاز مرحله قبلی: ${prereqCheck.reason}`);
      showNotice(`مانع پیش‌نیاز مرحله قبلی: ${prereqCheck.reason}`, 'error');
      return;
    }

    // 2. Check 6/6 Contractor Disciplines
    const allContApproved = PERMIT_DISCIPLINES.every(
      (d) => !!(target[`contractor${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined)?.isApproved,
    );
    if (!allContApproved) {
      setFormError('پیش از ارسال به سازمان مهندس مشاور، هر ۶ دیسیپلین پیمانکار باید تایید شده باشند.');
      showNotice('پیش از ارسال به سازمان مهندس مشاور، هر ۶ دیسیپلین پیمانکار باید تایید شده باشند.', 'error');
      return;
    }

    if (!isCurrentUserSiteOrPM && currentUser?.role !== 'SYSTEM_ADMIN') {
      showNotice('ارسال رسمی مجوز کار به سازمان مهندس مشاور انحصاراً در اختیار سرپرست کارگاه یا مدیر پروژه است.', 'error');
      return;
    }

    const currOrgId = currentUser?.orgId || target.ownerOrgId || 'org-contractor';
    const currentSt = WorkflowService.getStatus(target as any);
    const normalizedStatus =
      currentSt === WorkflowStatus.DRAFT ||
      currentSt === WorkflowStatus.IN_REVIEW ||
      currentSt === WorkflowStatus.REJECTED
        ? WorkflowStatus.APPROVED_INTERNAL
        : currentSt;

    const readyPermit: WorkPermit = {
      ...(target as WorkPermit),
      id: permitId,
      projectId: target.projectId || selectedProjectId,
      module: 'PERMITS',
      requiredDisciplines: PERMIT_DISCIPLINES.map((d) => d.key),
      status: normalizedStatus,
      workflowStatus: normalizedStatus,
      assigneeId: '',
      assigneeName: '',
      disciplineRoutingStage: 'CONTRACTOR_MANAGER',
      createdById: target.createdById || currentUser?.id || 'admin',
      ownerOrgId: target.ownerOrgId || currOrgId,
      currentOrgId: currentUser?.orgId || target.currentOrgId || currOrgId,
    };

    const existsInList = workPermits.some((x) => x.id === permitId);
    if (existsInList) {
      persistPermits((prev) => prev.map((x) => (x.id === permitId ? readyPermit : x)), readyPermit);
    } else {
      persistPermits((prev) => [readyPermit, ...prev], readyPermit);
    }

    setIsFormOpen(false);

    if (openWorkflowModal) {
      openWorkflowModal(readyPermit, 'SEND_TO_CONSULTANT');
    }
  };

  /**
   * Save permit and dispatch simultaneously to selected discipline engineers of the active organization (Contractor or Consultant)
   */
  const handleDispatchToSixDisciplines = (orgTab: 'contractor' | 'consultant') => {
    setFormError(null);
    if (!permitForm.number?.trim() || !permitForm.location?.trim() || !permitForm.description?.trim()) {
      const msg = 'لطفاً ابتدا محل دقیق اجرا و شرح عملیات را در بخش ۱ تکمیل نمایید.';
      setFormError(msg);
      showNotice(msg, 'error');
      return;
    }
    if (!permitForm.operationTypeCustom?.trim()) {
      const msg = 'لطفاً نوع عملیات مهندسی را در بخش ۱ وارد یا انتخاب نمایید.';
      setFormError(msg);
      showNotice(msg, 'error');
      return;
    }

    const prereqCheck = evaluatePrerequisitePermit(permitForm);

    const targetOrgType =
      orgTab === 'contractor' ? OrganizationType.CONTRACTOR : OrganizationType.CONSULTANT;

    // Auto-fill any unassigned discipline with a matching subordinate specialist (NEVER auto-pick self/manager over experts)
    const enrichedForm: Partial<WorkPermit> = { ...permitForm };
    const assignedUserIdSet = new Set<string>();
    const assignedUserNameSet = new Set<string>();

    PERMIT_DISCIPLINES.forEach((d) => {
      const fieldKey = `${orgTab}${d.key}` as keyof WorkPermit;
      const existingDetail = (enrichedForm[fieldKey] as ApprovalDetail) || emptyApproval();
      let uid = existingDetail.assignedUserId;
      let uname = existingDetail.assignedUserName;
      let udept = existingDetail.assignedUserDepartment;

      if (!uid && !existingDetail.isApproved) {
        const eligible = getEligibleOrgUsersForDiscipline(targetOrgType, d.key);
        const nonManagerExperts = eligible.filter(
          (u) => u.id !== currentUser?.id && !isUserSiteOrProjectManager(u),
        );
        const nonSelfFallback = eligible.filter((u) => u.id !== currentUser?.id);
        const autoPicked = nonManagerExperts[0] || nonSelfFallback[0];
        if (autoPicked) {
          uid = autoPicked.id;
          uname = formatUserDisplayFormal(autoPicked);
          udept = autoPicked.department || autoPicked.jobTitle;
        }
      }

      const nextDet: ApprovalDetail = {
        ...existingDetail,
        assignedUserId: uid,
        assignedUserName: uname,
        assignedUserDepartment: udept,
      };
      (enrichedForm as any)[fieldKey] = nextDet;

      if (uid && !nextDet.isApproved) {
        assignedUserIdSet.add(uid);
        if (uname) assignedUserNameSet.add(uname);
      }
    });

    if (orgTab === 'consultant' && assignedUserIdSet.size === 0) {
      const msg =
        'هیچ کارشناس ناظر دیسیپلینی برای ارجاع در سازمان مشاور انتخاب نشده است. لطفاً حداقل یک کارشناس ناظر در بخش ۳ انتخاب نمایید یا از دکمه تایید یکجا استفاده کنید.';
      setFormError(msg);
      showNotice(msg, 'error');
      return;
    }

    const currOrgId = currentUser?.orgId || (orgTab === 'consultant' ? 'org-consultant' : 'org-contractor');
    const resolvedCurrentOrgId =
      orgTab === 'consultant'
        ? currentUser?.orgId || permitForm.currentOrgId || currOrgId
        : currentUser?.orgId || permitForm.ownerOrgId || permitForm.currentOrgId || currOrgId;
    const senderName = currentUser ? formatUserDisplayFormal(currentUser) : 'ثبت‌کننده مجوز';
    const permitId = editingPermitId || `ewp-${Date.now()}`;
    const nowTs = Date.now();
    const nextStatus =
      orgTab === 'contractor' ? WorkflowStatus.IN_REVIEW : WorkflowStatus.IN_CONSULTANT_REVIEW;

    const assigneeIdsStr = Array.from(assignedUserIdSet).join(',');
    const assigneeNamesStr =
      assignedUserNameSet.size > 0
        ? Array.from(assignedUserNameSet).join('، ')
        : orgTab === 'contractor'
          ? 'کارشناسان دیسیپلین پیمانکار'
          : 'ناظران دیسیپلین مشاور';

    const savedPermit: WorkPermit = {
      ...(enrichedForm as WorkPermit),
      id: permitId,
      projectId: selectedProjectId,
      module: 'PERMITS',
      requiredDisciplines: PERMIT_DISCIPLINES.map((d) => d.key),
      status: nextStatus,
      workflowStatus: nextStatus,
      assigneeId: assigneeIdsStr || '',
      assigneeName: assigneeNamesStr || '',
      disciplineRoutingStage:
        orgTab === 'contractor' ? 'CONTRACTOR_DISCIPLINES' : 'CONSULTANT_DISCIPLINES',
      createdById: permitForm.createdById || currentUser?.id || 'admin',
      ownerOrgId: permitForm.ownerOrgId || currOrgId,
      currentOrgId: resolvedCurrentOrgId,
      updatedAt: nowTs,
      workflowHistory: [
        ...(permitForm.workflowHistory || []),
        {
          id: Math.random().toString(36).slice(2, 11),
          timestamp: nowTs,
          action: 'SUBMIT' as any,
          toStatus: nextStatus,
          actorUserId: currentUser?.id || 'admin',
          actorName: senderName,
          assigneeUserId: assigneeIdsStr || undefined,
          assigneeName: assigneeNamesStr || undefined,
          comment:
            orgTab === 'contractor'
              ? `ثبت و ارجاع مجوز کار به کارشناسان دیسیپلین پیمانکار (${assigneeNamesStr})`
              : `ارجاع مجوز کار به ناظران دیسیپلین مشاور (${assigneeNamesStr})`,
        },
      ],
    };

    if (editingPermitId) {
      persistPermits((prev) => prev.map((x) => (x.id === editingPermitId ? savedPermit : x)), savedPermit);
    } else {
      persistPermits((prev) => [savedPermit, ...prev], savedPermit);
    }

    if (currentUser) {
      NotificationService.markDocumentAsRead(savedPermit.id, currentUser.id, currentUser.username);
    }

    // Close modal immediately upon saving
    setIsFormOpen(false);
    setEditingPermitId(null);

    try {
      const fallbackActor: SystemUser = currentUser || {
        id: 'admin',
        username: 'admin',
        fullName: senderName,
        orgId: currOrgId,
        isActive: true,
        role: 'SYSTEM_ADMIN',
      };
      // Consolidate notifications per unique assigned expert so each expert receives ONE clean notification listing all their assigned disciplines
      const disciplinesByExpert = new Map<
        string,
        { orgId: string; discLabels: string[]; discShorts: string[] }
      >();
      PERMIT_DISCIPLINES.forEach((d) => {
        const detail = savedPermit[`${orgTab}${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
        if (detail?.assignedUserId && !detail.isApproved && detail.assignedUserId !== fallbackActor.id) {
          const targetUser = allSystemUsers.find((u) => u.id === detail.assignedUserId);
          const entry = disciplinesByExpert.get(detail.assignedUserId) || {
            orgId: targetUser?.orgId || savedPermit.currentOrgId || currOrgId,
            discLabels: [],
            discShorts: [],
          };
          entry.discLabels.push(d.label);
          entry.discShorts.push(d.short);
          disciplinesByExpert.set(detail.assignedUserId, entry);
        }
      });

      disciplinesByExpert.forEach((info, targetUserId) => {
        const shortList = info.discShorts.join('، ');
        const labelList = info.discLabels.join('، ');
        NotificationService.sendDocumentNotification({
          type: 'WORKFLOW',
          action: 'SUBMIT',
          module: 'PERMITS',
          item: savedPermit,
          actor: fallbackActor,
          targetUserId,
          targetOrgId: info.orgId,
          documentTitle: `درخواست تایید دیسیپلین (${shortList}) — مجوز کار ${savedPermit.number}`,
          documentCode: savedPermit.number,
          message: `مجوز کار مهندسی «${savedPermit.operationTypeCustom || savedPermit.description}» در موقعیت «${savedPermit.location}» جهت بررسی و تایید تخصصی دیسیپلین‌های «${labelList}» به کارتابل شما ارجاع شد.`,
          priority: 'HIGH',
        });
      });
    } catch (err) {
      console.error('Error dispatching discipline notifications:', err);
    }

    if (!prereqCheck.isCleared) {
      const prereqCode = prereqCheck.prereqPermit?.number || savedPermit.prerequisitePermitNumber || 'مرحله قبل';
      showNotice(
        `مجوز کار ${savedPermit.number} ثبت و به دیسیپلین‌ها (${assigneeNamesStr}) ارجاع شد؛ اما تا تایید نهایی مجوز پیش‌نیاز (${prereqCode}) و چک‌لیست‌های آن، ارسال به مشاور و صدور نهایی قفل می‌ماند.`,
        'warning',
      );
    } else {
      showNotice(
        `مجوز کار ${savedPermit.number} ثبت شد و به کارتابل کارشناسان دیسیپلین (${assigneeNamesStr}) ارجاع گردید.`,
        'success',
      );
    }
  };

  /**
   * Direct final issuance by Consultant Site Supervision Head / Project Manager once 6/6 Consultant disciplines are approved
   */
  const handleConsultantFinalIssuePermit = (targetPermitSource?: Partial<WorkPermit>) => {
    const targetPermit = (targetPermitSource || permitForm) as WorkPermit;

    // 1. Check Prerequisite Permit Gate
    const prereqCheck = evaluatePrerequisitePermit(targetPermit);
    if (!prereqCheck.isCleared) {
      setFormError(`مانع پیش‌نیاز مرحله قبلی: ${prereqCheck.reason}`);
      showNotice(`مانع پیش‌نیاز مرحله قبلی: ${prereqCheck.reason}`, 'error');
      return;
    }

    // 2. Verify Consultant has defined & approved the checklist for this operation
    const chkList = targetPermit.checklistResponses || [];
    if (chkList.length === 0) {
      setFormError(
        'برای این عملیات مهندسی هنوز چک‌لیستی تعریف نشده است. لطفاً ابتدا در بخش ۲، چک‌لیست این عملیات را به عنوان مهندس مشاور تعریف نمایید.',
      );
      showNotice(
        'ابتدا چک‌لیست این عملیات مهندسی را در بخش ۲ تعریف و تایید نمایید.',
        'error',
      );
      return;
    }
    const unapprovedChk = chkList.filter((c) => c.status !== 'YES');
    if (unapprovedChk.length > 0) {
      setFormError(
        'تمامی بندهای چک‌لیست مهندس مشاور در بخش ۲ باید پیش از صدور مجوز کار تایید (✓) شده باشند.',
      );
      showNotice(
        'تمامی بندهای چک‌لیست مهندس مشاور باید پیش از صدور مجوز کار تایید شوند.',
        'error',
      );
      return;
    }

    // 3. Verify 6/6 Consultant disciplines
    const allConsApproved = PERMIT_DISCIPLINES.every(
      (d) => !!(targetPermit[`consultant${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined)?.isApproved,
    );
    if (!allConsApproved) {
      showNotice('تا زمان تایید کامل هر ۶ دیسیپلین نظارت (۶ از ۶)، امکان صدور نهایی مجوز کار وجود ندارد.', 'error');
      return;
    }
    if (!isCurrentUserSiteOrPM && currentUser?.role !== 'SYSTEM_ADMIN') {
      showNotice('صدور نهایی مجوز کار انحصاراً در اختیار سرپرست دستگاه نظارت یا مدیر پروژه مشاور است.', 'error');
      return;
    }

    const actorName = currentUser ? formatUserDisplayFormal(currentUser) : 'سرپرست دستگاه نظارت';
    const stampTime = `${new Date().toLocaleDateString('fa-IR')} ${new Date().toLocaleTimeString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const issuedPermit: WorkPermit = {
      ...targetPermit,
      status: WorkflowStatus.APPROVED_BY_CONSULTANT,
      workflowStatus: WorkflowStatus.APPROVED_BY_CONSULTANT,
      assigneeId: '',
      assigneeName: '',
      disciplineRoutingStage: 'ISSUED',
      checklistDefinedByConsultant: true,
      supervisorManagerApproved: true,
      consultantSiteManagerApproval: {
        isApproved: true,
        comment: targetPermit.supervisorConditions || 'تایید نهایی و صدور مجوز شروع عملیات اجرایی توسط دستگاه نظارت',
        date: stampTime,
        userId: currentUser?.id,
        userName: actorName,
        userRole: currentUser?.jobTitle || 'سرپرست دستگاه نظارت',
        signature: userHrProfile?.signature || currentUser?.signature,
      },
      workflowHistory: [
        ...(targetPermit.workflowHistory || []),
        {
          id: Math.random().toString(36).slice(2, 11),
          timestamp: Date.now(),
          action: 'APPROVE',
          toStatus: WorkflowStatus.APPROVED_BY_CONSULTANT,
          actorUserId: currentUser?.id || 'admin',
          actorName,
          comment: 'تایید نهایی چک‌لیست و ۶ دیسیپلین نظارت و صدور رسمی مجوز شروع عملیات اجرایی',
        },
      ],
    };

    persistPermits((prev) => prev.map((x) => (x.id === issuedPermit.id ? issuedPermit : x)), issuedPermit);
    if (editingPermitId === issuedPermit.id) {
      setPermitForm(issuedPermit);
    }

    if (issuedPermit.createdById) {
      const fallbackActor: SystemUser = currentUser || {
        id: 'admin',
        username: 'admin',
        fullName: actorName,
        orgId: issuedPermit.currentOrgId || 'org-consultant',
        isActive: true,
        role: 'SYSTEM_ADMIN',
      };
      NotificationService.sendDocumentNotification({
        type: 'WORKFLOW',
        action: 'FINAL_APPROVE',
        module: 'PERMITS',
        item: issuedPermit,
        actor: fallbackActor,
        targetUserId: issuedPermit.createdById,
        targetOrgId: issuedPermit.ownerOrgId,
        documentTitle: `صدور نهایی مجوز کار مهندسی ${issuedPermit.number}`,
        documentCode: issuedPermit.number,
        message: `مجوز کار «${issuedPermit.operationTypeCustom || issuedPermit.description}» در موقعیت «${issuedPermit.location}» توسط دستگاه نظارت تایید و صادر گردید و مجاز به اجرا است.`,
        priority: 'HIGH',
      });
    }

    showNotice(`مجوز کار مهندسی ${issuedPermit.number} رسماً صادر گردید و در کارگاه مجاز به اجرا است.`, 'success');
    setIsFormOpen(false);
  };

  // Create a linked Draft ProjectMinute in Technical Office (Minutes & Metres) from an approved/closed Work Permit
  const handleCreateMinuteFromPermit = (targetPermit: WorkPermit) => {
    const minutesList = loadSafeJson<any[]>('hamyar_minutes', []);
    const existingLinked = minutesList.find(
      (m) => m.linkedPermitId === targetPermit.id || (targetPermit.linkedMinuteId && m.id === targetPermit.linkedMinuteId),
    );
    if (existingLinked) {
      showNotice(`صورت‌جلسه شماره ${existingLinked.number} قبلاً از روی این مجوز کار ایجاد شده است.`, 'warning');
      return existingLinked;
    }
    const nextIdx = minutesList.length + 101;
    const minNumber = `MIN-${nextIdx}`;
    const today = new Date().toLocaleDateString('fa-IR');
    const actorName = currentUser ? formatUserDisplayFormal(currentUser) : 'کارشناس دفتر فنی';
    const catCfg = resolveCategoryConfig(targetPermit.category);
    const opTitle = targetPermit.operationTypeCustom?.trim() || catCfg.shortLabel;
    const newMinute = {
      id: `min-ewp-${Date.now()}`,
      projectId: targetPermit.projectId || selectedProjectId,
      number: minNumber,
      date: today,
      location: targetPermit.location,
      elevationOrAxis: [targetPermit.axisRange, targetPermit.elevationLevel].filter(Boolean).join(' / '),
      drawingRef: targetPermit.linkedDrawingNumber
        ? `${targetPermit.linkedDrawingNumber}${targetPermit.drawingRevision ? ` (${targetPermit.drawingRevision})` : ''}`
        : '',
      linkedPermitId: targetPermit.id,
      minuteCategory:
        targetPermit.category === 'REBAR_FORMWORK' || targetPermit.category === 'EXCAVATION'
          ? 'HIDDEN_WORK'
          : 'WORK_VOLUME',
      discipline:
        targetPermit.category === 'ELECTRICAL'
          ? 'ELECTRICAL'
          : targetPermit.category === 'PIPING_MECHANICAL'
            ? 'MECHANICAL'
            : 'CIVIL',
      disciplineTitle: opTitle,
      description: `صورت‌جلسه احجام و تایید اجرای «${opTitle}» مطابق مجوز کار مهندسی ${targetPermit.number} — ${targetPermit.description}`,
      status: WorkflowStatus.DRAFT,
      createdById: currentUser?.id || 'admin',
      ownerOrgId: currentUser?.orgId || 'org-contractor',
      currentOrgId: currentUser?.orgId || 'org-contractor',
      workflowHistory: [
        {
          id: Math.random().toString(36).slice(2, 11),
          timestamp: Date.now(),
          action: 'CREATE',
          toStatus: WorkflowStatus.DRAFT,
          actorUserId: currentUser?.id || 'admin',
          actorName,
          comment: `تولید خودکار پیش‌نویس صورت‌جلسه از روی اختتام مجوز کار مهندسی ${targetPermit.number}`,
        },
      ],
    };
    const nextMinutes = [newMinute, ...minutesList];
    localStorage.setItem('hamyar_minutes', JSON.stringify(nextMinutes));
    window.dispatchEvent(new Event('minutes-updated'));

    const updatedPermit: WorkPermit = {
      ...targetPermit,
      linkedMinuteId: newMinute.id,
      linkedMinuteNumber: minNumber,
    };
    persistPermits((prev) => prev.map((x) => (x.id === targetPermit.id ? updatedPermit : x)), updatedPermit);
    showNotice(
      `پیش‌نویس صورت‌جلسه کارگاهی (${minNumber}) در بخش صورت‌جلسات و ریزمتره ایجاد و به مجوز ${targetPermit.number} متصل شد.`,
      'success',
    );
    return newMinute;
  };

  const handleSavePermit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlyDossier) {
      setIsFormOpen(false);
      return;
    }
    const isReturnedContractorEdit =
      Boolean(editingPermitId) &&
      canEditContractorFields &&
      formCurrentWorkflowStatus === WorkflowStatus.REJECTED;

    if (!isReturnedContractorEdit && canEditContractorFields && formContractorApprovedCount < 6 && !isContractorAlreadyDispatched && !editingPermitId) {
      handleDispatchToSixDisciplines('contractor');
      return;
    }
    if (canEditConsultantFields && formConsultantApprovedCount < 6 && !isConsultantAlreadyDispatched) {
      handleDispatchToSixDisciplines('consultant');
      return;
    }
    if ((isContractorAlreadyDispatched && !isCurrentUserSiteOrPM) || (isConsultantAlreadyDispatched && !isCurrentUserSiteOrPM)) {
      setIsFormOpen(false);
      return;
    }
    setFormError(null);
    if (!permitForm.number?.trim() || !permitForm.location?.trim() || !permitForm.description?.trim()) {
      setFormError('شماره مجوز کار، محل دقیق اجرا و شرح عملیات الزامی هستند.');
      return;
    }
    if (!permitForm.operationTypeCustom?.trim()) {
      setFormError('لطفاً نوع عملیات مهندسی را وارد نمایید یا یکی از برچسب‌های پیشنهادی را انتخاب کنید.');
      return;
    }

    const currOrgId = currentUser?.orgId || 'org-contractor';
    const currName = currentUser
      ? formatUserDisplayFormal(currentUser, SystemAdminService.getOrganization(currOrgId))
      : 'کاربر سیستم';

    const activeOrgPrefix: 'contractor' | 'consultant' =
      editScope === 'CONSULTANT_REVIEW' ? 'consultant' : 'contractor';
    const pendingSelected = PERMIT_DISCIPLINES.reduce(
      (acc, d) => {
        const det = permitForm[`${activeOrgPrefix}${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
        if (det?.assignedUserId && !det.isApproved) {
          acc.ids.add(det.assignedUserId);
          if (det.assignedUserName) acc.names.add(det.assignedUserName);
        }
        return acc;
      },
      { ids: new Set<string>(), names: new Set<string>() },
    );
    const syncedAssigneeId = isReturnedContractorEdit
      ? permitForm.assigneeId
      : pendingSelected.ids.size > 0
        ? Array.from(pendingSelected.ids).join(',')
        : permitForm.assigneeId;
    const syncedAssigneeName = isReturnedContractorEdit
      ? permitForm.assigneeName
      : pendingSelected.names.size > 0
        ? Array.from(pendingSelected.names).join('، ')
        : permitForm.assigneeName;

    if (editingPermitId) {
      const existing = workPermits.find((x) => x.id === editingPermitId);
      if (existing && currentUser && WorkflowService.isWorkPermitLockedForSender(existing, currentUser)) {
        setFormError('این مجوز کار پس از ارسال به سازمان دیگر برای شما قفل است.');
        return;
      }

      const nowTs = Date.now();
      const updatedRec: WorkPermit = {
        ...(existing as WorkPermit),
        ...permitForm,
        id: editingPermitId,
        projectId: selectedProjectId,
        module: 'PERMITS',
        requiredDisciplines: PERMIT_DISCIPLINES.map((d) => d.key),
        assigneeId: syncedAssigneeId,
        assigneeName: syncedAssigneeName,
        updatedAt: nowTs,
        workflowHistory: [
          ...(existing?.workflowHistory || []),
          {
            id: Math.random().toString(36).slice(2, 11),
            timestamp: nowTs,
            action: 'EDIT' as any,
            toStatus: (permitForm.status || existing?.status || WorkflowStatus.DRAFT) as WorkflowStatus,
            actorUserId: currentUser?.id || 'admin',
            actorName: currName,
            comment:
              editScope === 'CONSULTANT_REVIEW'
                ? 'ثبت بررسی چک‌لیست، دیسیپلین‌ها و شروط دستگاه نظارت'
                : isReturnedContractorEdit
                  ? 'اعمال اصلاحات پیمانکار روی مجوز کار عودت‌خورده'
                  : 'بروزرسانی مشخصات مجوز کار و مسیردهی دیسیپلین‌ها',
          },
        ],
      };
      persistPermits((prev) => prev.map((x) => (x.id === editingPermitId ? updatedRec : x)), updatedRec);
      showNotice(`مجوز کار مهندسی ${updatedRec.number} با موفقیت ذخیره شد.`, 'success');
    } else {
      const newRec: WorkPermit = {
        ...(permitForm as WorkPermit),
        id: `ewp-${Date.now()}`,
        projectId: selectedProjectId,
        module: 'PERMITS',
        requiredDisciplines: PERMIT_DISCIPLINES.map((d) => d.key),
        contractorManagerApproved: false,
        supervisorManagerApproved: false,
        status: WorkflowStatus.DRAFT,
        assigneeId: syncedAssigneeId,
        assigneeName: syncedAssigneeName,
        createdById: currentUser?.id || 'admin',
        ownerOrgId: currOrgId,
        currentOrgId: currOrgId,
        workflowHistory: [
          {
            id: Math.random().toString(36).slice(2, 11),
            timestamp: Date.now(),
            action: 'CREATE',
            toStatus: WorkflowStatus.DRAFT,
            actorUserId: currentUser?.id || 'admin',
            actorName: currName,
            comment: 'ایجاد پیش‌نویس مجوز کار مهندسی',
          },
        ],
      };
      persistPermits((prev) => [newRec, ...prev], newRec);
      showNotice(`پیش‌نویس مجوز کار مهندسی ${newRec.number} ثبت شد.`, 'success');
    }
    setIsFormOpen(false);
  };

  // --- Operational Handlers ---
  const handleConfirmExtend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendTarget || !extendReason.trim()) return;
    const actor = currentUser ? formatUserDisplayFormal(currentUser) : 'ناظر مقیم';
    const record = {
      id: `ext-${Date.now()}`,
      extendedAt: `${new Date().toLocaleDateString('fa-IR')} ${new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}`,
      previousEndTime: extendTarget.endTime || '17:00',
      newEndTime: extendNewEndTime,
      newDate: extendNewEndDate || extendTarget.endDate || extendTarget.date,
      reason: extendReason.trim(),
      extendedBy: actor,
    };
    const updated: WorkPermit = {
      ...extendTarget,
      endTime: extendNewEndTime,
      endDate: extendNewEndDate || extendTarget.endDate || extendTarget.date,
      validityStatus: 'EXTENDED',
      extensionHistory: [...(extendTarget.extensionHistory || []), record],
      workflowHistory: [
        ...(extendTarget.workflowHistory || []),
        {
          id: Math.random().toString(36).slice(2, 11),
          timestamp: Date.now(),
          action: 'EXTEND_PERMIT' as any,
          toStatus: WorkflowService.getStatus(extendTarget),
          actorUserId: currentUser?.id || 'admin',
          actorName: actor,
          comment: `تمدید اعتبار مجوز تا تاریخ ${record.newDate} ساعت ${extendNewEndTime} — ${extendReason.trim()}`,
        },
      ],
    };
    persistPermits((prev) => prev.map((x) => (x.id === extendTarget.id ? updated : x)), updated);
    showNotice(`بازه اجرایی مجوز ${updated.number} تا ساعت ${extendNewEndTime} تمدید شد.`, 'success');
    setExtendTarget(null);
  };

  const handleConfirmSuspend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!suspendTarget || !suspendReason.trim()) return;
    if (!canIssueOrLiftHold) {
      showNotice('صدور دستور توقف فنی (Hold) صرفاً در اختیار مهندسین مشاور، کارفرما یا مسئول HSE است.', 'error');
      return;
    }
    const actor = currentUser ? formatUserDisplayFormal(currentUser) : 'دستگاه نظارت';
    const nowLabel = `${new Date().toLocaleDateString('fa-IR')} ${new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}`;
    const updated: WorkPermit = {
      ...suspendTarget,
      validityStatus: 'SUSPENDED',
      suspensionReason: suspendReason.trim(),
      suspendedBy: actor,
      suspendedAt: nowLabel,
      workflowHistory: [
        ...(suspendTarget.workflowHistory || []),
        {
          id: Math.random().toString(36).slice(2, 11),
          timestamp: Date.now(),
          action: 'SUSPEND_SWO' as any,
          toStatus: WorkflowService.getStatus(suspendTarget),
          actorUserId: currentUser?.id || 'admin',
          actorName: actor,
          comment: `تعلیق فنی / دستور توقف عملیات: ${suspendReason.trim()}`,
        },
      ],
    };
    persistPermits((prev) => prev.map((x) => (x.id === suspendTarget.id ? updated : x)), updated);
    showNotice(`مجوز کار مهندسی ${updated.number} متوقف (Hold) شد.`, 'warning');
    setSuspendTarget(null);
  };

  const handleResumePermit = (p: WorkPermit) => {
    if (!canIssueOrLiftHold) {
      showNotice('رفع توقف فنی صرفاً توسط دستگاه نظارت (مشاور)، کارفرما یا واحد HSE مجاز است.', 'error');
      return;
    }
    const actor = currentUser ? formatUserDisplayFormal(currentUser) : 'سرپرست نظارت';
    const updated: WorkPermit = {
      ...p,
      validityStatus: 'VALID',
      suspensionReason: undefined,
      workflowHistory: [
        ...(p.workflowHistory || []),
        {
          id: Math.random().toString(36).slice(2, 11),
          timestamp: Date.now(),
          action: 'RESUME_PERMIT' as any,
          toStatus: WorkflowService.getStatus(p),
          actorUserId: currentUser?.id || 'admin',
          actorName: actor,
          comment: 'رفع توقف فنی و بازگشت مجوز به وضعیت مجاز اجرایی',
        },
      ],
    };
    persistPermits((prev) => prev.map((x) => (x.id === p.id ? updated : x)), updated);
    showNotice(`توقف مجوز ${p.number} رفع گردید.`, 'success');
  };

  const handleConfirmCloseOut = (e: React.FormEvent) => {
    e.preventDefault();
    if (!closeOutTarget) return;
    const actor = currentUser ? formatUserDisplayFormal(currentUser) : 'سرپرست کارگاه';
    const nowLabel = `${new Date().toLocaleDateString('fa-IR')} ${new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' })}`;
    const updated: WorkPermit = {
      ...closeOutTarget,
      validityStatus: 'CLOSED',
      closeOut: {
        isClosed: true,
        closedAt: nowLabel,
        closedBy: actor,
        ...closeOutDraft,
      },
      workflowHistory: [
        ...(closeOutTarget.workflowHistory || []),
        {
          id: Math.random().toString(36).slice(2, 11),
          timestamp: Date.now(),
          action: 'CLOSE_PERMIT' as any,
          toStatus: WorkflowService.getStatus(closeOutTarget),
          actorUserId: currentUser?.id || 'admin',
          actorName: actor,
          comment: `اختتام و تحویل عملیات مجوز کار${closeOutDraft.remarks ? ` — ${closeOutDraft.remarks}` : ''}`,
        },
      ],
    };
    persistPermits((prev) => prev.map((x) => (x.id === closeOutTarget.id ? updated : x)), updated);
    if (closeOutCreateMinute && closeOutDraft.readyForMetre) {
      handleCreateMinuteFromPermit(updated);
    } else {
      showNotice(`مجوز کار مهندسی ${updated.number} اختتام یافت.`, 'success');
    }
    setCloseOutTarget(null);
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    const p = deleteTarget;
    persistPermits((prev) => prev.filter((x) => x.id !== p.id));
    DocumentCascadeService.afterDocumentDeleted({
      projectId: p.projectId || selectedProjectId || undefined,
      recordId: p.id,
      relatedIds: [p.number, p.linkedHsePermitId].filter(Boolean) as string[],
      affectedKeys: ['hamyar_permits'],
      eventsToDispatch: ['permits-updated', 'hse-records-updated'],
    });
    showNotice(`مجوز کار مهندسی ${p.number} حذف شد.`, 'warning');
    setDeleteTarget(null);
  };

  const activeCategoryConfig = useMemo(
    () => resolveCategoryConfig(permitForm.category),
    [permitForm.category],
  );

  const formPrerequisiteGate = useMemo(
    () => evaluatePrerequisitePermit(permitForm),
    [evaluatePrerequisitePermit, permitForm],
  );

  const renderCategoryIcon = (catId: WorkPermitCategory, size = 16) => {
    switch (catId) {
      case 'CONCRETING':
      case 'REBAR_FORMWORK':
        return <Layers size={size} />;
      case 'ELECTRICAL':
        return <Zap size={size} />;
      case 'STEEL_STRUCTURE':
      case 'PIPING_MECHANICAL':
        return <Wrench size={size} />;
      case 'EXCAVATION':
      case 'ASPHALT_ROAD':
        return <Compass size={size} />;
      case 'COMMISSIONING':
        return <FileCheck2 size={size} />;
      default:
        return <HardHat size={size} />;
    }
  };

  // Count approved disciplines on current form
  const formContractorApprovedCount = useMemo(
    () =>
      PERMIT_DISCIPLINES.filter(
        (d) => !!(permitForm[`contractor${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined)?.isApproved,
      ).length,
    [permitForm],
  );
  const formConsultantApprovedCount = useMemo(
    () =>
      PERMIT_DISCIPLINES.filter(
        (d) => !!(permitForm[`consultant${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined)?.isApproved,
      ).length,
    [permitForm],
  );

  // Whether this permit has already been dispatched to disciplines (receiving reviewers should only approve/reject, not re-dispatch)
  const formCurrentWorkflowStatus = WorkflowService.getStatus(permitForm as any);
  const isContractorAlreadyDispatched =
    Boolean(editingPermitId) &&
    formCurrentWorkflowStatus !== WorkflowStatus.DRAFT &&
    formCurrentWorkflowStatus !== WorkflowStatus.REJECTED &&
    (formCurrentWorkflowStatus === WorkflowStatus.IN_REVIEW ||
      permitForm.disciplineRoutingStage === 'CONTRACTOR_DISCIPLINES');

  const isConsultantAlreadyDispatched =
    Boolean(editingPermitId) &&
    formCurrentWorkflowStatus === WorkflowStatus.IN_CONSULTANT_REVIEW &&
    permitForm.disciplineRoutingStage === 'CONSULTANT_DISCIPLINES';

  const activeBankTemplate = useMemo(
    () =>
      consultantChecklists.find((t) => t.id === selectedBankTplId) ||
      consultantChecklists[0] ||
      null,
    [consultantChecklists, selectedBankTplId],
  );

  return (
    <div className="space-y-5 text-right" dir="rtl">
      {/* Header Toolbar */}
      <div className="bg-white rounded-3xl border border-[#e5ded0] p-5 md:p-6 flex flex-col xl:flex-row items-start xl:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-stone-900 text-[#ffc745] flex items-center justify-center shrink-0">
            <FileSignature size={24} />
          </div>
          <div>
            <h2 className="text-lg font-black text-stone-900 tracking-tight">
              مجوزهای کار مهندسی و شروع عملیات اجرایی (Work Permits)
            </h2>
            <p className="text-xs font-bold text-stone-500 mt-1">
              چک‌لیست مصوب مهندس مشاور، کنترل پیش‌نیاز مرحله قبلی و تایید ۶ دیسیپلین تخصصی · پروژه{' '}
              {currentProject?.title || 'جاری'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto justify-end">
          <div className="flex items-center bg-[#faf8f4] border border-[#e5ded0] p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('TABLE')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'TABLE' ? 'bg-stone-900 text-[#ffc745]' : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <Table2 size={14} />
              <span>جدول مجوزها</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('LIVE_BOARD')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'LIVE_BOARD' ? 'bg-stone-900 text-[#ffc745]' : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <LayoutGrid size={14} />
              <span>کارت‌های جبهه کار</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!selectedBankTplId && consultantChecklists[0]) {
                setSelectedBankTplId(consultantChecklists[0].id);
              }
              setIsChecklistBankOpen(true);
            }}
            className="px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 text-xs font-black flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <ListChecks size={15} />
            <span>بانک چک‌لیست‌های مهندس مشاور</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setPrintModalState({
                kind: 'SUMMARY_ALL',
                useActiveFilters: hasActiveFilters,
              })
            }
            className="px-3.5 py-2 rounded-xl bg-stone-900 text-[#ffc745] hover:bg-stone-800 text-xs font-black flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Printer size={15} />
            <span>چاپ گزارش</span>
          </button>

          {canCreate && (
            <button
              type="button"
              onClick={openCreateForm}
              className="px-4 py-2 rounded-xl bg-[#ffc745] hover:bg-amber-400 text-stone-950 text-xs font-black flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus size={16} />
              <span>ثبت درخواست مجوز کار</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Toast Notice */}
      {notice && (
        <div
          className={`px-4 py-3 rounded-2xl border text-xs font-black flex items-center justify-between gap-3 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : notice.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'success' ? (
              <CheckCircle2 size={16} />
            ) : notice.type === 'warning' ? (
              <AlertTriangle size={16} />
            ) : (
              <ShieldAlert size={16} />
            )}
            <span>{notice.message}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="p-1 rounded hover:bg-black/5">
            <X size={14} />
          </button>
        </div>
      )}

      {/* 4 Clean KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#e5ded0] p-4 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold text-stone-500">کل مجوزهای ثبت‌شده پروژه</div>
            <div className="text-2xl font-black text-stone-900 tabular-nums mt-1">
              {kpis.total.toLocaleString('fa-IR')}
            </div>
            <div className="text-[11px] font-bold text-stone-500 mt-1 flex items-center gap-1.5">
              <span>صادرشده توسط نظارت: {kpis.finalized.toLocaleString('fa-IR')}</span>
              <span aria-hidden="true">·</span>
              <span>در جریان تایید: {(kpis.total - kpis.finalized).toLocaleString('fa-IR')}</span>
            </div>
          </div>
          <div className="w-11 h-11 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-stone-800 flex items-center justify-center shrink-0">
            <FileSignature size={20} />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#e5ded0] p-4 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold text-stone-500">مجوزهای صادرشده و فعال امروز</div>
            <div className="text-2xl font-black text-emerald-700 tabular-nums mt-1">
              {kpis.activeToday.toLocaleString('fa-IR')}
            </div>
            <div className="text-[11px] font-bold text-stone-500 mt-1">
              دارای تایید ۶ دیسیپلین و مجوز شروع کار
            </div>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
            <ShieldCheck size={20} />
          </div>
        </div>

        <button
          type="button"
          onClick={() => setOnlyPendingMyAction((v) => !v)}
          className={`text-right rounded-2xl border p-4 flex items-center justify-between transition-colors ${
            onlyPendingMyAction
              ? 'bg-amber-50 border-amber-400'
              : 'bg-white border-[#e5ded0] hover:bg-[#faf8f4]'
          }`}
        >
          <div>
            <div className="text-[11px] font-bold text-stone-500">در انتظار تایید دیسیپلین / اقدام شما</div>
            <div className="text-2xl font-black text-amber-700 tabular-nums mt-1">
              {kpis.pendingMine.toLocaleString('fa-IR')}
            </div>
            <div className="text-[11px] font-bold text-amber-800 mt-1">
              {onlyPendingMyAction ? 'فیلتر کارتابل شما فعال است (لغو)' : 'کلیک برای فیلتر مجوزهای منتظر شما'}
            </div>
          </div>
          <div className="w-11 h-11 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
            <UserCheck size={20} />
          </div>
        </button>

        <button
          type="button"
          onClick={() => setValidityFilter((prev) => (prev === 'ATTENTION' ? 'ALL' : 'ATTENTION'))}
          className={`text-right rounded-2xl border p-4 flex items-center justify-between transition-colors ${
            validityFilter === 'ATTENTION'
              ? 'bg-rose-50 border-rose-400'
              : 'bg-white border-[#e5ded0] hover:bg-[#faf8f4]'
          }`}
        >
          <div>
            <div className="text-[11px] font-bold text-stone-500">منقضی، متوقف یا منتظر پیش‌نیاز</div>
            <div className="text-2xl font-black text-rose-700 tabular-nums mt-1">
              {kpis.attentionCount.toLocaleString('fa-IR')}
            </div>
            <div className="text-[11px] font-bold text-rose-700 mt-1">
              {validityFilter === 'ATTENTION' ? 'نمایش موارد هشداردار (همه)' : 'کلیک برای مشاهده موارد متوقف/منقضی'}
            </div>
          </div>
          <div className="w-11 h-11 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0">
            <ShieldAlert size={20} />
          </div>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-2xl border border-[#e5ded0] p-4">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="جستجوی شماره مجوز، نوع عملیات، محل اجرا، نقشه IFC..."
              className="w-full pr-10 pl-3 py-2 bg-[#faf8f4] border border-[#e5ded0] rounded-xl text-xs font-bold text-stone-800 outline-none focus:border-stone-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={validityFilter}
              onChange={(e) => setValidityFilter(e.target.value)}
              className="px-3 py-2 bg-[#faf8f4] border border-[#e5ded0] rounded-xl text-xs font-bold text-stone-800 outline-none"
            >
              <option value="ALL">همه وضعیت‌های اجرایی</option>
              <option value="VALID">معتبر و مجاز به اجرا</option>
              <option value="EXTENDED">تمدید شده</option>
              <option value="EXPIRED">منقضی شده</option>
              <option value="SUSPENDED">متوقف (Hold)</option>
              <option value="CLOSED">اختتام یافته</option>
            </select>

            <select
              value={workflowFilter}
              onChange={(e) => setWorkflowFilter(e.target.value)}
              className="px-3 py-2 bg-[#faf8f4] border border-[#e5ded0] rounded-xl text-xs font-bold text-stone-800 outline-none"
            >
              <option value="ALL">همه مراحل گردش سند</option>
              <option value={WorkflowStatus.DRAFT}>پیش‌نویس</option>
              <option value={WorkflowStatus.IN_REVIEW}>در جریان تایید ۶ دیسیپلین پیمانکار</option>
              <option value={WorkflowStatus.APPROVED_INTERNAL}>تایید ۶ دیسیپلین پیمانکار (منتظر سرپرست کارگاه)</option>
              <option value={WorkflowStatus.SENT_TO_CONSULTANT}>در کارتابل مهندس مشاور (۶ دیسیپلین نظارت)</option>
              <option value={WorkflowStatus.APPROVED_BY_CONSULTANT}>صادر شده توسط دستگاه نظارت (نهایی)</option>
              <option value={WorkflowStatus.REJECTED}>رد / برگشت خورده</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Content: Table OR Live Board */}
      {filteredList.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#e5ded0] p-16 text-center space-y-3">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#faf8f4] border border-[#e5ded0] text-stone-400 flex items-center justify-center">
            <FileSignature size={28} />
          </div>
          <h3 className="text-sm font-black text-stone-800">هیچ مجوز کار مهندسی با فیلترهای فعلی یافت نشد</h3>
          <p className="text-xs font-bold text-stone-500">
            برای شروع عملیات اجرایی و اخذ تایید ۶ دیسیپلین کارگاه، یک درخواست مجوز کار ثبت نمایید.
          </p>
          {canCreate && (
            <button
              type="button"
              onClick={openCreateForm}
              className="mt-2 px-5 py-2.5 rounded-xl bg-stone-900 text-[#ffc745] text-xs font-black inline-flex items-center gap-2 hover:bg-stone-800"
            >
              <Plus size={15} /> ثبت اولین درخواست مجوز کار
            </button>
          )}
        </div>
      ) : viewMode === 'LIVE_BOARD' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredList.map((entry) => {
            const {
              permit: p,
              catCfg,
              operationLabel,
              effectiveValidity,
              isIssuedAndApproved,
              prereqGate,
              contractorApprovedCount,
              consultantApprovedCount,
              allContractorDiscApproved,
              allConsultantDiscApproved,
              myPendingDisciplines,
            } = entry;
            const riskMeta = RISK_LEVEL_META[p.riskLevel || catCfg.defaultRisk];
            const valMeta = VALIDITY_META[effectiveValidity];
            const st = WorkflowService.getStatus(p);
            const isHighlighted = highlightedRecordId === p.id;
            const orgPrefix: 'contractor' | 'consultant' =
              userOrgType === OrganizationType.CONSULTANT ? 'consultant' : 'contractor';
            const isSenderLocked =
              !!currentUser && WorkflowService.isWorkPermitLockedForSender(p, currentUser);
            const isContractorManagerOnReturnedOrDraft =
              !isIssuedAndApproved &&
              (userOrgType === OrganizationType.CONTRACTOR || currentUser?.role === 'SYSTEM_ADMIN') &&
              isCurrentUserSiteOrPM &&
              (st === WorkflowStatus.REJECTED || st === WorkflowStatus.DRAFT || st === WorkflowStatus.IN_REVIEW);
            const canEditPermit =
              !isSenderLocked &&
              !p.isFinalFrozen &&
              !isIssuedAndApproved &&
              (!currentUser || isContractorManagerOnReturnedOrDraft || WorkflowService.canEdit(p, currentUser));
            const canDeletePermit =
              !isSenderLocked &&
              !p.isFinalFrozen &&
              !isIssuedAndApproved &&
              (currentUser?.role === 'SYSTEM_ADMIN' ||
                isContractorManagerOnReturnedOrDraft ||
                (!currentUser && (st === WorkflowStatus.DRAFT || st === WorkflowStatus.REJECTED)) ||
                (!!currentUser &&
                  (WorkflowService.canDelete(p, currentUser) ||
                    ((st === WorkflowStatus.DRAFT || st === WorkflowStatus.REJECTED) &&
                      p.createdById === currentUser.id))));

            const canConsultantIssueNow =
              !isIssuedAndApproved &&
              (st === WorkflowStatus.SENT_TO_CONSULTANT || st === WorkflowStatus.IN_CONSULTANT_REVIEW) &&
              allConsultantDiscApproved &&
              (userOrgType === OrganizationType.CONSULTANT || currentUser?.role === 'SYSTEM_ADMIN') &&
              isCurrentUserSiteOrPM;

            return (
              <div
                key={p.id}
                id={`record-${p.id}`}
                className={`bg-white rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-all ${
                  isHighlighted ? 'border-amber-500 ring-2 ring-amber-300 bg-amber-50/40' : 'border-[#e5ded0]'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-black text-xs text-stone-900 bg-[#faf8f4] px-2.5 py-1 rounded-lg border border-[#e5ded0]">
                      {p.number}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-black ${riskMeta.badge}`}>
                        {riskMeta.label}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-black ${valMeta.style}`}>
                        {isIssuedAndApproved ? valMeta.label : 'در جریان صدور'}
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-black text-amber-800 mb-0.5">{operationLabel}</div>
                    <h4 className="text-sm font-black text-stone-900 leading-snug">{p.description}</h4>
                    <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] font-bold text-stone-600">
                      <span className="inline-flex items-center gap-1">
                        <MapPin size={12} className="text-amber-600" />
                        {p.location}
                      </span>
                      {p.linkedDrawingNumber && (
                        <span className="font-mono text-sky-800">IFC: {p.linkedDrawingNumber}</span>
                      )}
                    </div>
                  </div>

                  {prereqGate.hasPrerequisite && (
                    <div
                      className={`px-2.5 py-1.5 rounded-xl border text-[10px] font-black flex items-center gap-1.5 ${
                        prereqGate.isCleared
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-amber-50 border-amber-300 text-amber-950'
                      }`}
                    >
                      {prereqGate.isCleared ? (
                        <Link2 size={12} className="shrink-0 text-emerald-700" />
                      ) : (
                        <Lock size={12} className="shrink-0 text-amber-700" />
                      )}
                      <span>
                        {prereqGate.isCleared
                          ? prereqGate.reason
                          : `در انتظار تایید پیش‌نیاز (${prereqGate.prereqPermit?.number || p.prerequisitePermitNumber}) — قفل ارسال به مشاور/صدور`}
                      </span>
                    </div>
                  )}

                  {/* 6 Disciplines Status Bar */}
                  <div className="p-3 rounded-xl bg-[#faf8f4] border border-[#e5ded0] space-y-2">
                    <div className="flex items-center justify-between text-[10px] font-black text-stone-700">
                      <span>تایید ۶ دیسیپلین الزامی:</span>
                      <span>
                        پیمانکار: {contractorApprovedCount.toLocaleString('fa-IR')}/۶ · مشاور:{' '}
                        {consultantApprovedCount.toLocaleString('fa-IR')}/۶
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {PERMIT_DISCIPLINES.map((d) => {
                        const consDetail = p[`consultant${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
                        const contDetail = p[`contractor${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
                        const consOk = !!consDetail?.isApproved;
                        const contOk = !!contDetail?.isApproved;
                        const isRejected =
                          consDetail?.approvalStatus === 'REJECTED' ||
                          (!consOk && contDetail?.approvalStatus === 'REJECTED');
                        return (
                          <span
                            key={d.key}
                            className={`px-2 py-1 rounded-md border text-[10px] font-black text-center truncate ${
                              isRejected
                                ? 'bg-rose-50 text-rose-800 border-rose-300'
                                : consOk
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                  : contOk
                                    ? 'bg-amber-50 text-amber-900 border-amber-300'
                                    : 'bg-white text-stone-500 border-[#e5ded0]'
                            }`}
                          >
                            {d.short} {isRejected ? '✗' : consOk ? '✓✓' : contOk ? '✓' : '⏳'}
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  {/* Direct Discipline Quick-Approve / Reject Buttons if current user is the assigned specialist */}
                  {myPendingDisciplines.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 space-y-1.5">
                      {myPendingDisciplines.map((d) => {
                        const curDet = p[`${orgPrefix}${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
                        const isRej = curDet?.approvalStatus === 'REJECTED';
                        return (
                          <div key={d.key} className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[10px] font-black text-amber-950">
                              نوبت بررسی شما: دیسیپلین «{d.short}»
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  handleDisciplineDecision(p, orgPrefix, d.key, 'APPROVED_TECH', undefined, true)
                                }
                                className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black"
                              >
                                تایید فنی ✓
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleDisciplineDecision(p, orgPrefix, d.key, 'APPROVED_NO_CLASH', undefined, true)
                                }
                                className="px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-black"
                              >
                                عدم تداخل ✓
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleDisciplineDecision(p, orgPrefix, d.key, 'REJECTED', undefined, true)
                                }
                                className={`px-2 py-1 rounded-lg text-[10px] font-black border ${
                                  isRej
                                    ? 'bg-rose-600 text-white border-rose-700'
                                    : 'bg-rose-50 hover:bg-rose-100 text-rose-800 border-rose-300'
                                }`}
                              >
                                رد ✗
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="pt-2 border-t border-[#ece5d8] flex flex-wrap items-center justify-between gap-2">
                    <WorkflowPipelineStepper item={p as any} mode="mini" />
                    <WorkflowCustodyBadge
                      item={p as any}
                      currentUser={currentUser}
                      userOrgType={userOrgType}
                      showOnlyWhenLockedOrAssigned
                      compact
                    />
                  </div>
                </div>

                {/* Card Actions */}
                <div className="pt-3 border-t border-[#ece5d8] flex flex-col gap-2">
                  {!isIssuedAndApproved &&
                    (st === WorkflowStatus.SENT_TO_CONSULTANT || st === WorkflowStatus.IN_CONSULTANT_REVIEW) &&
                    !allConsultantDiscApproved &&
                    (userOrgType === OrganizationType.CONSULTANT || currentUser?.role === 'SYSTEM_ADMIN') &&
                    isCurrentUserSiteOrPM && (
                      <button
                        type="button"
                        onClick={() => openEditForm(p)}
                        className="w-full px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-xs"
                      >
                        <Send size={14} />
                        <span>
                          {st === WorkflowStatus.IN_CONSULTANT_REVIEW && p.disciplineRoutingStage === 'CONSULTANT_DISCIPLINES'
                            ? 'مدیریت / پیگیری ناظران ۶ دیسیپلین'
                            : 'بررسی و ارجاع به ناظران ۶ دیسیپلین'}
                        </span>
                      </button>
                    )}

                  {canConsultantIssueNow && (
                    <button
                      type="button"
                      onClick={() => handleConsultantFinalIssuePermit(p)}
                      className="w-full px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-xs"
                    >
                      <Stamp size={14} />
                      <span>صدور نهایی مجوز</span>
                    </button>
                  )}

                  {!isSenderLocked && openWorkflowModal && (
                    <div className="flex justify-end">
                      <WorkflowActionToolbar
                        item={p as any}
                        currentUser={currentUser}
                        userOrgType={userOrgType}
                        onAction={(targetItem, act) => {
                          if (act === 'SEND_TO_CONSULTANT') {
                            handleSendPermitToConsultant(p);
                          } else if (
                            act === 'APPROVE' &&
                            (st === WorkflowStatus.SENT_TO_CONSULTANT ||
                              st === WorkflowStatus.IN_CONSULTANT_REVIEW) &&
                            allConsultantDiscApproved
                          ) {
                            handleConsultantFinalIssuePermit(p);
                          } else {
                            openWorkflowModal(targetItem, act);
                          }
                        }}
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      {isIssuedAndApproved && effectiveValidity !== 'CLOSED' && effectiveValidity !== 'SUSPENDED' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setExtendTarget(p);
                              setExtendNewEndTime(p.endTime || '20:00');
                              setExtendNewEndDate(p.endDate || p.date);
                              setExtendReason('');
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-[10px] font-black flex items-center gap-1"
                          >
                            <CalendarClock size={12} /> تمدید
                          </button>
                          {canIssueOrLiftHold && (
                            <button
                              type="button"
                              onClick={() => {
                                setSuspendTarget(p);
                                setSuspendReason('');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-black flex items-center gap-1"
                            >
                              <PauseCircle size={12} /> توقف
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setCloseOutTarget(p)}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-black flex items-center gap-1"
                          >
                            <CheckCircle2 size={12} /> اختتام
                          </button>
                        </>
                      )}
                      {isIssuedAndApproved && effectiveValidity === 'SUSPENDED' && canIssueOrLiftHold && (
                        <button
                          type="button"
                          onClick={() => handleResumePermit(p)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-black flex items-center gap-1"
                        >
                          <PlayCircle size={12} /> رفع توقف
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openViewDossier(p)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#faf8f4] hover:bg-stone-200 border border-[#e5ded0] text-stone-800 text-[10px] font-black flex items-center gap-1"
                        title="مشاهده برگه رسمی مجوز کار"
                      >
                        <Eye size={13} /> برگه مجوز
                      </button>
                      {canEditPermit && (
                        <button
                          type="button"
                          onClick={() => openEditForm(p)}
                          className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900"
                          title="ویرایش / بررسی دیسیپلین‌ها"
                        >
                          <Edit3 size={14} />
                        </button>
                      )}
                      {canDeletePermit && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
                          className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700"
                          title="حذف مجوز کار"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setPrintModalState({
                            kind: 'SINGLE_PERMIT',
                            targetPermitId: p.id,
                          })
                        }
                        className="p-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-[#ffc745]"
                        title="چاپ رسمی مجوز"
                      >
                        <Printer size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* CLEAN ENGINEERING WORK PERMITS TABLE */
        <div className="bg-white rounded-3xl border border-[#e5ded0] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse text-xs">
              <thead className="bg-[#faf8f4] border-b border-[#e5ded0] text-stone-600 text-[11px] font-black">
                <tr>
                  <th className="p-3.5 text-center w-10">#</th>
                  <th className="p-3.5">شماره، نوع عملیات و پیش‌نیاز</th>
                  <th className="p-3.5">محل اجرا و نقشه مرجع (IFC)</th>
                  <th className="p-3.5">بازه اعتبار و چک‌لیست مشاور</th>
                  <th className="p-3.5 text-center">وضعیت تایید ۶ دیسیپلین الزامی</th>
                  <th className="p-3.5 text-center">گردش سند و کارتابل</th>
                  <th className="p-3.5 text-left">اقدامات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ece5d8]">
                {filteredList.map((entry, idx) => {
                  const {
                    permit: p,
                    catCfg,
                    operationLabel,
                    effectiveValidity,
                    isIssuedAndApproved,
                    prereqGate,
                    contractorApprovedCount,
                    consultantApprovedCount,
                    allContractorDiscApproved,
                    allConsultantDiscApproved,
                    myPendingDisciplines,
                    passedChecklistCount,
                    checklistTotal,
                  } = entry;
                  const valMeta = VALIDITY_META[effectiveValidity];
                  const riskMeta = RISK_LEVEL_META[p.riskLevel || catCfg.defaultRisk];
                  const st = WorkflowService.getStatus(p);
                  const isHighlighted = highlightedRecordId === p.id;
                  const isUnread = Boolean(unreadRecordIds?.has(String(p.id)));
                  const orgPrefix: 'contractor' | 'consultant' =
                    userOrgType === OrganizationType.CONSULTANT ? 'consultant' : 'contractor';

                  return (
                    <tr
                      key={p.id}
                      id={`record-${p.id}`}
                      onClick={() => onRecordClick?.(p.id)}
                      className={`transition-colors cursor-pointer ${
                        isHighlighted
                          ? 'bg-amber-100/70 ring-2 ring-amber-400'
                          : isUnread
                            ? 'bg-amber-50/70 hover:bg-amber-100/50'
                            : 'hover:bg-[#faf8f4]/70'
                      }`}
                    >
                      <td className="p-3.5 text-center font-bold text-stone-400 tabular-nums">
                        {(idx + 1).toLocaleString('fa-IR')}
                      </td>

                      {/* Number, Free-Text Engineering Operation & Prerequisite Gate */}
                      <td className="p-3.5 align-top space-y-1.5">
                        <div className="font-mono font-black text-stone-900 flex items-center gap-1.5">
                          {isUnread && (
                            <span
                              className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                              title="اعلان خوانده‌نشده"
                            />
                          )}
                          <span>{p.number}</span>
                          <span className={`px-1.5 py-0.5 rounded border text-[9px] font-black ${riskMeta.badge}`}>
                            {riskMeta.label}
                          </span>
                        </div>
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-black bg-[#faf8f4] border-[#e5ded0] text-stone-900">
                          {renderCategoryIcon(catCfg.id, 13)}
                          <span>{operationLabel}</span>
                        </div>
                        <div className="text-[11px] font-bold text-stone-600 max-w-xs leading-relaxed">
                          {p.description}
                        </div>
                        {prereqGate.hasPrerequisite && (
                          <div
                            title={prereqGate.reason}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[9px] font-black ${
                              prereqGate.isCleared
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-900 border-amber-300'
                            }`}
                          >
                            {prereqGate.isCleared ? <Link2 size={10} /> : <Lock size={10} />}
                            <span>
                              {prereqGate.isCleared
                                ? `پیش‌نیاز: ${prereqGate.prereqPermit?.number || p.prerequisitePermitNumber} ✓ تایید شده`
                                : `در انتظار تایید پیش‌نیاز: ${prereqGate.prereqPermit?.number || p.prerequisitePermitNumber} ⏳`}
                            </span>
                          </div>
                        )}
                      </td>

                      {/* Location & Reference IFC Drawing */}
                      <td className="p-3.5 align-top space-y-1.5">
                        <div className="font-black text-stone-900 flex items-center gap-1">
                          <MapPin size={13} className="text-amber-600 shrink-0" />
                          <span>{p.location}</span>
                        </div>
                        {(p.axisRange || p.elevationLevel) && (
                          <div className="text-[10px] font-bold text-stone-500">
                            {[p.axisRange, p.elevationLevel].filter(Boolean).join(' · ')}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                          {p.linkedDrawingNumber && (
                            <span className="font-mono text-sky-800 bg-sky-50 px-2 py-0.5 rounded border border-sky-200">
                              نقشه IFC: {p.linkedDrawingNumber}
                            </span>
                          )}
                          {p.linkedMinuteNumber && (
                            <span className="font-mono text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                              صورت‌جلسه: {p.linkedMinuteNumber}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Validity Window & Consultant Checklist Status */}
                      <td className="p-3.5 align-top space-y-1.5">
                        <div className="font-bold text-stone-800 tabular-nums">
                          {p.date}
                          {p.endDate && p.endDate !== p.date ? ` تا ${p.endDate}` : ''}
                        </div>
                        <div className="text-[11px] font-mono font-black text-stone-600 tabular-nums">
                          {p.startTime || '08:00'} — {p.endTime || '17:00'}
                        </div>
                        <div className="flex flex-col items-start gap-1">
                          <span className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-black ${valMeta.style}`}>
                            {isIssuedAndApproved ? valMeta.label : 'در انتظار تکمیل تاییدات'}
                          </span>
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md border text-[9px] font-black ${
                              checklistTotal === 0
                                ? 'bg-amber-50 text-amber-900 border-amber-300'
                                : passedChecklistCount === checklistTotal
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-stone-100 text-stone-700 border-stone-300'
                            }`}
                          >
                            {checklistTotal === 0
                              ? 'منتظر تعریف چک‌لیست توسط مشاور'
                              : `چک‌لیست مشاور: ${passedChecklistCount.toLocaleString('fa-IR')}/${checklistTotal.toLocaleString('fa-IR')} تایید`}
                          </span>
                        </div>
                        {p.suspensionReason && (
                          <div className="text-[10px] font-black text-rose-700">توقف: {p.suspensionReason}</div>
                        )}
                      </td>

                      {/* 6 Mandatory Disciplines Status Matrix */}
                      <td className="p-3.5 align-top text-center" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex flex-col items-center gap-1.5">
                          <div className="flex items-center gap-2 text-[10px] font-black">
                            <span
                              className={`px-2 py-0.5 rounded-md border ${
                                allContractorDiscApproved
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                  : 'bg-amber-50 text-amber-900 border-amber-300'
                              }`}
                            >
                              پیمانکار: {contractorApprovedCount.toLocaleString('fa-IR')}/۶
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md border ${
                                allConsultantDiscApproved
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                  : 'bg-stone-100 text-stone-600 border-stone-300'
                              }`}
                            >
                              مشاور: {consultantApprovedCount.toLocaleString('fa-IR')}/۶
                            </span>
                          </div>

                          <div className="inline-grid grid-cols-3 gap-1">
                            {PERMIT_DISCIPLINES.map((d) => {
                              const consDetail = p[`consultant${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
                              const contDetail = p[`contractor${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
                              const consOk = !!consDetail?.isApproved;
                              const contOk = !!contDetail?.isApproved;
                              const isRej =
                                consDetail?.approvalStatus === 'REJECTED' ||
                                (!consOk && contDetail?.approvalStatus === 'REJECTED');
                              return (
                                <span
                                  key={d.key}
                                  title={`${d.label}\nپیمانکار (${contDetail?.userName || contDetail?.assignedUserName || 'تعیین نشده'}): ${contOk ? 'تایید ✅' : contDetail?.approvalStatus === 'REJECTED' ? 'رد شده ❌' : 'در انتظار ⏳'}\nمشاور (${consDetail?.userName || consDetail?.assignedUserName || 'تعیین نشده'}): ${consOk ? 'تایید ✅' : consDetail?.approvalStatus === 'REJECTED' ? 'رد شده ❌' : 'در انتظار ⏳'}`}
                                  className={`px-1.5 py-0.5 rounded border text-[9px] font-black whitespace-nowrap ${
                                    isRej
                                      ? 'bg-rose-50 text-rose-800 border-rose-300'
                                      : consOk
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                        : contOk
                                          ? 'bg-amber-50 text-amber-900 border-amber-300'
                                          : 'bg-white text-stone-600 border-stone-300'
                                  }`}
                                >
                                  {d.short} {isRej ? '✗' : ''}
                                </span>
                              );
                            })}
                          </div>

                          {/* Quick discipline approve / reject buttons right inside the row if assigned to currentUser */}
                          {myPendingDisciplines.map((d) => {
                            const curDet = p[`${orgPrefix}${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
                            const isRej = curDet?.approvalStatus === 'REJECTED';
                            return (
                              <div
                                key={d.key}
                                className="mt-1 px-2 py-1 rounded-lg bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-center gap-1"
                              >
                                <span className="text-[9px] font-black text-amber-950">{d.short}:</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDisciplineDecision(p, orgPrefix, d.key, 'APPROVED_TECH', undefined, true)
                                  }
                                  className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[9px] font-black"
                                  title="تایید فنی دیسیپلین شما"
                                >
                                  تایید فنی ✓
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDisciplineDecision(p, orgPrefix, d.key, 'APPROVED_NO_CLASH', undefined, true)
                                  }
                                  className="px-1.5 py-0.5 rounded bg-sky-600 hover:bg-sky-700 text-white text-[9px] font-black"
                                  title="تایید عدم تداخل (No-Clash)"
                                >
                                  عدم تداخل ✓
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDisciplineDecision(p, orgPrefix, d.key, 'REJECTED', undefined, true)
                                  }
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-black border ${
                                    isRej
                                      ? 'bg-rose-600 text-white border-rose-700'
                                      : 'bg-rose-50 hover:bg-rose-100 text-rose-800 border-rose-300'
                                  }`}
                                  title="رد / اعلام نقص فنی در دیسیپلین شما"
                                >
                                  رد ✗
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </td>

                      {/* Workflow & Gatekeeper Status */}
                      <td className="p-3.5 align-middle text-center">
                        <div className="flex flex-col items-center gap-1.5">
                          <WorkflowPipelineStepper item={p as any} mode="mini" />
                          <WorkflowCustodyBadge
                            item={p as any}
                            currentUser={currentUser}
                            userOrgType={userOrgType}
                            showOnlyWhenLockedOrAssigned
                            compact
                          />
                          {!isIssuedAndApproved && (
                            <span className="text-[9px] font-black text-stone-500">
                              {st === WorkflowStatus.SENT_TO_CONSULTANT || st === WorkflowStatus.IN_CONSULTANT_REVIEW
                                ? allConsultantDiscApproved
                                  ? prereqGate.isCleared
                                    ? '✅ ۶/۶ دیسیپلین مشاور تایید — آماده صدور توسط سرپرست نظارت'
                                    : '🔒 ۶/۶ دیسیپلین تایید — قفل صدور تا تکمیل مجوز پیش‌نیاز'
                                  : st === WorkflowStatus.SENT_TO_CONSULTANT &&
                                      p.disciplineRoutingStage !== 'CONSULTANT_DISCIPLINES'
                                    ? '📥 در کارتابل سرپرست نظارت / مدیر پروژه مشاور جهت ارجاع به ۶ دیسیپلین'
                                    : `⏳ در انتظار تکمیل ۶ دیسیپلین مشاور (${consultantApprovedCount}/۶)`
                                : st === WorkflowStatus.REJECTED
                                  ? '↩ عودت شده از مشاور — در کارتابل سرپرست کارگاه / مدیر پروژه پیمانکار جهت اصلاح، حذف یا ارسال مجدد'
                                  : allContractorDiscApproved
                                    ? prereqGate.isCleared
                                      ? '✅ ۶/۶ دیسیپلین پیمانکار تایید — آماده ارسال به مشاور'
                                      : '🔒 ۶/۶ دیسیپلین تایید — قفل ارسال به مشاور تا تایید پیش‌نیاز'
                                    : `⏳ در انتظار تکمیل ۶ دیسیپلین پیمانکار (${contractorApprovedCount}/۶)`}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Clean Actions Column */}
                      <td className="p-3.5 align-middle" onClick={(e) => e.stopPropagation()}>
                        {(() => {
                          const isSenderLocked =
                            !!currentUser && WorkflowService.isWorkPermitLockedForSender(p, currentUser);
                          const isContractorManagerOnReturnedOrDraft =
                            !isIssuedAndApproved &&
                            (userOrgType === OrganizationType.CONTRACTOR || currentUser?.role === 'SYSTEM_ADMIN') &&
                            isCurrentUserSiteOrPM &&
                            (st === WorkflowStatus.REJECTED || st === WorkflowStatus.DRAFT || st === WorkflowStatus.IN_REVIEW);
                          const canEditPermit =
                            !isSenderLocked &&
                            !p.isFinalFrozen &&
                            !isIssuedAndApproved &&
                            (!currentUser || isContractorManagerOnReturnedOrDraft || WorkflowService.canEdit(p, currentUser));
                          const canDeletePermit =
                            !isSenderLocked &&
                            !p.isFinalFrozen &&
                            !isIssuedAndApproved &&
                            (currentUser?.role === 'SYSTEM_ADMIN' ||
                              isContractorManagerOnReturnedOrDraft ||
                              (!currentUser && (st === WorkflowStatus.DRAFT || st === WorkflowStatus.REJECTED)) ||
                              (!!currentUser &&
                                (WorkflowService.canDelete(p, currentUser) ||
                                  ((st === WorkflowStatus.DRAFT || st === WorkflowStatus.REJECTED) &&
                                    p.createdById === currentUser.id))));

                          const canConsultantIssueNow =
                            !isIssuedAndApproved &&
                            (st === WorkflowStatus.SENT_TO_CONSULTANT || st === WorkflowStatus.IN_CONSULTANT_REVIEW) &&
                            allConsultantDiscApproved &&
                            (userOrgType === OrganizationType.CONSULTANT || currentUser?.role === 'SYSTEM_ADMIN') &&
                            isCurrentUserSiteOrPM;

                          const canConsultantManagerDispatchNow =
                            !isIssuedAndApproved &&
                            (st === WorkflowStatus.SENT_TO_CONSULTANT || st === WorkflowStatus.IN_CONSULTANT_REVIEW) &&
                            !allConsultantDiscApproved &&
                            (userOrgType === OrganizationType.CONSULTANT || currentUser?.role === 'SYSTEM_ADMIN') &&
                            isCurrentUserSiteOrPM;

                          return (
                            <div className="flex flex-col items-end gap-1.5">
                              {canConsultantManagerDispatchNow && (
                                <button
                                  type="button"
                                  onClick={() => openEditForm(p)}
                                  className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-black flex items-center gap-1 shadow-xs whitespace-nowrap"
                                >
                                  <Send size={12} />
                                  <span>
                                    {st === WorkflowStatus.IN_CONSULTANT_REVIEW &&
                                    p.disciplineRoutingStage === 'CONSULTANT_DISCIPLINES'
                                      ? 'مدیریت / پیگیری ناظران دیسیپلین'
                                      : 'بررسی و ارجاع به ناظران دیسیپلین'}
                                  </span>
                                </button>
                              )}

                              {canConsultantIssueNow && (
                                <button
                                  type="button"
                                  onClick={() => handleConsultantFinalIssuePermit(p)}
                                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black flex items-center gap-1 shadow-xs whitespace-nowrap"
                                >
                                  <Stamp size={13} />
                                  <span>صدور نهایی مجوز</span>
                                </button>
                              )}

                              {!isSenderLocked && openWorkflowModal && (
                                <WorkflowActionToolbar
                                  item={p as any}
                                  currentUser={currentUser}
                                  userOrgType={userOrgType}
                                  onAction={(targetItem, act) => {
                                    if (act === 'SEND_TO_CONSULTANT') {
                                      handleSendPermitToConsultant(p);
                                    } else if (
                                      act === 'APPROVE' &&
                                      (st === WorkflowStatus.SENT_TO_CONSULTANT ||
                                        st === WorkflowStatus.IN_CONSULTANT_REVIEW) &&
                                      allConsultantDiscApproved
                                    ) {
                                      handleConsultantFinalIssuePermit(p);
                                    } else {
                                      openWorkflowModal(targetItem, act);
                                    }
                                  }}
                                />
                              )}

                              <div className="flex flex-wrap justify-end gap-1">
                                {isIssuedAndApproved &&
                                  effectiveValidity !== 'CLOSED' &&
                                  effectiveValidity !== 'SUSPENDED' && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setExtendTarget(p);
                                          setExtendNewEndTime(p.endTime || '20:00');
                                          setExtendNewEndDate(p.endDate || p.date);
                                          setExtendReason('');
                                        }}
                                        className="p-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700"
                                        title="تمدید بازه اعتبار مجوز"
                                      >
                                        <CalendarClock size={14} />
                                      </button>
                                      {canIssueOrLiftHold && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setSuspendTarget(p);
                                            setSuspendReason('');
                                          }}
                                          className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700"
                                          title="صدور دستور توقف فنی (Hold)"
                                        >
                                          <PauseCircle size={14} />
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => setCloseOutTarget(p)}
                                        className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700"
                                        title="اختتام مجوز کار"
                                      >
                                        <CheckCircle2 size={14} />
                                      </button>
                                    </>
                                  )}
                                {isIssuedAndApproved && effectiveValidity === 'SUSPENDED' && canIssueOrLiftHold && (
                                  <button
                                    type="button"
                                    onClick={() => handleResumePermit(p)}
                                    className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700"
                                    title="رفع توقف فنی"
                                  >
                                    <PlayCircle size={14} />
                                  </button>
                                )}
                                {effectiveValidity === 'CLOSED' && !p.linkedMinuteNumber && (
                                  <button
                                    type="button"
                                    onClick={() => handleCreateMinuteFromPermit(p)}
                                    className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900"
                                    title="ایجاد پیش‌نویس صورت‌جلسه از این مجوز"
                                  >
                                    <ArrowRightCircle size={14} />
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => openViewDossier(p)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#faf8f4] hover:bg-stone-200 border border-[#e5ded0] text-stone-800 text-[10px] font-black flex items-center gap-1"
                                  title="مشاهده برگه رسمی مجوز کار"
                                >
                                  <Eye size={13} />
                                  <span>برگه مجوز</span>
                                </button>
                                {canEditPermit && (
                                  <button
                                    type="button"
                                    onClick={() => openEditForm(p)}
                                    className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800"
                                    title="ویرایش / مسیردهی و تایید دیسیپلین‌ها"
                                  >
                                    <Edit3 size={14} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPrintModalState({
                                      kind: 'SINGLE_PERMIT',
                                      targetPermitId: p.id,
                                    })
                                  }
                                  className="p-1.5 rounded-lg bg-stone-900 text-[#ffc745] hover:bg-stone-800"
                                  title="چاپ رسمی مجوز کار"
                                >
                                  <Printer size={14} />
                                </button>
                                {onOpenHistory && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenHistory(p)}
                                    className="p-1.5 rounded-lg bg-[#faf8f4] hover:bg-stone-100 border border-[#e5ded0] text-stone-600"
                                    title="تاریخچه گردش سند"
                                  >
                                    <ScrollText size={14} />
                                  </button>
                                )}
                                {canDeletePermit && (
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(p)}
                                    className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600"
                                    title="حذف مجوز"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* === CONSULTANT CHECKLIST BANK MODAL (بانک چک‌لیست‌های مصوب مهندس مشاور) === */}
      {isChecklistBankOpen && (
        <div
          className="fixed inset-0 z-[170] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          dir="rtl"
        >
          <div className="bg-white rounded-3xl border border-[#e5ded0] w-full max-w-4xl max-h-[88vh] flex flex-col shadow-2xl overflow-hidden my-auto">
            <div className="px-6 py-4 bg-[#faf8f4] border-b border-[#e5ded0] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-900 text-white flex items-center justify-center">
                  <ListChecks size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-stone-900">
                    بانک چک‌لیست‌های عملیات مهندسی (تعریف و مدیریت توسط مهندس مشاور)
                  </h3>
                  <p className="text-[11px] font-bold text-stone-500">
                    {isConsultantOrAdmin
                      ? 'شما به عنوان مهندس مشاور می‌توانید برای هر نوع عملیات مهندسی چک‌لیست استاندارد تعریف یا ویرایش نمایید.'
                      : 'نمای فقط‌خواندنی چک‌لیست‌های مصوب مهندس مشاور (تعریف و ویرایش مخصوص دستگاه نظارت است).'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsChecklistBankOpen(false)}
                className="p-2 rounded-xl hover:bg-stone-200 text-stone-500"
              >
                <X size={20} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 grid grid-cols-1 md:grid-cols-12 gap-5">
              {/* Left Column: Operations List & Add New Operation */}
              <div className="md:col-span-5 space-y-3 border-l border-[#e5ded0] pl-4">
                <div className="text-xs font-black text-stone-800">فهرست انواع عملیات دارای چک‌لیست مصوب:</div>

                {isConsultantOrAdmin && (
                  <div className="flex gap-1.5">
                    <input
                      value={newBankOperationTitle}
                      onChange={(e) => setNewBankOperationTitle(e.target.value)}
                      placeholder="نام عملیات جدید (مثلاً: شاتکریت و نیلینگ)..."
                      className="flex-1 px-3 py-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-bold outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const title = newBankOperationTitle.trim();
                        if (!title) return;
                        const newTpl: ConsultantChecklistTemplate = {
                          id: `tpl-custom-${Date.now()}`,
                          operationTitle: title,
                          items: [
                            'کنترل نقشه اجرایی مصوب (IFC) و حدود اجرا',
                            'تامین الزامات ایمنی محیط کار و ضوابط HSE',
                          ],
                          updatedBy: currentUser ? formatUserDisplayFormal(currentUser) : 'مهندس مشاور',
                          updatedAt: new Date().toLocaleDateString('fa-IR'),
                        };
                        persistConsultantChecklists([newTpl, ...consultantChecklists]);
                        setSelectedBankTplId(newTpl.id);
                        setNewBankOperationTitle('');
                        showNotice(`عملیات «${title}» به بانک چک‌لیست مهندس مشاور اضافه شد.`, 'success');
                      }}
                      className="px-3 py-2 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-black shrink-0"
                    >
                      + افزودن عملیات
                    </button>
                  </div>
                )}

                <div className="space-y-1.5 max-h-96 overflow-y-auto">
                  {consultantChecklists.map((tpl) => {
                    const isSelected = activeBankTemplate?.id === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setSelectedBankTplId(tpl.id)}
                        className={`w-full text-right p-3 rounded-xl border transition-colors flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-stone-900 text-[#ffc745] border-stone-900'
                            : 'bg-[#faf8f4] text-stone-800 border-[#e5ded0] hover:bg-stone-100'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-black">{tpl.operationTitle}</div>
                          <div className={`text-[10px] font-bold mt-0.5 ${isSelected ? 'text-stone-300' : 'text-stone-500'}`}>
                            {tpl.items.length.toLocaleString('fa-IR')} بند کنترلی
                          </div>
                        </div>
                        <CheckSquare size={14} className="shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Column: Checklist Items for Selected Operation */}
              <div className="md:col-span-7 space-y-4">
                {activeBankTemplate ? (
                  <>
                    <div className="flex items-center justify-between border-b border-[#e5ded0] pb-2.5">
                      <div>
                        <div className="text-sm font-black text-stone-900">
                          چک‌لیست نظارت برای: «{activeBankTemplate.operationTitle}»
                        </div>
                        <div className="text-[10px] font-bold text-stone-500 mt-0.5">
                          ثبت/بروزرسانی توسط: {activeBankTemplate.updatedBy || 'دستگاه نظارت'}{' '}
                          {activeBankTemplate.updatedAt ? `(${activeBankTemplate.updatedAt})` : ''}
                        </div>
                      </div>
                    </div>

                    {isConsultantOrAdmin && (
                      <div className="flex gap-2">
                        <input
                          value={newBankChecklistItem}
                          onChange={(e) => setNewBankChecklistItem(e.target.value)}
                          placeholder="متن بند جدید چک‌لیست نظارت را وارد کنید..."
                          className="flex-1 px-3 py-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-bold outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const itemTxt = newBankChecklistItem.trim();
                            if (!itemTxt) return;
                            const nextBank = consultantChecklists.map((t) =>
                              t.id === activeBankTemplate.id
                                ? {
                                    ...t,
                                    items: [...t.items, itemTxt],
                                    updatedBy: currentUser ? formatUserDisplayFormal(currentUser) : 'مهندس مشاور',
                                    updatedAt: new Date().toLocaleDateString('fa-IR'),
                                  }
                                : t,
                            );
                            persistConsultantChecklists(nextBank);
                            setNewBankChecklistItem('');
                          }}
                          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shrink-0"
                        >
                          + افزودن بند چک‌لیست
                        </button>
                      </div>
                    )}

                    <div className="space-y-2">
                      {activeBankTemplate.items.map((itemText, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-xl bg-[#faf8f4] border border-[#e5ded0] flex items-center justify-between gap-3 text-xs font-bold text-stone-800"
                        >
                          <span>
                            {(idx + 1).toLocaleString('fa-IR')}. {itemText}
                          </span>
                          {isConsultantOrAdmin && (
                            <button
                              type="button"
                              onClick={() => {
                                const nextBank = consultantChecklists.map((t) =>
                                  t.id === activeBankTemplate.id
                                    ? { ...t, items: t.items.filter((_, i) => i !== idx) }
                                    : t,
                                );
                                persistConsultantChecklists(nextBank);
                              }}
                              className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                              title="حذف بند چک‌لیست"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="text-xs font-bold text-stone-500">یک عملیات را از ستون سمت راست انتخاب کنید.</div>
                )}
              </div>
            </div>

            <div className="px-6 py-3.5 bg-[#faf8f4] border-t border-[#e5ded0] flex justify-end">
              <button
                type="button"
                onClick={() => setIsChecklistBankOpen(false)}
                className="px-5 py-2 rounded-xl bg-stone-900 text-[#ffc745] text-xs font-black"
              >
                بستن بانک چک‌لیست‌ها
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === CLEAN SINGLE-PAGE WORK PERMIT MODAL & OFFICIAL DOSSIER VIEW === */}
      {isFormOpen && (
        <div
          className="fixed inset-0 z-[160] bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 md:p-6 overflow-y-auto"
          dir="rtl"
        >
          <form
            onSubmit={handleSavePermit}
            className="bg-white rounded-3xl border border-[#e5ded0] w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden my-auto"
          >
            {/* Modal Header */}
            <div className="px-6 py-4 bg-[#faf8f4] border-b border-[#e5ded0] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-stone-900 text-[#ffc745] flex items-center justify-center">
                  {renderCategoryIcon(activeCategoryConfig.id, 20)}
                </div>
                <div>
                  <h3 className="text-base font-black text-stone-900">
                    {isReadOnlyDossier
                      ? `برگه رسمی مجوز کار مهندسی — شماره ${permitForm.number || ''}`
                      : editingPermitId
                        ? `ویرایش و تایید دیسیپلین‌های مجوز کار ${permitForm.number || ''}`
                        : 'ثبت درخواست مجوز کار مهندسی جدید (Work Permit)'}
                  </h3>
                  <p className="text-[11px] font-bold text-stone-500">
                    {permitForm.operationTypeCustom || activeCategoryConfig.label} · پروژه {currentProject?.title || ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {editingPermitId && (
                  <button
                    type="button"
                    onClick={() =>
                      setPrintModalState({
                        kind: 'SINGLE_PERMIT',
                        targetPermitId: editingPermitId,
                      })
                    }
                    className="px-3 py-1.5 rounded-xl bg-stone-900 text-[#ffc745] text-xs font-black flex items-center gap-1.5 hover:bg-stone-800"
                  >
                    <Printer size={14} />
                    <span>چاپ رسمی برگه مجوز</span>
                  </button>
                )}
                {isReadOnlyDossier &&
                  editingPermitId &&
                  !permitForm.isFinalFrozen &&
                  WorkflowService.getStatus(permitForm as any) !== WorkflowStatus.APPROVED_BY_CONSULTANT &&
                  (!currentUser ||
                    (!WorkflowService.isWorkPermitLockedForSender(permitForm as any, currentUser) &&
                      WorkflowService.canEdit(permitForm as any, currentUser))) && (
                    <button
                      type="button"
                      onClick={() => setForceReadOnlyMode(false)}
                      className="px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-xs font-black flex items-center gap-1.5"
                    >
                      <Edit3 size={14} />
                      <span>ورود به حالت ویرایش / ثبت تایید دیسیپلین</span>
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="p-2 rounded-xl hover:bg-stone-200 text-stone-500"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              {formError && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-black flex items-center gap-2">
                  <ShieldAlert size={17} className="shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {isReadOnlyDossier ? (
                /* =====================================================================
                   OFFICIAL PERMIT DOSSIER CARD VIEW (برگه رسمی مجوز کار کارگاهی)
                   ===================================================================== */
                <div className="space-y-5">
                  <div className="p-5 rounded-2xl bg-[#faf8f4] border-2 border-stone-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="text-[11px] font-black text-stone-500">
                        برگه رسمی مجوز شروع عملیات اجرایی (طبق نشریه ۴۳۱۱)
                      </div>
                      <div className="text-lg font-black text-stone-900">
                        {permitForm.operationTypeCustom || activeCategoryConfig.label}
                      </div>
                      <div className="text-xs font-bold text-stone-700">{permitForm.description}</div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <div className="font-mono text-sm font-black px-3 py-1 rounded-xl bg-stone-900 text-[#ffc745]">
                        شماره مجوز: {permitForm.number}
                      </div>
                      <div className="text-xs font-bold text-stone-700">
                        اعتبار: {permitForm.date}
                        {permitForm.endDate && permitForm.endDate !== permitForm.date ? ` تا ${permitForm.endDate}` : ''} (
                        {permitForm.startTime || '08:00'} الی {permitForm.endTime || '17:00'})
                      </div>
                    </div>
                  </div>

                  {/* Summary Info Grid */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-white p-4 rounded-2xl border border-[#e5ded0] text-xs">
                    <div className="p-2.5 rounded-xl bg-[#faf8f4]">
                      <div className="text-[10px] font-bold text-stone-500">محل دقیق اجرا (زون / محور / تراز)</div>
                      <div className="font-black text-stone-900 mt-0.5">
                        {permitForm.location || '—'}
                        {(permitForm.axisRange || permitForm.elevationLevel) &&
                          ` (${[permitForm.axisRange, permitForm.elevationLevel].filter(Boolean).join(' · ')})`}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#faf8f4]">
                      <div className="text-[10px] font-bold text-stone-500">نقشه اجرایی مرجع (IFC)</div>
                      <div className="font-mono font-black text-sky-900 mt-0.5">
                        {permitForm.linkedDrawingNumber || '—'}{' '}
                        {permitForm.drawingRevision ? `(${permitForm.drawingRevision})` : ''}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#faf8f4]">
                      <div className="text-[10px] font-bold text-stone-500">مجوز کار مرحله پیش‌نیاز (قبلی)</div>
                      <div className="font-black text-stone-900 mt-0.5">
                        {formPrerequisiteGate.hasPrerequisite
                          ? `${formPrerequisiteGate.prereqPermit?.number || permitForm.prerequisitePermitNumber} (${
                              formPrerequisiteGate.isCleared ? 'تایید ✓' : 'ناقص ✗'
                            })`
                          : 'اولین مرحله (فاقد پیش‌نیاز)'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#faf8f4]">
                      <div className="text-[10px] font-bold text-stone-500">مسئول / اکیپ اجرایی</div>
                      <div className="font-black text-stone-900 mt-0.5">
                        {permitForm.subcontractorName || permitForm.permitReceiverName || '—'}
                      </div>
                    </div>
                  </div>

                  {/* Consultant Checklist Summary */}
                  <div className="bg-[#faf8f4] border border-[#e5ded0] rounded-2xl p-4 space-y-2">
                    <div className="text-xs font-black text-stone-900">
                      وضعیت چک‌لیست مصوب مهندس مشاور برای این عملیات
                    </div>
                    {(permitForm.checklistResponses || []).length === 0 ? (
                      <div className="text-xs font-bold text-amber-800">
                        در انتظار تعریف چک‌لیست این عملیات توسط دستگاه نظارت (مهندس مشاور)
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {(permitForm.checklistResponses || []).map((chk, idx) => (
                          <div
                            key={chk.id || idx}
                            className="p-2.5 rounded-xl bg-white border border-[#e5ded0] flex items-center justify-between gap-2 text-xs font-bold"
                          >
                            <span className="text-stone-800">
                              {(idx + 1).toLocaleString('fa-IR')}. {chk.question}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-black shrink-0 ${
                                chk.status === 'YES'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {chk.status === 'YES' ? 'تایید ✓' : 'نقص ✗'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* 6-Discipline Signatures Table (Contractor & Consultant) */}
                  <div className="bg-white border border-[#e5ded0] rounded-2xl overflow-hidden">
                    <div className="px-4 py-3 bg-[#faf8f4] border-b border-[#e5ded0] flex items-center justify-between">
                      <span className="text-xs font-black text-stone-900">
                        جدول امضاها و تاییدات تخصصی ۶ دیسیپلین الزامی کارگاه
                      </span>
                      <span className="text-[11px] font-black text-stone-600">
                        پیمانکار: {formContractorApprovedCount.toLocaleString('fa-IR')}/۶ · مشاور:{' '}
                        {formConsultantApprovedCount.toLocaleString('fa-IR')}/۶
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-right text-xs border-collapse">
                        <thead className="bg-stone-50 border-b border-[#e5ded0] text-[10px] font-black text-stone-600">
                          <tr>
                            <th className="p-2.5">دیسیپلین تخصصی</th>
                            <th className="p-2.5">تاییدکننده دیسیپلین پیمانکار</th>
                            <th className="p-2.5">وضعیت و تاریخ تایید پیمانکار</th>
                            <th className="p-2.5">تاییدکننده دیسیپلین (مشاور)</th>
                            <th className="p-2.5">وضعیت و تاریخ تایید مشاور</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#ece5d8]">
                          {PERMIT_DISCIPLINES.map((d) => {
                            const cont = (permitForm[`contractor${d.key}` as keyof WorkPermit] as ApprovalDetail) || emptyApproval();
                            const cons = (permitForm[`consultant${d.key}` as keyof WorkPermit] as ApprovalDetail) || emptyApproval();
                            return (
                              <tr key={d.key}>
                                <td className="p-2.5 font-black text-stone-900">{d.label}</td>
                                <td className="p-2.5 font-bold text-stone-700">
                                  {cont.userName || cont.assignedUserName || '—'}
                                </td>
                                <td className="p-2.5">
                                  {cont.isApproved ? (
                                    <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black">
                                      {cont.approvalStatus === 'APPROVED_NO_CLASH' ? 'عدم تداخل ✓' : 'تایید فنی ✓'}{' '}
                                      {cont.date ? `(${cont.date})` : ''}
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-bold text-stone-400">در انتظار تایید</span>
                                  )}
                                </td>
                                <td className="p-2.5 font-bold text-stone-700">
                                  {cons.userName || cons.assignedUserName || '—'}
                                </td>
                                <td className="p-2.5">
                                  {cons.isApproved ? (
                                    <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-black">
                                      {cons.approvalStatus === 'APPROVED_NO_CLASH' ? 'عدم تداخل ✓' : 'تایید فنی ✓'}{' '}
                                      {cons.date ? `(${cons.date})` : ''}
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-bold text-stone-400">در انتظار تایید</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Supervisor Conditions & 2 Final Authority Stamps */}
                  {permitForm.supervisorConditions && (
                    <div className="p-4 rounded-2xl bg-sky-50 border border-sky-200 text-xs space-y-1">
                      <div className="font-black text-sky-950">شروط و دستورات اجرایی دستگاه نظارت (مهندس مشاور):</div>
                      <div className="font-bold text-sky-900 leading-relaxed">{permitForm.supervisorConditions}</div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-2xl bg-[#faf8f4] border border-[#e5ded0] flex items-center justify-between">
                      <div>
                        <div className="text-[10px] font-bold text-stone-500">تایید نهایی و ارسال پیمانکار (سرپرست کارگاه / مدیر پروژه)</div>
                        <div className="text-xs font-black text-stone-900 mt-1">
                          {permitForm.contractorSiteManagerApproval?.userName || 'در انتظار تایید سرپرست کارگاه پیمانکار'}
                        </div>
                        {permitForm.contractorSiteManagerApproval?.date && (
                          <div className="text-[10px] font-bold text-emerald-700 mt-0.5">
                            تاریخ امضا: {permitForm.contractorSiteManagerApproval.date}
                          </div>
                        )}
                      </div>
                      <span
                        className={`px-3 py-1 rounded-xl text-xs font-black border ${
                          permitForm.contractorSiteManagerApproval?.isApproved
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            : 'bg-stone-100 text-stone-500 border-stone-300'
                        }`}
                      >
                        {permitForm.contractorSiteManagerApproval?.isApproved ? 'تایید و ارسال شده ✓' : 'منتظر ۶/۶ دیسیپلین'}
                      </span>
                    </div>

                    <div className="p-4 rounded-2xl bg-[#faf8f4] border border-[#e5ded0] flex items-center justify-between">
                      <div>
                        <div className="text-[10px] font-bold text-stone-500">تصویب و صدور مجوز اجرا (سرپرست دستگاه نظارت / مشاور)</div>
                        <div className="text-xs font-black text-stone-900 mt-1">
                          {permitForm.consultantSiteManagerApproval?.userName || 'در انتظار صدور توسط سرپرست دستگاه نظارت'}
                        </div>
                        {permitForm.consultantSiteManagerApproval?.date && (
                          <div className="text-[10px] font-bold text-emerald-700 mt-0.5">
                            تاریخ صدور: {permitForm.consultantSiteManagerApproval.date}
                          </div>
                        )}
                      </div>
                      <span
                        className={`px-3 py-1 rounded-xl text-xs font-black border ${
                          permitForm.consultantSiteManagerApproval?.isApproved
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            : 'bg-stone-100 text-stone-500 border-stone-300'
                        }`}
                      >
                        {permitForm.consultantSiteManagerApproval?.isApproved ? 'مجوز صادر شده ✓' : 'در انتظار صدور'}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                /* =====================================================================
                   CLEAN SINGLE-PAGE 3-SECTION FORM (فرم یکپارچه، خلوت و استاندارد)
                   ===================================================================== */
                <div className="space-y-6">
                  {/* SECTION 1: BASIC INFO, FREE-TEXT OPERATION TYPE, PREREQUISITE PERMIT & LOCATION */}
                  <div className="bg-[#faf8f4] border border-[#e5ded0] rounded-2xl p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5ded0] pb-2.5">
                      <h4 className="text-xs font-black text-stone-900 flex items-center gap-2">
                        <span className="w-5 h-5 rounded-md bg-stone-900 text-[#ffc745] inline-flex items-center justify-center text-[11px]">
                          ۱
                        </span>
                        <span>مشخصات پایه، نوع عملیات مهندسی، مجوز مرحله پیش‌نیاز و محل اجرا</span>
                      </h4>
                      <span className="text-[10px] font-bold text-stone-500">
                        {canEditContractorFields
                          ? 'امکان تایپ آزاد هر نوع عملیات مهندسی یا انتخاب سریع از چک‌لیست‌های مصوب مشاور'
                          : 'مشخصات پایه پیمانکار (فقط‌خواندنی در مرحله نظارت)'}
                      </span>
                    </div>

                    {/* Free-text Engineering Operation Type + Quick Suggestion Tags */}
                    <div className="space-y-2">
                      <label className="text-[11px] font-black text-stone-700 block">
                        نوع عملیات مهندسی / رشته اجرایی * (هر نوع عملیاتی را آزادانه تایپ کنید یا از برچسب‌های زیر انتخاب نمایید):
                      </label>
                      <input
                        required
                        disabled={!canEditContractorFields}
                        value={permitForm.operationTypeCustom || ''}
                        onChange={(e) => handleOperationTypeInputChange(e.target.value)}
                        placeholder="مثلاً: بتن‌ریزی فونداسیون، قالب‌بندی دیوار، آرماتوربندی، اجرای نیلینگ و شاتکریت..."
                        className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#e5ded0] text-xs font-black text-stone-900 outline-none focus:border-stone-800 disabled:bg-stone-100"
                      />
                      {canEditContractorFields && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="text-[10px] font-bold text-stone-500 ml-1">عملیات‌های دارای چک‌لیست مصوب مشاور:</span>
                          {consultantChecklists.map((tpl) => {
                            const isSelected =
                              normPersian(permitForm.operationTypeCustom) === normPersian(tpl.operationTitle);
                            return (
                              <button
                                key={tpl.id}
                                type="button"
                                onClick={() => handleOperationTypeInputChange(tpl.operationTitle, tpl.category)}
                                className={`px-2.5 py-1 rounded-lg border text-[10px] font-black transition-colors ${
                                  isSelected
                                    ? 'bg-stone-900 text-[#ffc745] border-stone-900'
                                    : 'bg-white text-stone-700 border-[#e5ded0] hover:bg-stone-100'
                                }`}
                              >
                                {tpl.operationTitle}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Prerequisite Previous-Stage Permit Selector (منوط بودن مجوز شروع کار به تایید مرحله قبلی) */}
                    <div className="p-3.5 rounded-xl bg-white border border-[#e5ded0] space-y-2">
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                        <div>
                          <label className="text-[11px] font-black text-stone-900 flex items-center gap-1.5">
                            <Link2 size={14} className="text-amber-600" />
                            <span>مجوز کار مرحله پیش‌نیاز / عملیات قبلی (منوط بودن شروع این مرحله به تایید چک‌لیست مرحله قبل):</span>
                          </label>
                          <p className="text-[10px] font-bold text-stone-500 mt-0.5">
                            مثال: صدور مجوز «قالب‌بندی» منوط به تایید چک‌لیست‌ها و صدور نهایی مجوز «آرماتوربندی» مرحله قبل است.
                          </p>
                        </div>

                        <select
                          disabled={!canEditContractorFields}
                          value={permitForm.prerequisitePermitId || ''}
                          onChange={(e) => {
                            const pid = e.target.value;
                            const picked = projectPermits.find((x) => x.id === pid);
                            setPermitForm((prev) => ({
                              ...prev,
                              prerequisitePermitId: pid || undefined,
                              prerequisitePermitNumber: picked?.number || undefined,
                            }));
                          }}
                          className="px-3 py-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-black text-stone-900 outline-none md:min-w-72"
                        >
                          <option value="">-- اولین مرحله عملیات / فاقد مجوز پیش‌نیاز --</option>
                          {projectPermits
                            .filter((x) => x.id !== editingPermitId)
                            .map((x) => {
                              const xEval = evaluatePrerequisitePermit({
                                prerequisitePermitId: x.id,
                                prerequisitePermitNumber: x.number,
                              });
                              return (
                                <option key={x.id} value={x.id}>
                                  [{x.number}] {x.operationTypeCustom || x.description} — {x.location} (
                                  {xEval.isCleared ? 'چک‌لیست و مجوز تایید شده ✓' : 'در جریان / ناقص ⏳'})
                                </option>
                              );
                            })}
                        </select>
                      </div>

                      {formPrerequisiteGate.hasPrerequisite && (
                        <div
                          className={`p-2.5 rounded-xl border text-xs font-black flex items-start gap-2 ${
                            formPrerequisiteGate.isCleared
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                              : 'bg-amber-50 border-amber-300 text-amber-950'
                          }`}
                        >
                          {formPrerequisiteGate.isCleared ? (
                            <CheckCircle2 size={15} className="text-emerald-700 shrink-0 mt-0.5" />
                          ) : (
                            <AlertTriangle size={15} className="text-amber-700 shrink-0 mt-0.5" />
                          )}
                          <div className="space-y-0.5">
                            <div>{formPrerequisiteGate.reason}</div>
                            {!formPrerequisiteGate.isCleared && (
                              <div className="text-[10px] font-bold text-amber-800">
                                ثبت و ارجاع به ۶ دیسیپلین پیمانکار جهت بررسی اولیه بلامانع است؛ اما دکمه «ارسال به مشاور» و «صدور نهایی مجوز» تا تایید کامل مرحله قبل قفل خواهد ماند.
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Clean Field Grid: Auto System Permit Number, Full-Width Start/End Dates, Location & Reference Drawing */}
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
                      <div>
                        <label className="text-[10px] font-black text-stone-500 flex items-center justify-between mb-1">
                          <span>شماره مجوز کار (سیستمی)</span>
                          <span className="text-[9px] text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded font-black">
                            تولید خودکار
                          </span>
                        </label>
                        <div className="w-full px-3 py-2 rounded-xl bg-stone-100 border border-[#e5ded0] text-xs font-black font-mono text-stone-900 flex items-center justify-between select-all">
                          <span>{permitForm.number || getNextPermitNumber()}</span>
                          <Lock size={13} className="text-stone-400 shrink-0" />
                        </div>
                      </div>

                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">تاریخ شروع اعتبار *</label>
                        <ShamsiDatePicker
                          value={permitForm.date || ''}
                          onChange={(val) =>
                            canEditContractorFields &&
                            setPermitForm((p) => ({
                              ...p,
                              date: val,
                              endDate: !p.endDate || p.endDate === p.date ? val : p.endDate,
                            }))
                          }
                          className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-black text-stone-900"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">تاریخ پایان اعتبار *</label>
                        <ShamsiDatePicker
                          value={permitForm.endDate || permitForm.date || ''}
                          onChange={(val) => canEditContractorFields && setPermitForm((p) => ({ ...p, endDate: val }))}
                          className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-black text-stone-900"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">ساعت شروع تا پایان</label>
                        <div className="flex gap-1.5">
                          <input
                            disabled={!canEditContractorFields}
                            value={permitForm.startTime || '08:00'}
                            onChange={(e) => setPermitForm((p) => ({ ...p, startTime: e.target.value }))}
                            className="w-1/2 px-2 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-mono font-black text-center text-stone-900 outline-none disabled:bg-stone-100"
                          />
                          <input
                            disabled={!canEditContractorFields}
                            value={permitForm.endTime || '17:00'}
                            onChange={(e) => setPermitForm((p) => ({ ...p, endTime: e.target.value }))}
                            className="w-1/2 px-2 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-mono font-black text-center text-stone-900 outline-none disabled:bg-stone-100"
                          />
                        </div>
                      </div>

                      <div className="md:col-span-2">
                        <label className="text-[10px] font-black text-stone-500 block mb-1">
                          محل دقیق اجرا (زون، ساختمان، محور/آکس و کد تراز) *
                        </label>
                        <input
                          required
                          disabled={!canEditContractorFields}
                          value={permitForm.location || ''}
                          onChange={(e) => setPermitForm((p) => ({ ...p, location: e.target.value }))}
                          placeholder="مثلاً: زون B - فونداسیون محور A تا C - تراز ۴.۵۰-"
                          className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold text-stone-900 outline-none disabled:bg-stone-100"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">نقشه اجرایی مرجع (IFC)</label>
                        <input
                          list="ptw-clean-ifc-list"
                          disabled={!canEditContractorFields}
                          value={permitForm.linkedDrawingNumber || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            const matched = projectIfcDrawings.find((d) => {
                              const code = d.documentNumber || d.documentCode || d.docNo || d.title;
                              return String(code).trim() === String(val).trim();
                            });
                            setPermitForm((p) => ({
                              ...p,
                              linkedDrawingNumber: val,
                              drawingRevision: matched
                                ? `${matched.revision || 'Rev.00'}${matched.isIfcApproved ? ' - IFC' : ''}`
                                : p.drawingRevision,
                              location:
                                !p.location && (matched?.location || matched?.zone)
                                  ? matched.location || matched.zone
                                  : p.location,
                            }));
                          }}
                          placeholder="انتخاب یا تایپ شماره نقشه..."
                          className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-mono font-bold text-stone-800 outline-none disabled:bg-stone-100"
                        />
                        <datalist id="ptw-clean-ifc-list">
                          {projectIfcDrawings.map((d) => {
                            const code = d.documentNumber || d.documentCode || d.docNo || d.title;
                            return (
                              <option key={d.id || code} value={code}>
                                {code} — {d.title}
                              </option>
                            );
                          })}
                        </datalist>
                      </div>

                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">سطح ریسک عملیات</label>
                        <select
                          disabled={!canEditContractorFields}
                          value={permitForm.riskLevel || activeCategoryConfig.defaultRisk}
                          onChange={(e) => setPermitForm((p) => ({ ...p, riskLevel: e.target.value as any }))}
                          className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-black text-stone-800 outline-none disabled:bg-stone-100"
                        >
                          <option value="LOW">کم (عملیات روتین)</option>
                          <option value="MEDIUM">متوسط (نظارت مستمر)</option>
                          <option value="HIGH">بالا (حساس سازه‌ای/فنی)</option>
                          <option value="CRITICAL">حیاتی (Hold Point کلیدی)</option>
                        </select>
                      </div>

                      <div className="md:col-span-3">
                        <label className="text-[10px] font-black text-stone-500 block mb-1">
                          شرح عملیات اجرایی و محدوده کار *
                        </label>
                        <input
                          required
                          disabled={!canEditContractorFields}
                          value={permitForm.description || ''}
                          onChange={(e) => setPermitForm((p) => ({ ...p, description: e.target.value }))}
                          placeholder="شرح مختصر و دقیق عملیات قابل اجرا..."
                          className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold text-stone-900 outline-none disabled:bg-stone-100"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">مسئول / اکیپ اجرایی</label>
                        <input
                          disabled={!canEditContractorFields}
                          value={permitForm.subcontractorName || ''}
                          onChange={(e) => setPermitForm((p) => ({ ...p, subcontractorName: e.target.value }))}
                          placeholder="نام اکیپ یا سرپرست اجرا..."
                          className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold text-stone-800 outline-none disabled:bg-stone-100"
                        />
                      </div>
                    </div>
                  </div>

                  {/* SECTION 2: CONSULTANT-DEFINED OPERATION CHECKLIST (چک‌لیست مصوب مهندس مشاور برای این عملیات) */}
                  <div className="bg-[#faf8f4] border border-[#e5ded0] rounded-2xl p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5ded0] pb-2.5">
                      <div>
                        <h4 className="text-xs font-black text-stone-900 flex items-center gap-2">
                          <span className="w-5 h-5 rounded-md bg-stone-900 text-[#ffc745] inline-flex items-center justify-center text-[11px]">
                            ۲
                          </span>
                          <span>
                            چک‌لیست کنترلی عملیات مهندسی (تعریف‌شده توسط مهندس مشاور برای «
                            {permitForm.operationTypeCustom || 'این عملیات'}»)
                          </span>
                        </h4>
                        <p className="text-[10px] font-bold text-stone-500 mt-1">
                          چک‌لیست هر عملیات توسط مهندس مشاور تعریف می‌شود؛ اگر عملیات درخواستی پیمانکار جدید باشد، پس از ارسال به مشاور توسط دستگاه نظارت تعریف و در بانک چک‌لیست‌ها ذخیره می‌گردد.
                        </p>
                      </div>

                      {(permitForm.checklistResponses || []).length > 0 &&
                        (canEditContractorFields || canEditConsultantFields) && (
                          <button
                            type="button"
                            onClick={() =>
                              setPermitForm((prev) => ({
                                ...prev,
                                checklistResponses: (prev.checklistResponses || []).map((x) => ({
                                  ...x,
                                  status: 'YES',
                                })),
                              }))
                            }
                            className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 border border-emerald-300 text-[10px] font-black"
                          >
                            تیک تایید همه بندهای چک‌لیست
                          </button>
                        )}
                    </div>

                    {/* Inline Consultant Checklist Builder (Active for Consultant / System Admin) */}
                    {(canEditConsultantFields || isConsultantOrAdmin) && (
                      <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 space-y-2">
                        <div className="text-[11px] font-black text-sky-950">
                          تعریف / افزودن بند چک‌لیست توسط مهندس مشاور برای عملیات «
                          {permitForm.operationTypeCustom || 'جاری'}»:
                        </div>
                        <div className="flex gap-2">
                          <input
                            value={newConsultantCheckItemText}
                            onChange={(e) => setNewConsultantCheckItemText(e.target.value)}
                            placeholder="عنوان بند کنترلی مورد نظر دستگاه نظارت را وارد کنید..."
                            className="flex-1 px-3 py-2 rounded-xl bg-white border border-sky-300 text-xs font-bold text-stone-900 outline-none"
                          />
                          <button
                            type="button"
                            onClick={handleConsultantAddChecklistItemToPermit}
                            className="px-4 py-2 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-black shrink-0"
                          >
                            + ثبت بند در مجوز و ذخیره در بانک مشاور
                          </button>
                        </div>
                      </div>
                    )}

                    {(permitForm.checklistResponses || []).length === 0 ? (
                      <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-xs font-black text-amber-950 flex items-center gap-2.5">
                        <AlertTriangle size={18} className="text-amber-700 shrink-0" />
                        <span>
                          برای عملیات «{permitForm.operationTypeCustom || 'جدید'}» از قبل چک‌لیست پیش‌فرضی ثبت نشده است؛ پس از ارسال مجوز به سازمان مهندس مشاور، چک‌لیست اختصاصی آن توسط دستگاه نظارت تعریف و کنترل خواهد شد.
                        </span>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {(permitForm.checklistResponses || []).map((item, idx) => {
                          const checked = item.status === 'YES';
                          return (
                            <div
                              key={item.id || idx}
                              className={`p-3 rounded-xl border flex items-center justify-between gap-3 transition-colors ${
                                checked
                                  ? 'bg-white border-emerald-300 text-stone-900'
                                  : 'bg-stone-100 border-stone-300 text-stone-500'
                              }`}
                            >
                              <label className="flex items-center gap-2.5 text-xs font-bold cursor-pointer flex-1">
                                <input
                                  type="checkbox"
                                  disabled={!canEditContractorFields && !canEditConsultantFields}
                                  checked={checked}
                                  onChange={(e) => {
                                    const nextStatus = e.target.checked ? 'YES' : 'NO';
                                    setPermitForm((prev) => ({
                                      ...prev,
                                      checklistResponses: (prev.checklistResponses || []).map((x, i) =>
                                        i === idx ? { ...x, status: nextStatus } : x,
                                      ),
                                    }));
                                  }}
                                  className="w-4 h-4 accent-emerald-600 shrink-0"
                                />
                                <span>
                                  {(idx + 1).toLocaleString('fa-IR')}. {item.question}
                                </span>
                              </label>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-black ${
                                    checked ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-600'
                                  }`}
                                >
                                  {checked ? 'تایید ✓' : 'تایید نشده'}
                                </span>
                                {(canEditConsultantFields || isConsultantOrAdmin) && (
                                  <button
                                    type="button"
                                    onClick={() => handleConsultantRemoveChecklistItemFromPermit(idx)}
                                    className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                                    title="حذف این بند توسط مهندس مشاور"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* SECTION 3: MANDATORY 6-DISCIPLINE SELECTIVE USER ROUTING, SPECIALTY DETECTION & MANAGER OVERRIDE */}
                  <div className="bg-[#faf8f4] border border-[#e5ded0] rounded-2xl p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5ded0] pb-3">
                      <div>
                        <h4 className="text-xs font-black text-stone-900 flex items-center gap-2">
                          <span className="w-5 h-5 rounded-md bg-stone-900 text-[#ffc745] inline-flex items-center justify-center text-[11px]">
                            ۳
                          </span>
                          <span>
                            مسیردهی و تایید تخصصی ۶ دیسیپلین الزامی (حضور همه ۶ دیسیپلین در تمام مجوزها اجباری است)
                          </span>
                        </h4>
                        <p className="text-[10px] font-bold text-stone-500 mt-1">
                          تخصص هر کاربر به صورت خودکار از روی «واحد سازمانی و سمت شغلی» در پروفایل منابع انسانی تشخیص داده می‌شود. همچنین سرپرست کارگاه و مدیر پروژه می‌توانند با مسئولیت مستقیم خود تمامی دیسیپلین‌ها را تایید نمایند.
                        </p>
                      </div>

                      <div className="flex bg-white border border-[#e5ded0] p-1 rounded-xl gap-1">
                        <button
                          type="button"
                          onClick={() => setDisciplineOrgTab('contractor')}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-colors flex items-center gap-1.5 ${
                            disciplineOrgTab === 'contractor'
                              ? 'bg-stone-900 text-[#ffc745]'
                              : 'text-stone-600 hover:bg-[#faf8f4]'
                          }`}
                        >
                          <span>۱. دیسیپلین‌های پیمانکار</span>
                          <span className="px-1.5 py-0.5 rounded bg-white/20 text-[10px]">
                            {formContractorApprovedCount.toLocaleString('fa-IR')}/۶
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDisciplineOrgTab('consultant')}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-colors flex items-center gap-1.5 ${
                            disciplineOrgTab === 'consultant'
                              ? 'bg-stone-900 text-[#ffc745]'
                              : 'text-stone-600 hover:bg-[#faf8f4]'
                          }`}
                        >
                          <span>۲. دیسیپلین‌های مهندس مشاور</span>
                          <span className="px-1.5 py-0.5 rounded bg-white/20 text-[10px]">
                            {formConsultantApprovedCount.toLocaleString('fa-IR')}/۶
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Transparent User Discipline Detection Badge + Manager 1-Click Override Banner */}
                    <div className="p-3 rounded-xl bg-white border border-[#e5ded0] flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-bold text-stone-600">هویت و تخصص شناسایی‌شده شما در سیستم:</span>
                        <span className="px-2.5 py-1 rounded-lg bg-stone-900 text-[#ffc745] font-black text-[11px]">
                          {currentUser ? formatUserDisplayFormal(currentUser) : 'کاربر آزمایشی'}
                        </span>
                        <span className="px-2.5 py-1 rounded-lg bg-sky-50 text-sky-900 border border-sky-200 font-black text-[11px]">
                          {isCurrentUserSiteOrPM
                            ? 'جایگاه مدیریتی (سرپرست کارگاه / مدیر پروژه): مجاز به تایید هر ۶ دیسیپلین با مسئولیت خود'
                            : currentUserDetectedDisciplineLabels
                              ? `دیسیپلین مجاز شما: ${currentUserDetectedDisciplineLabels}`
                              : 'کارشناس عمومی (مجاز به تایید در صورت ارجاع مستقیم)'}
                        </span>
                      </div>

                      {/* Site Manager / Project Manager One-Click Approve All 6 Disciplines */}
                      {isCurrentUserSiteOrPM &&
                        ((disciplineOrgTab === 'contractor' &&
                          (!userOrgType ||
                            userOrgType === OrganizationType.CONTRACTOR ||
                            currentUser?.role === 'SYSTEM_ADMIN') &&
                          formContractorApprovedCount < 6) ||
                          (disciplineOrgTab === 'consultant' &&
                            (userOrgType === OrganizationType.CONSULTANT || currentUser?.role === 'SYSTEM_ADMIN') &&
                            formConsultantApprovedCount < 6)) && (
                          <button
                            type="button"
                            onClick={() => handleManagerApproveAllSixDisciplines(disciplineOrgTab)}
                            className="px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-[#ffc745] text-xs font-black flex items-center gap-1.5 shrink-0 shadow-xs"
                          >
                            <ShieldCheck size={15} />
                            <span>تایید دیسیپلین‌های باقی‌مانده (با مسئولیت مدیریت)</span>
                          </button>
                        )}
                    </div>

                    {/* 6 Mandatory Discipline Cards with Specialist Selector & Specialty-Locked Approval Buttons */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {PERMIT_DISCIPLINES.map((d) => {
                        const fieldKey = `${disciplineOrgTab}${d.key}` as keyof WorkPermit;
                        const detail = (permitForm[fieldKey] as ApprovalDetail) || emptyApproval();
                        const targetOrgType =
                          disciplineOrgTab === 'contractor'
                            ? OrganizationType.CONTRACTOR
                            : OrganizationType.CONSULTANT;
                        const eligibleUsers = getEligibleOrgUsersForDiscipline(targetOrgType, d.key);
                        const canSelectAssignee =
                          (disciplineOrgTab === 'contractor' && canEditContractorFields) ||
                          (disciplineOrgTab === 'consultant' && canEditConsultantFields);
                        const approveAuth = canUserApproveDisciplineRow(permitForm, disciplineOrgTab, d.key);

                        return (
                          <div
                            key={d.key}
                            className={`p-3.5 rounded-2xl border space-y-2.5 transition-all ${
                              detail.isApproved
                                ? 'bg-emerald-50/80 border-emerald-300'
                                : detail.approvalStatus === 'REJECTED'
                                  ? 'bg-rose-50/80 border-rose-300'
                                  : approveAuth.allowed
                                    ? 'bg-white border-amber-400 ring-1 ring-amber-300'
                                    : 'bg-white border-[#e5ded0]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="text-xs font-black text-stone-900">{d.label}</div>
                                <div className="text-[10px] font-bold text-stone-500 mt-0.5">{d.engRole}</div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[10px] font-black shrink-0 ${
                                  detail.isApproved
                                    ? 'bg-emerald-600 text-white border-emerald-700'
                                    : detail.approvalStatus === 'REJECTED'
                                      ? 'bg-rose-600 text-white border-rose-700'
                                      : 'bg-stone-100 text-stone-600 border-stone-300'
                                }`}
                              >
                                {detail.isApproved
                                  ? detail.approvalStatus === 'APPROVED_NO_CLASH'
                                    ? 'تایید عدم تداخل ✓'
                                    : 'تایید فنی دیسیپلین ✓'
                                  : detail.approvalStatus === 'REJECTED'
                                    ? 'رد / نقص فنی ✗'
                                    : 'در انتظار تایید ⏳'}
                              </span>
                            </div>

                            {/* Specialist User Dropdown for this Discipline */}
                            <div>
                              <label className="text-[10px] font-black text-stone-500 block mb-1">
                                کارشناس تاییدکننده این دیسیپلین (فیلترشده بر اساس تخصص رشته در پروفایل کاربر):
                              </label>
                              <select
                                disabled={!canSelectAssignee || detail.isApproved || detail.approvalStatus === 'REJECTED'}
                                value={detail.assignedUserId || ''}
                                onChange={(e) => {
                                  const uid = e.target.value;
                                  const picked = allSystemUsers.find((u) => u.id === uid);
                                  setPermitForm((prev) => ({
                                    ...prev,
                                    [fieldKey]: {
                                      ...detail,
                                      assignedUserId: uid || undefined,
                                      assignedUserName: picked ? formatUserDisplayFormal(picked) : undefined,
                                      assignedUserDepartment: picked?.department || picked?.jobTitle,
                                    },
                                  }));
                                }}
                                className="w-full px-2.5 py-1.5 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-[11px] font-bold text-stone-900 outline-none disabled:opacity-70"
                              >
                                <option value="">-- انتخاب کارشناس هم‌رشته از لیست سازمان --</option>
                                {eligibleUsers.map((u) => {
                                  const uDiscs = detectUserExplicitDisciplines(u)
                                    .map((k) => PERMIT_DISCIPLINES.find((x) => x.key === k)?.short || k)
                                    .join('، ');
                                  return (
                                    <option key={u.id} value={u.id}>
                                      {formatUserDisplayFormal(u)} {uDiscs ? `[تخصص: ${uDiscs}]` : ''}
                                    </option>
                                  );
                                })}
                              </select>
                            </div>

                            {/* Specialty-Locked or Manager-Override Approval Action Row */}
                            <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                              {approveAuth.allowed ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleDisciplineDecision(
                                          permitForm,
                                          disciplineOrgTab,
                                          d.key,
                                          'APPROVED_TECH',
                                          detail.comment,
                                          Boolean(editingPermitId),
                                        )
                                      }
                                      className="px-2.5 py-1 rounded-lg text-[10px] font-black border transition-colors bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-emerald-300"
                                    >
                                      تایید فنی ✓
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleDisciplineDecision(
                                          permitForm,
                                          disciplineOrgTab,
                                          d.key,
                                          'APPROVED_NO_CLASH',
                                          detail.comment,
                                          Boolean(editingPermitId),
                                        )
                                      }
                                      className="px-2.5 py-1 rounded-lg text-[10px] font-black border transition-colors bg-sky-50 hover:bg-sky-100 text-sky-900 border-sky-300"
                                    >
                                      عدم تداخل ✓
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleDisciplineDecision(
                                          permitForm,
                                          disciplineOrgTab,
                                          d.key,
                                          'REJECTED',
                                          detail.comment,
                                          Boolean(editingPermitId),
                                        )
                                      }
                                      className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-black"
                                    >
                                      رد
                                    </button>
                                  </div>
                              ) : (
                                <div className="text-[10px] font-bold text-stone-500 flex items-center gap-1">
                                  <Lock size={12} className="text-stone-400 shrink-0" />
                                  <span>{approveAuth.reason}</span>
                                </div>
                              )}

                              <div className="flex flex-wrap items-center gap-1.5">
                                {detail.isApproved && (detail.userName || detail.date) && (
                                  <span className="text-[9px] font-black text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded">
                                    امضا: {detail.userName} {detail.date ? `(${detail.date})` : ''}
                                  </span>
                                )}
                                {!detail.isApproved &&
                                  detail.approvalStatus === 'REJECTED' &&
                                  (detail.userName || detail.date) && (
                                    <span className="text-[9px] font-black text-rose-800 bg-rose-100 px-2 py-0.5 rounded">
                                      رد شده: {detail.userName} {detail.date ? `(${detail.date})` : ''}
                                    </span>
                                  )}
                                {(detail.isApproved || detail.approvalStatus === 'REJECTED') &&
                                  !isReadOnlyDossier &&
                                  isCurrentUserSiteOrPM &&
                                  ((disciplineOrgTab === 'contractor' && canEditContractorFields) ||
                                    (disciplineOrgTab === 'consultant' && canEditConsultantFields)) && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleManagerReopenDiscipline(
                                          permitForm,
                                          disciplineOrgTab,
                                          d.key,
                                          Boolean(editingPermitId),
                                        )
                                      }
                                      className="px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-[9.5px] font-black flex items-center gap-1"
                                      title="بازگشایی و ارجاع مجدد این دیسیپلین جهت بازنگری و فعال‌سازی مجدد دکمه‌های تایید/رد"
                                    >
                                      <Send size={11} />
                                      <span>ارجاع مجدد جهت بازنگری</span>
                                    </button>
                                  )}
                              </div>
                            </div>

                            <input
                              disabled={!approveAuth.allowed}
                              value={detail.comment || ''}
                              onChange={(e) =>
                                setPermitForm((prev) => ({
                                  ...prev,
                                  [fieldKey]: { ...detail, comment: e.target.value },
                                }))
                              }
                              placeholder={
                                approveAuth.allowed
                                  ? 'توضیح یا شرط فنی دیسیپلین...'
                                  : 'مخصوص کارشناس منتخب همین دیسیپلین یا سرپرست کارگاه'
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#faf8f4] border border-[#e5ded0] text-[10px] font-bold outline-none disabled:bg-stone-100"
                            />
                          </div>
                        );
                      })}
                    </div>

                    {/* Status Info Bar */}
                    <div className="p-3.5 rounded-2xl bg-white border border-[#e5ded0] flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                      <div className="space-y-1">
                        {disciplineOrgTab === 'contractor' ? (
                          formContractorApprovedCount === 6 ? (
                            <div className="text-xs font-black text-emerald-800 flex items-center gap-1.5">
                              <CheckCircle2 size={16} />
                              <span>
                                هر ۶ دیسیپلین پیمانکار (۶ از ۶) تایید شده‌اند! اکنون دکمه «ارسال به مشاور» در پایین فرم فعال است.
                              </span>
                            </div>
                          ) : (
                            <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                              <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                              <span>
                                قانون ۶ از ۶: تاکنون {formContractorApprovedCount.toLocaleString('fa-IR')} از ۶ دیسیپلین پیمانکار تایید شده‌اند. با دکمه «ثبت و ارجاع به دیسیپلین‌ها» سند مستقیماً به کارتابل کارشناسان منتخب ارسال می‌شود.
                              </span>
                            </div>
                          )
                        ) : formConsultantApprovedCount === 6 ? (
                          <div className="text-xs font-black text-emerald-800 flex items-center gap-1.5">
                            <CheckCircle2 size={16} />
                            <span>
                              هر ۶ دیسیپلین مهندس مشاور (۶ از ۶) تایید شده‌اند! اکنون دکمه «صدور نهایی مجوز» در پایین فرم فعال است.
                            </span>
                          </div>
                        ) : (
                          <div className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                            <AlertTriangle size={15} className="text-amber-600 shrink-0" />
                            <span>
                              تاکنون {formConsultantApprovedCount.toLocaleString('fa-IR')} از ۶ دیسیپلین مشاور تایید شده‌اند. ابتدا سرپرست نظارت / مدیر پروژه مشاور ناظران ۶ دیسیپلین را مشخص و دکمه «ارجاع به ناظران دیسیپلین مشاور» را کلیک می‌کند.
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Consultant Supervision Conditions Box */}
                    <div className="pt-2">
                      <label className="text-[11px] font-black text-stone-700 block mb-1">
                        شروط و دستورات اجرایی دستگاه نظارت جهت شروع کار (مخصوص مهندس مشاور):
                      </label>
                      <textarea
                        rows={2}
                        disabled={!canEditConsultantFields}
                        value={permitForm.supervisorConditions || ''}
                        onChange={(e) => setPermitForm((p) => ({ ...p, supervisorConditions: e.target.value }))}
                        placeholder={
                          canEditConsultantFields
                            ? 'درج شروط دستگاه نظارت (مثلاً: بتن‌ریزی منوط به حضور ناظر مقیم و کنترل اسلامپ مجاز بلامانع است)...'
                            : 'در مرحله بررسی مهندس مشاور توسط دستگاه نظارت تکمیل می‌گردد.'
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white border border-[#e5ded0] text-xs font-bold text-stone-900 outline-none disabled:bg-stone-100"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 bg-[#faf8f4] border-t border-[#e5ded0] space-y-2.5">
              {formError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-black flex items-center gap-2">
                  <ShieldAlert size={15} className="shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-[11px] font-bold text-stone-500">
                  {isReadOnlyDossier
                    ? 'نمای برگه رسمی مجوز کار مهندسی'
                    : isContractorAlreadyDispatched || isConsultantAlreadyDispatched
                      ? 'این مجوز کار قبلاً به دیسیپلین‌ها ارجاع شده است؛ پس از ثبت رای هر دیسیپلین دکمه‌های آن قفل می‌شود (فقط با ارجاع مجدد مدیریت قابل بازنگری است).'
                      : 'با انتخاب کارشناسان دیسیپلین در بخش ۳ و کلیک روی دکمه ارجاع، مجوز به کارتابل همان افراد ارسال می‌گردد.'}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsFormOpen(false)}
                    className="px-4 py-2.5 rounded-xl bg-white border border-[#e5ded0] text-stone-700 text-xs font-black hover:bg-stone-100"
                  >
                    {isReadOnlyDossier || isContractorAlreadyDispatched || isConsultantAlreadyDispatched
                      ? 'بستن'
                      : 'انصراف'}
                  </button>

                  {!isReadOnlyDossier &&
                    canEditContractorFields &&
                    formContractorApprovedCount < 6 &&
                    (!isContractorAlreadyDispatched || isCurrentUserSiteOrPM) && (
                      <button
                        type="button"
                        onClick={() => handleDispatchToSixDisciplines('contractor')}
                        className="px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-[#ffc745] text-xs font-black flex items-center gap-1.5 shadow-xs"
                      >
                        <Send size={15} />
                        <span>
                          {isContractorAlreadyDispatched
                            ? 'ارجاع مجدد به دیسیپلین‌های باقی‌مانده'
                            : 'ثبت و ارجاع به دیسیپلین‌ها'}
                        </span>
                      </button>
                    )}

                  {!isReadOnlyDossier &&
                    canEditConsultantFields &&
                    formConsultantApprovedCount < 6 &&
                    (!isConsultantAlreadyDispatched || isCurrentUserSiteOrPM) && (
                      <button
                        type="button"
                        onClick={() => handleDispatchToSixDisciplines('consultant')}
                        className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black flex items-center gap-1.5 shadow-xs"
                      >
                        <Send size={15} />
                        <span>
                          {isConsultantAlreadyDispatched
                            ? 'ارجاع مجدد به ناظران دیسیپلین'
                            : 'ارجاع به ناظران دیسیپلین مشاور'}
                        </span>
                      </button>
                    )}

                  {!isReadOnlyDossier &&
                    Boolean(editingPermitId) &&
                    canEditContractorFields &&
                    (formCurrentWorkflowStatus === WorkflowStatus.REJECTED ||
                      formCurrentWorkflowStatus === WorkflowStatus.DRAFT ||
                      isCurrentUserSiteOrPM) && (
                      <button
                        type="submit"
                        className="px-4 py-2.5 rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-950 text-xs font-black flex items-center gap-1.5 shadow-xs"
                      >
                        <Save size={15} />
                        <span>ذخیره تغییرات اصلاحی</span>
                      </button>
                    )}

                  {!isReadOnlyDossier &&
                    formContractorApprovedCount === 6 &&
                    isCurrentUserSiteOrPM &&
                    canEditContractorFields && (
                      <button
                        type="button"
                        disabled={!formPrerequisiteGate.isCleared}
                        title={
                          formPrerequisiteGate.isCleared
                            ? 'ارسال رسمی مجوز کار به سازمان مهندس مشاور'
                            : `قفل تا تایید مجوز پیش‌نیاز: ${formPrerequisiteGate.reason}`
                        }
                        onClick={() => handleSendPermitToConsultant(permitForm)}
                        className={`px-5 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-xs ${
                          formPrerequisiteGate.isCleared
                            ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                            : 'bg-amber-100 text-amber-900 border border-amber-300 cursor-not-allowed opacity-85'
                        }`}
                      >
                        {formPrerequisiteGate.isCleared ? <Send size={15} /> : <Lock size={15} />}
                        <span>
                          {formPrerequisiteGate.isCleared
                            ? 'ارسال به مشاور'
                            : 'قفل ارسال به مشاور (منتظر پیش‌نیاز)'}
                        </span>
                      </button>
                    )}

                  {!isReadOnlyDossier &&
                    formConsultantApprovedCount === 6 &&
                    isCurrentUserSiteOrPM &&
                    canEditConsultantFields && (
                      <button
                        type="button"
                        disabled={!formPrerequisiteGate.isCleared}
                        title={
                          formPrerequisiteGate.isCleared
                            ? 'تایید و صدور نهایی مجوز کار'
                            : `قفل تا تایید مجوز پیش‌نیاز: ${formPrerequisiteGate.reason}`
                        }
                        onClick={() => handleConsultantFinalIssuePermit(permitForm)}
                        className={`px-5 py-2.5 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-xs ${
                          formPrerequisiteGate.isCleared
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            : 'bg-amber-100 text-amber-900 border border-amber-300 cursor-not-allowed opacity-85'
                        }`}
                      >
                        {formPrerequisiteGate.isCleared ? <Stamp size={15} /> : <Lock size={15} />}
                        <span>
                          {formPrerequisiteGate.isCleared
                            ? 'صدور نهایی مجوز'
                            : 'قفل صدور نهایی (منتظر پیش‌نیاز)'}
                        </span>
                      </button>
                    )}
                </div>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* === SHIFT/TIME EXTENSION MODAL === */}
      {extendTarget && (
        <div className="fixed inset-0 z-[170] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" dir="rtl">
          <form
            onSubmit={handleConfirmExtend}
            className="bg-white rounded-3xl border border-[#e5ded0] w-full max-w-md p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#e5ded0] pb-3">
              <h3 className="text-sm font-black text-stone-900 flex items-center gap-2">
                <CalendarClock size={18} className="text-sky-600" />
                <span>تمدید بازه اجرایی مجوز {extendTarget.number}</span>
              </h3>
              <button
                type="button"
                onClick={() => setExtendTarget(null)}
                className="p-1 text-stone-400 hover:text-stone-700"
              >
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-black text-stone-500 block mb-1">تاریخ پایان جدید</label>
                <ShamsiDatePicker
                  value={extendNewEndDate}
                  onChange={setExtendNewEndDate}
                  className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-bold"
                />
              </div>
              <div>
                <label className="text-[11px] font-black text-stone-500 block mb-1">ساعت پایان جدید *</label>
                <input
                  required
                  value={extendNewEndTime}
                  onChange={(e) => setExtendNewEndTime(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-mono font-black text-center"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] font-black text-stone-500 block mb-1">علت تمدید فنی و تاییدیه ناظر *</label>
              <textarea
                required
                rows={3}
                value={extendReason}
                onChange={(e) => setExtendReason(e.target.value)}
                placeholder="مثلاً: ادامه عملیات بتن‌ریزی یا تکمیل نصب..."
                className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-bold outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setExtendTarget(null)}
                className="px-4 py-2 rounded-xl border border-[#e5ded0] text-xs font-black"
              >
                انصراف
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-stone-900 text-[#ffc745] text-xs font-black">
                ثبت تمدید مجوز
              </button>
            </div>
          </form>
        </div>
      )}

      {/* === TECHNICAL HOLD / SUSPEND MODAL === */}
      {suspendTarget && (
        <div className="fixed inset-0 z-[170] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" dir="rtl">
          <form
            onSubmit={handleConfirmSuspend}
            className="bg-white rounded-3xl border border-rose-200 w-full max-w-md p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-rose-100 pb-3">
              <h3 className="text-sm font-black text-rose-800 flex items-center gap-2">
                <PauseCircle size={18} />
                <span>دستور توقف عملیات (Hold) — {suspendTarget.number}</span>
              </h3>
              <button
                type="button"
                onClick={() => setSuspendTarget(null)}
                className="p-1 text-stone-400 hover:text-stone-700"
              >
                <X size={18} />
              </button>
            </div>
            <div>
              <label className="text-[11px] font-black text-stone-500 block mb-1">علت توقف فنی *</label>
              <textarea
                required
                rows={3}
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="شرح علت توقف عملیات..."
                className="w-full px-3 py-2 rounded-xl bg-rose-50/40 border border-rose-200 text-xs font-bold outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSuspendTarget(null)}
                className="px-4 py-2 rounded-xl border border-[#e5ded0] text-xs font-black"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-black"
              >
                ثبت توقف مجوز
              </button>
            </div>
          </form>
        </div>
      )}

      {/* === ENGINEERING HANDOVER / CLOSE-OUT MODAL === */}
      {closeOutTarget && (
        <div className="fixed inset-0 z-[170] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" dir="rtl">
          <form
            onSubmit={handleConfirmCloseOut}
            className="bg-white rounded-3xl border border-[#e5ded0] w-full max-w-md p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#e5ded0] pb-3">
              <h3 className="text-sm font-black text-stone-900 flex items-center gap-2">
                <CheckCircle2 size={18} className="text-emerald-600" />
                <span>اختتام مجوز کار مهندسی — {closeOutTarget.number}</span>
              </h3>
              <button
                type="button"
                onClick={() => setCloseOutTarget(null)}
                className="p-1 text-stone-400 hover:text-stone-700"
              >
                <X size={18} />
              </button>
            </div>
            <div className="space-y-2 text-xs font-bold text-stone-700">
              {[
                { key: 'executedPerIfc' as const, label: 'عملیات اجرایی مطابق نقشه مصوب (IFC) به پایان رسید' },
                { key: 'qcInspectionPassed' as const, label: 'کنترل‌های کیفی و شروط دستگاه نظارت رعایت شد' },
                { key: 'readyForMetre' as const, label: 'آماده ثبت در صورت‌جلسه کارگاهی و ریزمتره است' },
              ].map((chk) => (
                <label
                  key={chk.key}
                  className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#faf8f4] border border-[#e5ded0] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={closeOutDraft[chk.key]}
                    onChange={(e) => setCloseOutDraft((d) => ({ ...d, [chk.key]: e.target.checked }))}
                    className="accent-emerald-600"
                  />
                  <span>{chk.label}</span>
                </label>
              ))}
            </div>

            {closeOutDraft.readyForMetre && !closeOutTarget.linkedMinuteNumber && (
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs font-black text-amber-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={closeOutCreateMinute}
                  onChange={(e) => setCloseOutCreateMinute(e.target.checked)}
                  className="accent-stone-900"
                />
                <span>ایجاد خودکار پیش‌نویس «صورت‌جلسه کارگاهی» با مشخصات این مجوز</span>
              </label>
            )}

            <div>
              <label className="text-[11px] font-black text-stone-500 block mb-1">توضیحات اختتام</label>
              <input
                value={closeOutDraft.remarks}
                onChange={(e) => setCloseOutDraft((d) => ({ ...d, remarks: e.target.value }))}
                placeholder="مقدار نهایی اجرا شده یا توضیحات تحویل..."
                className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] border border-[#e5ded0] text-xs font-bold outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCloseOutTarget(null)}
                className="px-4 py-2 rounded-xl border border-[#e5ded0] text-xs font-black"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black"
              >
                ثبت اختتام مجوز
              </button>
            </div>
          </form>
        </div>
      )}

      {/* === DELETE CONFIRMATION MODAL === */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[175] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-3xl border border-rose-200 w-full max-w-md p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-rose-100 pb-3">
              <h3 className="text-sm font-black text-rose-800 flex items-center gap-2">
                <Trash2 size={18} />
                <span>تایید حذف مجوز کار — {deleteTarget.number}</span>
              </h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-stone-400 hover:text-stone-700"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs font-bold text-stone-700 leading-relaxed">
              آیا از حذف مجوز کار <span className="font-mono font-black text-stone-900">{deleteTarget.number}</span> مربوط به موقعیت{' '}
              <span className="font-black text-stone-900">«{deleteTarget.location}»</span> اطمینان دارید؟
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-[#e5ded0] text-xs font-black text-stone-700 hover:bg-stone-100"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1.5"
              >
                <Trash2 size={14} />
                <span>حذف قطعی</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === UNIFIED OFFICIAL WORK PERMITS PRINT MODAL === */}
      {printModalState && (
        <WorkPermitsOfficialPrintModal
          isOpen={Boolean(printModalState)}
          onClose={() => setPrintModalState(null)}
          initialState={printModalState}
          project={currentProject}
          workspaceInput={printWorkspaceInput}
          hasActiveFilters={hasActiveFilters}
          activeFiltersSummary={activeFiltersSummary}
        />
      )}
    </div>
  );
};
