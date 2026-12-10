import { 
  WorkPermit, 
  IncidentReport, 
  EnvironmentalReport, 
  WeeklyMonthlyHseReport, 
  HsePlan, 
  PermitType, 
  PermitChecklistItem,
  CustomPermitType,
  PermitChecklistTemplateItem,
  PERMIT_TYPE_LABELS,
  HSE_CERT_TYPE_LABELS,
  HseNcrAndSwoRecord,
  HseEquipmentAndMedicalCert
} from '../types/hse';
import { WorkflowStatus } from '../types';
import { GlobalCacheService } from './globalCacheService';
import { DocumentCascadeService } from './documentCascadeService';
import { DatabaseBackupService } from './databaseBackupService';
import { SystemAdminService } from './systemAdminService';
import {
  calculateShamsiDayDiff,
  getTodayShamsi,
  toEnglishDigits,
} from '../utils/dateUtils';

const STORAGE_KEYS = {
  WORK_PERMITS: 'hamyar_hse_work_permits',
  EXECUTION_PERMITS: 'hamyar_permits',
  INCIDENTS: 'hamyar_hse_incidents',
  ENVIRONMENTAL: 'hamyar_hse_environmental',
  PERIODIC_REPORTS: 'hamyar_hse_periodic_reports',
  HSE_PLANS: 'hamyar_hse_plans',
  PERMIT_TYPES: 'hamyar_hse_permit_types',
  PERMIT_CHECKLISTS: 'hamyar_hse_permit_checklists',
  HSE_NCRS: 'hamyar_hse_ncrs',
  HSE_CERTIFICATES: 'hamyar_hse_certificates'
};

export const DEFAULT_CUSTOM_PERMIT_TYPES: CustomPermitType[] = [
  {
    code: 'HOT_WORK',
    label: 'کار گرم و شعله‌باز (Hot Work)',
    description: 'عملیات جوشکاری، برشکاری، فرزکاری و حرارتی در مجاورت مواد قابل اشتعال',
    badgeColor: 'bg-amber-100 text-amber-800 border-amber-300',
    requiresGasTest: true,
    requiresFireWatch: true,
    requiresIsolation: true,
    isSystemDefault: true,
    defaultPpe: ['کلاه ایمنی استاندارد', 'کفش ایمنی پنجه فولادی', 'عینک ایمنی و شیلد محافظ', 'دستکش چرمی نسوز']
  },
  {
    code: 'HEIGHT_WORK',
    label: 'کار در ارتفاع (Working at Height)',
    description: 'فعالیت در تراز ارتفاعی بالای ۲ متر، داربست‌بندی، کلایمر و سکوهای معلق',
    badgeColor: 'bg-blue-100 text-blue-800 border-blue-300',
    requiresGasTest: false,
    requiresFireWatch: false,
    requiresIsolation: false,
    isSystemDefault: true,
    defaultPpe: ['کلاه ایمنی استاندارد', 'کمربند ایمنی و هارنس کامل (Full Body)', 'کفش ایمنی پنجه فولادی']
  },
  {
    code: 'CONFINED_SPACE',
    label: 'فضای بسته و محبوس (Confined Space)',
    description: 'ورود به چاه‌ها، مخازن، کانال‌های سرپوشیده و فضاهای فاقد تهویه طبیعی',
    badgeColor: 'bg-purple-100 text-purple-800 border-purple-300',
    requiresGasTest: true,
    requiresFireWatch: true,
    requiresIsolation: true,
    isSystemDefault: true,
    defaultPpe: ['کلاه ایمنی استاندارد', 'ماسک تنفسی با فیلتر گاز و ذرات', 'کمربند ایمنی و هارنس کامل (Full Body)']
  },
  {
    code: 'EXCAVATION',
    label: 'گودبرداری و کانال‌کنی (Excavation)',
    description: 'حفاری، گودبرداری، نیلینگ و خاکبرداری مکانیکی یا دستی',
    badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    requiresGasTest: false,
    requiresFireWatch: false,
    requiresIsolation: true,
    isSystemDefault: true,
    defaultPpe: ['کلاه ایمنی استاندارد', 'کفش ایمنی پنجه فولادی', 'جلیقه شبرنگ ایمنی', 'گوشی و ایرماف صداگیر']
  },
  {
    code: 'ELECTRICAL_LOTO',
    label: 'برق و قفل‌گذاری (Electrical & LOTO)',
    description: 'تعمیرات تابلوهای برق، کابل‌کشی فشار قوی و قفل‌گذاری انفرادی (LOTO)',
    badgeColor: 'bg-red-100 text-red-800 border-red-300',
    requiresGasTest: false,
    requiresFireWatch: false,
    requiresIsolation: true,
    isSystemDefault: true,
    defaultPpe: ['کلاه ایمنی عایق برق', 'کفش ایمنی عایق برق', 'دستکش عایق فشار ضعیف/قوی', 'شیلد محافظ صورت']
  },
  {
    code: 'LIFTING',
    label: 'باربرداری سنگین و جرثقیل (Lifting)',
    description: 'عملیات جابجایی بار با جرثقیل، تاورکرین و تاپ‌لاین‌های کارگاهی',
    badgeColor: 'bg-orange-100 text-orange-800 border-orange-300',
    requiresGasTest: false,
    requiresFireWatch: false,
    requiresIsolation: false,
    isSystemDefault: true,
    defaultPpe: ['کلاه ایمنی استاندارد', 'کفش ایمنی پنجه فولادی', 'جلیقه شبرنگ ایمنی', 'دستکش کار محکم']
  },
  {
    code: 'NIGHT_WORK',
    label: 'کار در شب و شیفت شبانه (Night Work)',
    description: 'فعالیت‌های اجرایی و پشتیبانی در ساعات تاریکی و شیفت‌های شبانه',
    badgeColor: 'bg-slate-100 text-slate-800 border-slate-300',
    requiresGasTest: false,
    requiresFireWatch: false,
    requiresIsolation: false,
    isSystemDefault: true,
    defaultPpe: ['کلاه ایمنی استاندارد', 'جلیقه شبرنگ ایمنی', 'چراغ‌قوه پیشانی']
  },
  {
    code: 'CHEMICAL',
    label: 'مواد شیمیایی و خطرناک (Chemical/Hazardous)',
    description: 'جابجایی، تزریق و انبارداری مواد شیمیایی، اسیدها، حلال‌ها و گازها',
    badgeColor: 'bg-teal-100 text-teal-800 border-teal-300',
    requiresGasTest: true,
    requiresFireWatch: false,
    requiresIsolation: true,
    isSystemDefault: true,
    defaultPpe: ['کلاه ایمنی استاندارد', 'لباس ضد اسید و مواد شیمیایی', 'دستکش نیتریل بلند', 'عینک و شیلد محافظ']
  },
  {
    code: 'GENERAL_COLD',
    label: 'کار عمومی و سرد (General Cold Work)',
    description: 'عملیات اجرایی فاقد خطر حرارتی یا جرقه شامل آرماتوربندی، قالب‌بندی و بتن‌ریزی',
    badgeColor: 'bg-stone-100 text-stone-800 border-stone-300',
    requiresGasTest: false,
    requiresFireWatch: false,
    requiresIsolation: false,
    isSystemDefault: true,
    defaultPpe: ['کلاه ایمنی استاندارد', 'کفش ایمنی پنجه فولادی', 'جلیقه شبرنگ ایمنی']
  }
];

export const DEFAULT_PERMIT_CHECKLISTS: Record<PermitType, { question: string }[]> = {
  HOT_WORK: [
    { question: 'بررسی و پاکسازی مواد قابل اشتعال در شعاع ۱۱ متری (۳۵ فوت) محل کار' },
    { question: 'استقرار حداقل ۲ دستگاه کپسول اطفاء حریق پودر و گاز ۶ کیلویی و CO2 شارژ شده و معتبر در محل' },
    { question: 'استقرار دیده‌بان حریق (Fire Watch) آموزش‌دیده در طول عملیات و تا ۳۰ دقیقه پس از اتمام کار' },
    { question: 'استقرار پرده یا پتوی نسوز بر روی تجهیزات مجاور و مسیرهای پرتاب جرقه' },
    { question: 'بازرسی و تایید سلامت کابل‌های جوشکاری، اتصالات برقی و شیلنگ‌های هوابرش بدون هیچ‌گونه نشتی' },
    { question: 'استفاده از شیر یک‌طرفه (Flashback Arrestor) بر روی رگلاتور و مشعل کپسول‌های برشکاری' },
    { question: 'استفاده از ماسک تنفسی فیلتردار ضد دود فلزات و عینک/ماسک جوشکاری استاندارد' },
  ],
  HEIGHT_WORK: [
    { question: 'بازرسی داربست توسط بازرس ذیصلاح و نصب برچسب سبز سلامت (Scaffold Tag)' },
    { question: 'تخته‌بندی کامل سکوی کار با حداقل عرض ۶۰ سانتی‌متر بدون لغزندگی و شکاف' },
    { question: 'نصب پاخور (Toe board) با ارتفاع حداقل ۱۵ سانتی‌متر جهت جلوگیری از سقوط ابزار' },
    { question: 'نصب لایف‌لاین افقی یا عمودی استاندارد دارای مهار کششی و تاییدیه مهندسی' },
    { question: 'استفاده از کمربند ایمنی تمام بدن (Full Body Harness) دارای دو لنیارد شوک‌گیردار' },
    { question: 'اتصال قلاب لنیارد به نقطه اتکای مطمئن بالاتر از سطح شانه (Overhead Anchor Point)' },
    { question: 'مهار کامل ابزارآلات دستی با بند اتصال (Tool Lanyard) جهت جلوگیری از سقوط ابزار' },
    { question: 'پایش شرایط جوی و عدم وجود باد شدید (بیش از ۳۵ کیلومتر/ساعت)، بارندگی یا یخ‌زدگی' },
  ],
  CONFINED_SPACE: [
    { question: 'اندازه‌گیری و ثبت گازهای ۴گانه (اکسیژن ۱۹.۵ الی ۲۳.۵٪، گازهای قابل اشتعال LEL زیر ۱۰٪، مونوکسید کربن زیر 25ppm، سولفید هیدروژن زیر 10ppm)' },
    { question: 'انجام ایزولاسیون مکانیکی (مسدودسازی خطوط با Blank) و قفل‌گذاری الکتریکی (LOTO)' },
    { question: 'استقرار سیستم تهویه مکانیکی هوای تازه (Blower/Fan) به صورت مداوم حین حضور نفرات' },
    { question: 'استقرار ناظر ورودی (Hole Watcher / Standby Person) با ارتباط رادیویی مداوم' },
    { question: 'مجهز بودن افراد به هارنس و اتصال به سه‌پایه نجات (Tripod) و وینچ بازیابی اضطراری' },
    { question: 'سیستم روشنایی ۲۴ ولت ولتاژ بسیار پایین ایمن (SELV) ضد انفجار (Ex)' },
    { question: 'آمادگی تیم امداد و نجات و وجود کپسول‌های فرار اضطراری (EEBD)' },
  ],
  EXCAVATION: [
    { question: 'انجام استعلام و اخذ تاییدیه عدم تداخل با تاسیسات زیرزمینی (لوله گاز، آب، فیبر نوری، کابل فشار قوی برق)' },
    { question: 'پایدارسازی دیواره‌ها از طریق اجرای شیب پایدار (Benching/Sloping) یا سازه نگهبان و سپرگذاری (Shoring)' },
    { question: 'رعایت فاصله حداقل ۲ متر برای دپوی خاک‌های حاصل از گودبرداری و توقف ماشین‌آلات سنگین از لبه گود' },
    { question: 'نصب نرده حفاظتی پیرامون لبه گود با ارتفاع ۱.۱ متر و نوار خطر هشداردهنده شب‌نما' },
    { question: 'تعبیه نردبان‌های ورود و خروج ایمن به ازای هر ۷.۵ متر طول با پیش‌آمدگی حداقل ۱ متر بالاتر از لبه گود' },
    { question: 'ممنوعیت ورود کارگران به داخل کانال هنگام کار بیل‌مکانیکی و لودر' },
    { question: 'بازرسی روزانه و پایش ترک‌های احتمالی و رانش خاک قبل از شروع شیفت کاری' },
  ],
  ELECTRICAL_LOTO: [
    { question: 'قطع کلید اصلی جریان مدار و انجام قفل‌گذاری انفرادی (Lockout) با پدلاک اختصاصی' },
    { question: 'الصاق برچسب هشدار مشخصات مجری و ساعت اقدام (Tagout)' },
    { question: 'انجام آزمون ولتاژ صفر با فازمتر یا مولتی‌متر کالیبره شده قبل از لمس هادی‌ها' },
    { question: 'تخلیه بار خازنی و زمین کردن موقت مدارها (Temporary Protective Grounding)' },
    { question: 'استفاده از ابزارهای دستی عایق‌دار استاندارد ۱۰۰۰ ولت (VDE 1000V Certified)' },
    { question: 'پهن کردن فرش عایق لاستیکی و استفاده از دستکش و شیلد ضد قوس الکتریکی (Arc Flash Shield)' },
  ],
  LIFTING: [
    { question: 'ارائه گواهینامه معتبر بازرسی فنی دوره‌ای جرثقیل و تاورکرین (Third-Party Crane Cert)' },
    { question: 'گواهینامه مهارت ویژه اپراتور جرثقیل و ریگر صلاحیت‌دار (Rigger/Slinger Cert)' },
    { question: 'محاسبه وزن بار و بررسی جدول باربرداری (Load Chart) و اطمینان از قرارگیری در زیر ۸۰٪ ظرفیت ایمن' },
    { question: 'بازرسی چشمی کلیه سیم‌بکسل‌ها، تسمه‌های برزنتی، شگل‌ها و قلاب مجهز به ضامن ایمنی (Safety Latch)' },
    { question: 'مسدود کردن محدوده گردش وزنه تعادل و شعاع عملیات باربرداری با نوار خطر و علائم بازدارنده' },
    { question: 'استقرار کامل پایه‌های جک‌های تعادل بر روی صفحات چوبی یا فولادی تکیه‌گاه (Outrigger Pads)' },
    { question: 'هدایت بار با طناب مهار (Tag Line) و علائم استاندارد دستی توسط ریگر معین' },
  ],
  NIGHT_WORK: [
    { question: 'تامین روشنایی استاندارد حداقل ۱۰۰ لوکس برای محوطه‌های عمومی و ۲۰۰ لوکس برای مناطق پرخطر' },
    { question: 'پوشیدن جلیقه‌های شبرنگ‌دار با بازتابش بالا توسط کلیه کارگران و سرپرستان' },
    { question: 'روشنایی مداوم مسیرهای دسترسی، پله‌ها، نردبان‌ها و خروجی‌های اضطراری' },
    { question: 'حضور مداوم افسر ایمنی کشیک و سرپرست کارگاه در تمام طول شیفت شب' },
  ],
  CHEMICAL: [
    { question: 'الصاق برچسب SDS/MSDS به زبان فارسی بر روی کلیه ظروف و بشکه‌ها طبق استاندارد بین‌المللی GHS' },
    { question: 'استقرار پالت مهار نشت (Spill Containment Pallet / Drip Tray) با ظرفیت ۱۱۰٪ حجم ظرف' },
    { question: 'آماده‌به‌کار بودن کیت مهار نشتی (Spill Kit) شامل پودر جاذب و بووم اسفنجی' },
    { question: 'استقرار دوش و چشم‌شوی اضطراری با دسترسی سریع کمتر از ۱۰ ثانیه' },
    { question: 'استفاده از لباس محافظ شیمیایی تایوک، دستکش نیتریل و رسپیراتور با فیلتر گازهای آلی' },
  ],
  GENERAL_COLD: [
    { question: 'بررسی ایمنی عمومی کارگاه و مرتب‌سازی محیط (Housekeeping)' },
    { question: 'استفاده کامل از کلاه ایمنی استاندارد، کفش پنجه فولادی و جلیقه بازتابنده' },
    { question: 'شناسایی و اطلاع‌رسانی خطرات محیطی به کلیه کارگران حاضر در شیفت' },
    { question: 'بررسی عدم تداخل کاری با سایر اکیپ‌های فعال در مجاورت جبهه کاری' },
  ]
};

export const INITIAL_WORK_PERMITS: WorkPermit[] = [];

export const INITIAL_INCIDENTS: IncidentReport[] = [];

export const INITIAL_ENVIRONMENTAL_REPORTS: EnvironmentalReport[] = [];

export const INITIAL_PERIODIC_REPORTS: WeeklyMonthlyHseReport[] = [];

export const INITIAL_HSE_PLANS: HsePlan[] = [];

const mapExecCategoryToHseType = (cat?: string): PermitType => {
  switch (cat) {
    case 'HOT_WORK':
      return 'HOT_WORK';
    case 'HEIGHT':
      return 'HEIGHT_WORK';
    case 'EXCAVATION':
      return 'EXCAVATION';
    case 'CONFINED_SPACE':
      return 'CONFINED_SPACE';
    case 'ELECTRICAL':
      return 'ELECTRICAL_LOTO';
    case 'LIFTING':
      return 'LIFTING';
    case 'NIGHT_WORK':
      return 'NIGHT_WORK';
    case 'CHEMICAL':
      return 'CHEMICAL';
    case 'CONCRETING':
      return 'CONCRETING';
    default:
      return 'GENERAL_COLD';
  }
};

const mapHseTypeToExecCategory = (type?: PermitType): string => {
  switch (type) {
    case 'HOT_WORK':
      return 'HOT_WORK';
    case 'HEIGHT_WORK':
      return 'HEIGHT';
    case 'EXCAVATION':
      return 'EXCAVATION';
    case 'CONFINED_SPACE':
      return 'CONFINED_SPACE';
    case 'ELECTRICAL_LOTO':
      return 'ELECTRICAL';
    case 'LIFTING':
      return 'LIFTING';
    case 'NIGHT_WORK':
      return 'NIGHT_WORK';
    case 'CHEMICAL':
      return 'CHEMICAL';
    case 'CONCRETING':
      return 'CONCRETING';
    default:
      return 'GENERAL';
  }
};

const persistStorageArray = (
  key: string,
  list: any[],
  extraKeys: string[] = [],
  eventsToDispatch: string[] = ['hse-records-updated'],
): void => {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(list));
    }
    GlobalCacheService.invalidateKeys([key, ...extraKeys]);
    DatabaseBackupService.triggerDebouncedSync(100);
    if (typeof window !== 'undefined') {
      const uniqueEvents = Array.from(new Set([...eventsToDispatch, 'dashboard-refresh', 'storage']));
      uniqueEvents.forEach((ev) => {
        try {
          window.dispatchEvent(new Event(ev));
        } catch {}
      });
    }
  } catch (e) {
    console.error(`Error persisting HSE storage key ${key}:`, e);
  }
};

export class HseService {
  // SAFE WORK PERMITS (Owned by HSE Module 'hamyar_hse_work_permits', cross-referenced by Engineering Permits in TechnicalOffice)
  static getWorkPermits(projectId?: string): WorkPermit[] {
    let list = GlobalCacheService.getParsedArray<WorkPermit>(STORAGE_KEYS.WORK_PERMITS, INITIAL_WORK_PERMITS);
    if (projectId) {
      list = list.filter(p => String(p.projectId) === String(projectId));
    }
    return list;
  }

  static suggestHseTypeForEngineeringCategory(cat?: string): PermitType {
    switch (cat) {
      case 'EXCAVATION':
        return 'EXCAVATION';
      case 'STEEL_STRUCTURE':
      case 'HOT_WORK':
        return 'HOT_WORK';
      case 'ELECTRICAL':
        return 'ELECTRICAL_LOTO';
      case 'PIPING_MECHANICAL':
        return 'CONFINED_SPACE';
      case 'CONCRETING':
      case 'REBAR_FORMWORK':
        return 'HEIGHT_WORK';
      case 'LIFTING':
        return 'LIFTING';
      case 'NIGHT_WORK':
        return 'NIGHT_WORK';
      case 'CHEMICAL':
        return 'CHEMICAL';
      default:
        return 'GENERAL_COLD';
    }
  }

  static createLinkedSafePermitFromEngineering(engPermit: any, createdById?: string): WorkPermit {
    const pType = this.suggestHseTypeForEngineeringCategory(engPermit?.category);
    const storedHse = localStorage.getItem(STORAGE_KEYS.WORK_PERMITS);
    const list: WorkPermit[] = storedHse ? JSON.parse(storedHse) : [];

    // Check if already created for this engineering permit
    const existing = list.find(
      (p) =>
        (engPermit?.linkedHsePermitId && p.id === engPermit.linkedHsePermitId) ||
        (p.description && engPermit?.number && p.description.includes(`[${engPermit.number}]`))
    );
    if (existing) return existing;

    const newPermitNumber = `HSE-PTW-${Date.now().toString().slice(-4)}`;
    const todayShamsi = getTodayShamsi();
    const creatorOrgId = engPermit?.ownerOrgId || engPermit?.currentOrgId || 'org-contractor';
    const newHsePermit: WorkPermit = {
      id: `hse-ptw-${Date.now()}`,
      projectId: String(engPermit?.projectId || '1'),
      permitNumber: newPermitNumber,
      permitType: pType,
      location: engPermit?.location || 'زون اجرایی کارگاه',
      wbsCode: engPermit?.wbsCode || '',
      wbsTitle: engPermit?.wbsTitle || '',
      description: `[${engPermit?.number || 'EWP'}] مجوز ایمنی متناظر عملیات مهندسی: ${engPermit?.description || ''}`,
      permitDate: toEnglishDigits(engPermit?.date || todayShamsi),
      startDate: toEnglishDigits(engPermit?.date || todayShamsi),
      endDate: engPermit?.endDate ? toEnglishDigits(engPermit.endDate) : undefined,
      startTime: engPermit?.startTime || '08:00',
      endTime: engPermit?.endTime || '17:00',
      contractorSubcontractor: engPermit?.subcontractorName || '',
      workerCount: engPermit?.workerCount || 4,
      workersCount: engPermit?.workerCount || 4,
      riskLevel: engPermit?.riskLevel || 'HIGH',
      validityStatus: 'ACTIVE',
      checklists: this.getDefaultChecklistForPermitType(pType),
      requiredPpe: ['کلاه ایمنی استاندارد', 'کفش ایمنی پنجه فولادی', 'جلیقه شبرنگ ایمنی'],
      isolationRequired: pType === 'ELECTRICAL_LOTO' || pType === 'CONFINED_SPACE',
      fireWatchRequired: pType === 'HOT_WORK',
      emergencyEvacuationPlan: true,
      linkedEngineeringPermitId: engPermit?.id,
      linkedEngineeringPermitNumber: engPermit?.number,
      createdById: createdById || engPermit?.createdById || 'admin',
      ownerOrgId: creatorOrgId,
      currentOrgId: creatorOrgId,
      workflowStatus: WorkflowStatus.DRAFT,
      workflowHistory: [
        {
          id: Math.random().toString(36).slice(2, 11),
          timestamp: Date.now(),
          action: 'CREATE',
          toStatus: WorkflowStatus.DRAFT,
          actorUserId: createdById || engPermit?.createdById || 'admin',
          actorName: engPermit?.permitReceiverName || 'دفتر فنی',
          actorOrgId: creatorOrgId,
          comment: `درخواست خودکار مجوز کار ایمن متناظر با مجوز کار مهندسی شماره ${engPermit?.number || ''}`,
        },
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      module: 'hse',
    };

    list.unshift(newHsePermit);
    persistStorageArray(
      STORAGE_KEYS.WORK_PERMITS,
      list,
      [],
      ['hse-records-updated', 'permits-updated', 'planning-updated', 'wbs-updated'],
    );
    return newHsePermit;
  }

  static syncExecPermitToHse(ep: any): void {
    // Only synchronize status/extension/closure if this Engineering Permit links to an existing HSE Safe Work Permit
    if (!ep || !ep.linkedHsePermitId) return;
    try {
      const storedHse = localStorage.getItem(STORAGE_KEYS.WORK_PERMITS);
      const list: WorkPermit[] = storedHse ? JSON.parse(storedHse) : [];
      const idx = list.findIndex((p) => p.id === ep.linkedHsePermitId);
      if (idx < 0) return;

      const cur = list[idx];
      // Do not downgrade SWO from HSE; propagate extension/closure notes gently
      const syncedValidity =
        cur.validityStatus === 'SUSPENDED_SWO' || cur.validityStatus === 'SUSPENDED'
          ? cur.validityStatus
          : ep.validityStatus === 'CLOSED'
            ? 'CLOSED'
            : ep.validityStatus === 'SUSPENDED'
              ? 'SUSPENDED_SWO'
              : cur.validityStatus;

      list[idx] = {
        ...cur,
        wbsCode: ep.wbsCode || cur.wbsCode,
        endDate: ep.endDate || cur.endDate,
        endTime: ep.endTime || cur.endTime,
        linkedEngineeringPermitId: ep.id || cur.linkedEngineeringPermitId,
        linkedEngineeringPermitNumber: ep.number || cur.linkedEngineeringPermitNumber,
        validityStatus: syncedValidity,
        updatedAt: Date.now(),
      };
      persistStorageArray(
        STORAGE_KEYS.WORK_PERMITS,
        list,
        [],
        ['hse-records-updated', 'permits-updated'],
      );
    } catch (e) {
      console.error('Error syncing linked engineering permit to HSE:', e);
    }
  }

  static saveWorkPermit(permit: WorkPermit): void {
    try {
      const activeUser = SystemAdminService.getCurrentUser();
      const list = GlobalCacheService.getParsedArray<WorkPermit>(STORAGE_KEYS.WORK_PERMITS, INITIAL_WORK_PERMITS).slice();
      const index = list.findIndex(p => p.id === permit.id);
      const prepared: WorkPermit = {
        ...permit,
        createdById: permit.createdById || activeUser?.id,
        ownerOrgId: permit.ownerOrgId || activeUser?.orgId,
        currentOrgId: permit.currentOrgId || permit.ownerOrgId || activeUser?.orgId,
        module: 'hse',
        updatedAt: Date.now(),
        createdAt: permit.createdAt || Date.now(),
      };
      if (index >= 0) {
        list[index] = prepared;
      } else {
        list.unshift(prepared);
      }

      // Bidirectional sync back to linked Engineering Permit if HSE permit is suspended by SWO or closed
      const extraKeys: string[] = [];
      try {
        if (prepared.linkedEngineeringPermitId || prepared.linkedEngineeringPermitNumber) {
          const engList = GlobalCacheService.getParsedArray<any>(STORAGE_KEYS.EXECUTION_PERMITS, []);
          let engChanged = false;
          const nextEng = engList.map((ep: any) => {
            if (
              String(ep?.projectId || '') === String(prepared.projectId || '') &&
              ((prepared.linkedEngineeringPermitId && ep.id === prepared.linkedEngineeringPermitId) ||
                (prepared.linkedEngineeringPermitNumber && ep.number === prepared.linkedEngineeringPermitNumber))
            ) {
              if (prepared.validityStatus === 'SUSPENDED_SWO' || prepared.validityStatus === 'SUSPENDED') {
                if (ep.validityStatus !== 'SUSPENDED') {
                  engChanged = true;
                  return {
                    ...ep,
                    validityStatus: 'SUSPENDED',
                    suspensionReason: `تعلیق خودکار ناشی از توقف مجوز ایمنی متناظر (${prepared.permitNumber})`,
                  };
                }
              }
            }
            return ep;
          });
          if (engChanged) {
            localStorage.setItem(STORAGE_KEYS.EXECUTION_PERMITS, JSON.stringify(nextEng));
            extraKeys.push(STORAGE_KEYS.EXECUTION_PERMITS);
          }
        }
      } catch {}

      persistStorageArray(
        STORAGE_KEYS.WORK_PERMITS,
        list,
        extraKeys,
        ['hse-records-updated', 'permits-updated', 'planning-updated', 'wbs-updated'],
      );
    } catch (e) {
      console.error('Error saving work permit:', e);
    }
  }

  static deleteWorkPermit(id: string): void {
    const list = this.getWorkPermits();
    const target = list.find(p => p.id === id);
    const remaining = list.filter(p => p.id !== id);
    localStorage.setItem(STORAGE_KEYS.WORK_PERMITS, JSON.stringify(remaining));
    if (target) {
      DocumentCascadeService.cascadeOnHsePermitDeleted(target.projectId, target);
    } else {
      DocumentCascadeService.afterDocumentDeleted({
        recordId: id,
        affectedKeys: [STORAGE_KEYS.WORK_PERMITS],
        eventsToDispatch: ['permits-updated', 'hse-records-updated', 'planning-updated'],
      });
    }
  }

  // INCIDENTS
  static getIncidents(projectId?: string): IncidentReport[] {
    let list = GlobalCacheService.getParsedArray<IncidentReport>(STORAGE_KEYS.INCIDENTS, INITIAL_INCIDENTS);
    if (projectId) {
      list = list.filter(i => String(i.projectId) === String(projectId));
    }
    return list;
  }

  static saveIncident(incident: IncidentReport): void {
    const activeUser = SystemAdminService.getCurrentUser();
    const list = this.getIncidents().slice();
    const index = list.findIndex(i => i.id === incident.id);
    const prepared: IncidentReport = {
      ...incident,
      createdById: incident.createdById || activeUser?.id,
      ownerOrgId: incident.ownerOrgId || activeUser?.orgId,
      currentOrgId: incident.currentOrgId || incident.ownerOrgId || activeUser?.orgId,
      module: 'hse',
      updatedAt: Date.now(),
      createdAt: incident.createdAt || Date.now(),
    };
    if (index >= 0) {
      list[index] = prepared;
    } else {
      list.unshift(prepared);
    }

    const extraKeys: string[] = [];
    const extraEvents: string[] = ['hse-records-updated', 'planning-updated', 'wbs-updated', 'statements-updated'];

    // Sync matching Execution Daily Report hseStatus if incident falls on a reported date
    try {
      const incDate = toEnglishDigits(prepared.incidentDate || prepared.date || '');
      if (incDate) {
        const dailyRaw = GlobalCacheService.getParsedArray<any>('hamyar_daily_reports', []);
        const targetSeverity =
          prepared.incidentType === 'FATALITY' || prepared.incidentType === 'LOST_TIME_INJURY' || prepared.stopWorkOrderIssued
            ? 'MAJOR_INCIDENT'
            : prepared.incidentType === 'NEAR_MISS'
              ? 'NEAR_MISS'
              : 'MINOR_INCIDENT';
        const severityRank: Record<string, number> = {
          SAFE: 0,
          NEAR_MISS: 1,
          MINOR_INCIDENT: 2,
          MAJOR_INCIDENT: 3,
        };
        let dailyChanged = false;
        const nextDaily = dailyRaw.map((dr: any) => {
          if (
            String(dr?.projectId || '') === String(prepared.projectId || '') &&
            toEnglishDigits(dr?.date || '') === incDate
          ) {
            const curRank = severityRank[String(dr?.hseStatus || 'SAFE')] ?? 0;
            const nextRank = severityRank[targetSeverity] ?? 1;
            if (nextRank > curRank) {
              dailyChanged = true;
              return { ...dr, hseStatus: targetSeverity };
            }
          }
          return dr;
        });
        if (dailyChanged) {
          localStorage.setItem('hamyar_daily_reports', JSON.stringify(nextDaily));
          extraKeys.push('hamyar_daily_reports');
          extraEvents.push('daily-reports-updated');
        }
      }
    } catch {}

    persistStorageArray(STORAGE_KEYS.INCIDENTS, list, extraKeys, extraEvents);

    // If incident has Stop Work Order or stoppage hours, auto-create an HSE NCR/SWO record if not already present
    if (prepared.stopWorkOrderIssued && prepared.wbsCode) {
      const ncrs = this.getHseNcrs(prepared.projectId);
      const refNum = `SWO-${prepared.incidentNumber}`;
      if (!ncrs.some(n => n.ncrNumber === refNum)) {
        const ownerOrgId = prepared.ownerOrgId || 'org-contractor';
        this.saveHseNcr({
          id: `hse_ncr_${Date.now()}`,
          projectId: prepared.projectId,
          ncrNumber: refNum,
          date: toEnglishDigits(prepared.incidentDate || prepared.date || getTodayShamsi()),
          category: 'SCAFFOLD_FALL_HAZARD',
          severity: 'STOP_WORK_ORDER',
          title: `دستور توقف کار ناشی از حادثه: ${prepared.title}`,
          location: prepared.location || prepared.exactLocation || 'زون حادثه',
          wbsCode: prepared.wbsCode,
          wbsTitle: prepared.wbsTitle,
          clauseRef: 'ماده ۲۱ شرایط عمومی پیمان و مبحث ۱۲ مقررات ملی ساختمان',
          description: prepared.description,
          correctiveActionRequired: prepared.correctiveActions?.[0]?.action || 'ایمن‌سازی کامل جبهه کاری و اخذ مجوز شروع مجدد از دستگاه نظارت',
          deadlineDate: toEnglishDigits(prepared.incidentDate || prepared.date || getTodayShamsi()),
          stopWorkOrderIssued: true,
          stoppageHours: prepared.stoppageHours || 8,
          financialPenaltyAmount: 0,
          status: 'OPEN',
          issuedBy: prepared.reportedBy || 'واحد HSE / دستگاه نظارت',
          workflowStatus: WorkflowStatus.DRAFT,
          workflowHistory: [
            {
              id: Math.random().toString(36).slice(2, 11),
              timestamp: Date.now(),
              action: 'CREATE',
              toStatus: WorkflowStatus.DRAFT,
              actorUserId: prepared.createdById || 'admin',
              actorName: prepared.creatorName || prepared.reportedBy || 'مسئول HSE',
              actorOrgId: ownerOrgId,
              comment: `صدور خودکار اخطار توقف کار (SWO) متناظر با گزارش حادثه ${prepared.incidentNumber}`,
            },
          ],
          createdById: prepared.createdById || 'admin',
          creatorName: prepared.creatorName,
          ownerOrgId,
          currentOrgId: ownerOrgId,
          module: 'hse',
        });
      }
    }
  }

  static deleteIncident(id: string): void {
    const existing = this.getIncidents();
    const target = existing.find(i => i.id === id);
    const list = existing.filter(i => i.id !== id);
    localStorage.setItem(STORAGE_KEYS.INCIDENTS, JSON.stringify(list));
    if (target) {
      DocumentCascadeService.cascadeOnHseIncidentDeleted(target.projectId, target);
    } else {
      DocumentCascadeService.afterDocumentDeleted({
        recordId: id,
        affectedKeys: [STORAGE_KEYS.INCIDENTS],
        eventsToDispatch: ['hse-records-updated', 'planning-updated'],
      });
    }
  }

  static getIncidentReports(projectId?: string): IncidentReport[] {
    return this.getIncidents(projectId);
  }

  static saveIncidentReport(incident: IncidentReport): void {
    this.saveIncident(incident);
  }

  static deleteIncidentReport(id: string): void {
    this.deleteIncident(id);
  }

  // HSE NON-CONFORMANCE (ARTICLE 21) & STOP WORK ORDERS (SWO)
  static getHseNcrs(projectId?: string): HseNcrAndSwoRecord[] {
    let list = GlobalCacheService.getParsedArray<HseNcrAndSwoRecord>(STORAGE_KEYS.HSE_NCRS, []);
    if (projectId) {
      list = list.filter(n => String(n.projectId) === String(projectId));
    }
    return list;
  }

  static saveHseNcr(record: HseNcrAndSwoRecord): void {
    const activeUser = SystemAdminService.getCurrentUser();
    const all = this.getHseNcrs().slice();
    const idx = all.findIndex(n => n.id === record.id);
    const prepared: HseNcrAndSwoRecord = {
      ...record,
      createdById: record.createdById || activeUser?.id,
      ownerOrgId: record.ownerOrgId || activeUser?.orgId,
      currentOrgId: record.currentOrgId || record.ownerOrgId || activeUser?.orgId,
      module: 'hse',
      updatedAt: Date.now(),
      createdAt: record.createdAt || Date.now(),
    };
    if (idx >= 0) {
      all[idx] = prepared;
    } else {
      all.unshift(prepared);
    }
    persistStorageArray(
      STORAGE_KEYS.HSE_NCRS,
      all,
      [],
      ['hse-records-updated', 'planning-updated', 'wbs-updated', 'statements-updated'],
    );
  }

  static deleteHseNcr(id: string): void {
    const existing = this.getHseNcrs();
    const target = existing.find(n => n.id === id);
    const all = existing.filter(n => n.id !== id);
    localStorage.setItem(STORAGE_KEYS.HSE_NCRS, JSON.stringify(all));
    if (target) {
      DocumentCascadeService.cascadeOnHseNcrDeleted(target.projectId, target);
    } else {
      DocumentCascadeService.afterDocumentDeleted({
        recordId: id,
        affectedKeys: [STORAGE_KEYS.HSE_NCRS],
        eventsToDispatch: ['hse-records-updated', 'planning-updated', 'wbs-updated', 'statements-updated'],
      });
    }
  }

  // EQUIPMENT THIRD-PARTY & OCCUPATIONAL MEDICINE CERTIFICATES (ARTICLE 92 LABOR LAW)
  static getCertificateValidityStatus(cert: Pick<HseEquipmentAndMedicalCert, 'expiryDate' | 'status'>): 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'REJECTED' {
    if (cert?.status === 'REJECTED') return 'REJECTED';
    const expiry = toEnglishDigits(cert?.expiryDate || '').trim();
    if (!expiry) return cert?.status || 'VALID';
    const today = getTodayShamsi();
    const diffDays = calculateShamsiDayDiff(today, expiry);
    if (diffDays < 0) return 'EXPIRED';
    if (diffDays <= 30) return 'EXPIRING_SOON';
    return 'VALID';
  }

  static getHseCertificates(projectId?: string): HseEquipmentAndMedicalCert[] {
    let list = GlobalCacheService.getParsedArray<HseEquipmentAndMedicalCert>(STORAGE_KEYS.HSE_CERTIFICATES, []);
    if (projectId) {
      list = list.filter(c => String(c.projectId) === String(projectId));
    }
    return list.map(cert => ({
      ...cert,
      status: this.getCertificateValidityStatus(cert),
    }));
  }

  static saveHseCertificate(cert: HseEquipmentAndMedicalCert): void {
    const activeUser = SystemAdminService.getCurrentUser();
    const all = GlobalCacheService.getParsedArray<HseEquipmentAndMedicalCert>(STORAGE_KEYS.HSE_CERTIFICATES, []).slice();
    const computedStatus = this.getCertificateValidityStatus(cert);
    const prepared: HseEquipmentAndMedicalCert = {
      ...cert,
      createdById: cert.createdById || activeUser?.id,
      ownerOrgId: cert.ownerOrgId || activeUser?.orgId,
      currentOrgId: cert.currentOrgId || cert.ownerOrgId || activeUser?.orgId,
      issueDate: toEnglishDigits(cert.issueDate || getTodayShamsi()),
      expiryDate: toEnglishDigits(cert.expiryDate || ''),
      status: computedStatus,
      module: 'hse',
      updatedAt: Date.now(),
      createdAt: cert.createdAt || Date.now(),
    };
    const idx = all.findIndex(c => c.id === prepared.id);
    if (idx >= 0) {
      all[idx] = prepared;
    } else {
      all.unshift(prepared);
    }

    const extraKeys: string[] = [];
    const events: string[] = ['hse-records-updated'];

    // Bidirectional sync to HR personnel dossier (`hamyar_hr_personnel`) if linked to a personnel record
    try {
      const hrList = GlobalCacheService.getParsedArray<any>('hamyar_hr_personnel', []);
      if (hrList.length > 0) {
        let hrChanged = false;
        const targetPersonnelId = String(prepared.personnelId || '').trim();
        const syncedEntryId = `hse-cert-${prepared.id}`;
        const certTitle = `${HSE_CERT_TYPE_LABELS[prepared.certType] || prepared.certType} — ${prepared.subjectName} (${prepared.certNumber})`;
        const nextHr = hrList.map((person: any) => {
          const prevCerts = Array.isArray(person.certificates) ? person.certificates : [];
          const hasOldEntry = prevCerts.some(
            (c: any) => String(c?.sourceHseCertId || '') === prepared.id || String(c?.id || '') === syncedEntryId,
          );
          const isTargetPerson = targetPersonnelId && String(person.id) === targetPersonnelId;
          if (!isTargetPerson && !hasOldEntry) return person;

          const filtered = prevCerts.filter(
            (c: any) => String(c?.sourceHseCertId || '') !== prepared.id && String(c?.id || '') !== syncedEntryId,
          );
          if (isTargetPerson) {
            filtered.unshift({
              id: syncedEntryId,
              sourceHseCertId: prepared.id,
              title: certTitle,
              category: 'HSE',
              issuer: prepared.issuerOrganization,
              issueDate: prepared.issueDate,
              expiryDate: prepared.expiryDate,
              certNumber: prepared.certNumber,
            });
          }
          hrChanged = true;
          return { ...person, certificates: filtered };
        });
        if (hrChanged) {
          localStorage.setItem('hamyar_hr_personnel', JSON.stringify(nextHr));
          extraKeys.push('hamyar_hr_personnel');
          events.push('hr-updated', 'hr-personnel-updated');
        }
      }
    } catch {}

    persistStorageArray(STORAGE_KEYS.HSE_CERTIFICATES, all, extraKeys, events);
  }

  static deleteHseCertificate(id: string): void {
    const existing = GlobalCacheService.getParsedArray<HseEquipmentAndMedicalCert>(STORAGE_KEYS.HSE_CERTIFICATES, []);
    const target = existing.find(c => c.id === id);
    const all = existing.filter(c => c.id !== id);
    localStorage.setItem(STORAGE_KEYS.HSE_CERTIFICATES, JSON.stringify(all));
    if (target) {
      DocumentCascadeService.cascadeOnHseCertificateDeleted(target.projectId, target);
    } else {
      DocumentCascadeService.afterDocumentDeleted({
        recordId: id,
        affectedKeys: [STORAGE_KEYS.HSE_CERTIFICATES],
        eventsToDispatch: ['hse-records-updated', 'hr-updated'],
      });
    }
  }

  // PERMIT TYPES MANAGEMENT
  static getPermitTypes(): CustomPermitType[] {
    const cached = GlobalCacheService.getComputed<CustomPermitType[]>(
      'hse_permit_types_merged',
      [STORAGE_KEYS.PERMIT_TYPES],
      () => {
        const customList = GlobalCacheService.getParsed<any>(STORAGE_KEYS.PERMIT_TYPES, null);
        if (Array.isArray(customList)) {
          const existingCodes = new Set(customList.map((t: CustomPermitType) => t.code));
          const missingDefaults = DEFAULT_CUSTOM_PERMIT_TYPES.filter(d => !existingCodes.has(d.code));
          return [...customList, ...missingDefaults];
        }
        return DEFAULT_CUSTOM_PERMIT_TYPES;
      }
    );
    return cached.slice();
  }

  static getPermitTypeLabel(permitType: string): string {
    const allTypes = this.getPermitTypes();
    const found = allTypes.find(t => t.code === permitType);
    if (found) return found.label;
    return PERMIT_TYPE_LABELS[permitType] || permitType;
  }

  static savePermitType(permitType: CustomPermitType): void {
    const list = this.getPermitTypes();
    const index = list.findIndex(t => t.code === permitType.code);
    if (index >= 0) {
      list[index] = { ...list[index], ...permitType };
    } else {
      list.push(permitType);
    }
    persistStorageArray(
      STORAGE_KEYS.PERMIT_TYPES,
      list,
      ['hse_permit_types_merged'],
      ['hse-records-updated'],
    );
  }

  static deletePermitType(code: string): void {
    const list = this.getPermitTypes().filter(t => t.code !== code || t.isSystemDefault);
    persistStorageArray(
      STORAGE_KEYS.PERMIT_TYPES,
      list,
      ['hse_permit_types_merged'],
      ['hse-records-updated'],
    );
  }

  // SPECIALIZED CHECKLISTS MANAGEMENT
  static getPermitChecklists(permitTypeCode: string): PermitChecklistTemplateItem[] {
    const checklistsMap = GlobalCacheService.getParsed<Record<string, PermitChecklistTemplateItem[]> | null>(
      STORAGE_KEYS.PERMIT_CHECKLISTS,
      null
    );
    if (checklistsMap && checklistsMap[permitTypeCode] && Array.isArray(checklistsMap[permitTypeCode]) && checklistsMap[permitTypeCode].length > 0) {
      return checklistsMap[permitTypeCode].slice();
    }

    const defaultList = DEFAULT_PERMIT_CHECKLISTS[permitTypeCode as keyof typeof DEFAULT_PERMIT_CHECKLISTS];
    if (defaultList && defaultList.length > 0) {
      return defaultList.map((item, idx) => ({
        id: `chk_tpl_${permitTypeCode.toLowerCase()}_${idx + 1}`,
        question: item.question
      }));
    }

    return [
      { id: `chk_tpl_${permitTypeCode.toLowerCase()}_1`, question: 'بررسی سلامت ظاهری تجهیزات، ماشین‌آلات و ابزارآلات مورد استفاده' },
      { id: `chk_tpl_${permitTypeCode.toLowerCase()}_2`, question: 'حضور سرپرست مستقیم کارگاهی و افسر ایمنی حین شروع عملیات اجرایی' },
      { id: `chk_tpl_${permitTypeCode.toLowerCase()}_3`, question: 'تحویل و استفاده کامل از تجهیزات حفاظت فردی (PPE) متناسب با نوع کار' },
      { id: `chk_tpl_${permitTypeCode.toLowerCase()}_4`, question: 'برگزاری جلسه توجیهی ایمنی پیش از کار (Toolbox Talk - TBM) برای نفرات' },
      { id: `chk_tpl_${permitTypeCode.toLowerCase()}_5`, question: 'مسدودسازی و ایمن‌سازی محدوده خطر با نوار هشدار و علائم بازدارنده' }
    ];
  }

  static savePermitChecklist(permitTypeCode: string, items: PermitChecklistTemplateItem[]): void {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.PERMIT_CHECKLISTS);
      const checklistsMap: Record<string, PermitChecklistTemplateItem[]> = stored ? JSON.parse(stored) : {};
      checklistsMap[permitTypeCode] = items;
      localStorage.setItem(STORAGE_KEYS.PERMIT_CHECKLISTS, JSON.stringify(checklistsMap));
      GlobalCacheService.invalidateKeys([STORAGE_KEYS.PERMIT_CHECKLISTS]);
      DatabaseBackupService.triggerDebouncedSync(100);
      window.dispatchEvent(new Event('hse-records-updated'));
    } catch (e) {
      console.error('Error saving permit checklist:', e);
    }
  }

  static resetPermitChecklist(permitTypeCode: string): void {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.PERMIT_CHECKLISTS);
      if (stored) {
        const checklistsMap: Record<string, PermitChecklistTemplateItem[]> = JSON.parse(stored);
        delete checklistsMap[permitTypeCode];
        localStorage.setItem(STORAGE_KEYS.PERMIT_CHECKLISTS, JSON.stringify(checklistsMap));
        GlobalCacheService.invalidateKeys([STORAGE_KEYS.PERMIT_CHECKLISTS]);
        DatabaseBackupService.triggerDebouncedSync(100);
        window.dispatchEvent(new Event('hse-records-updated'));
      }
    } catch (e) {
      console.error('Error resetting permit checklist:', e);
    }
  }

  static getDefaultChecklistForPermitType(permitType: PermitType): PermitChecklistItem[] {
    const templateItems = this.getPermitChecklists(permitType);
    return templateItems.map((item, idx) => ({
      id: `chk_${idx + 1}`,
      question: item.question,
      status: 'YES' as const,
      isChecked: true,
      comments: ''
    }));
  }

  // ENVIRONMENTAL
  static getEnvironmentalReports(projectId?: string): EnvironmentalReport[] {
    let list = GlobalCacheService.getParsedArray<EnvironmentalReport>(STORAGE_KEYS.ENVIRONMENTAL, INITIAL_ENVIRONMENTAL_REPORTS);
    if (projectId) {
      list = list.filter(e => String(e.projectId) === String(projectId));
    }
    return list;
  }

  static saveEnvironmentalReport(report: EnvironmentalReport): void {
    const activeUser = SystemAdminService.getCurrentUser();
    const list = this.getEnvironmentalReports().slice();
    const index = list.findIndex(e => e.id === report.id);
    const prepared: EnvironmentalReport = {
      ...report,
      createdById: report.createdById || activeUser?.id,
      ownerOrgId: report.ownerOrgId || activeUser?.orgId,
      currentOrgId: report.currentOrgId || report.ownerOrgId || activeUser?.orgId,
      module: 'hse',
      updatedAt: Date.now(),
      createdAt: report.createdAt || Date.now(),
    };
    if (index >= 0) {
      list[index] = prepared;
    } else {
      list.unshift(prepared);
    }
    persistStorageArray(STORAGE_KEYS.ENVIRONMENTAL, list, [], ['hse-records-updated']);
  }

  static deleteEnvironmentalReport(id: string): void {
    const existing = this.getEnvironmentalReports();
    const target = existing.find(e => e.id === id);
    const list = existing.filter(e => e.id !== id);
    localStorage.setItem(STORAGE_KEYS.ENVIRONMENTAL, JSON.stringify(list));
    DocumentCascadeService.afterDocumentDeleted({
      projectId: target?.projectId,
      recordId: id,
      relatedIds: target?.reportNumber ? [target.reportNumber] : [],
      affectedKeys: [STORAGE_KEYS.ENVIRONMENTAL],
      eventsToDispatch: ['hse-records-updated'],
    });
  }

  // PERIODIC REPORTS
  static getPeriodicReports(projectId?: string): WeeklyMonthlyHseReport[] {
    let list = GlobalCacheService.getParsedArray<WeeklyMonthlyHseReport>(STORAGE_KEYS.PERIODIC_REPORTS, INITIAL_PERIODIC_REPORTS);
    if (projectId) {
      list = list.filter(r => String(r.projectId) === String(projectId));
    }
    return list;
  }

  static savePeriodicReport(report: WeeklyMonthlyHseReport): void {
    const activeUser = SystemAdminService.getCurrentUser();
    const list = this.getPeriodicReports().slice();
    const index = list.findIndex(r => r.id === report.id);
    const prepared: WeeklyMonthlyHseReport = {
      ...report,
      createdById: report.createdById || activeUser?.id,
      ownerOrgId: report.ownerOrgId || activeUser?.orgId,
      currentOrgId: report.currentOrgId || report.ownerOrgId || activeUser?.orgId,
      module: 'hse',
      updatedAt: Date.now(),
      createdAt: report.createdAt || Date.now(),
    };
    if (index >= 0) {
      list[index] = prepared;
    } else {
      list.unshift(prepared);
    }
    persistStorageArray(STORAGE_KEYS.PERIODIC_REPORTS, list, [], ['hse-records-updated']);
  }

  static deletePeriodicReport(id: string): void {
    const existing = this.getPeriodicReports();
    const target = existing.find(r => r.id === id);
    const list = existing.filter(r => r.id !== id);
    localStorage.setItem(STORAGE_KEYS.PERIODIC_REPORTS, JSON.stringify(list));
    DocumentCascadeService.afterDocumentDeleted({
      projectId: target?.projectId,
      recordId: id,
      relatedIds: target?.reportNumber ? [target.reportNumber] : [],
      affectedKeys: [STORAGE_KEYS.PERIODIC_REPORTS],
      eventsToDispatch: ['hse-records-updated'],
    });
  }

  // HSE PLANS
  static getHsePlans(projectId?: string): HsePlan[] {
    let list = GlobalCacheService.getParsedArray<HsePlan>(STORAGE_KEYS.HSE_PLANS, INITIAL_HSE_PLANS);
    if (projectId) {
      list = list.filter(p => String(p.projectId) === String(projectId));
    }
    return list;
  }

  static saveHsePlan(plan: HsePlan): void {
    const activeUser = SystemAdminService.getCurrentUser();
    const list = this.getHsePlans().slice();
    const index = list.findIndex(p => p.id === plan.id);
    const prepared: HsePlan = {
      ...plan,
      createdById: plan.createdById || activeUser?.id,
      ownerOrgId: plan.ownerOrgId || activeUser?.orgId,
      currentOrgId: plan.currentOrgId || plan.ownerOrgId || activeUser?.orgId,
      module: 'hse',
      updatedAt: Date.now(),
      createdAt: plan.createdAt || Date.now(),
    };
    if (index >= 0) {
      list[index] = prepared;
    } else {
      list.unshift(prepared);
    }
    persistStorageArray(STORAGE_KEYS.HSE_PLANS, list, [], ['hse-records-updated']);
  }

  static deleteHsePlan(id: string): void {
    const existing = this.getHsePlans();
    const target = existing.find(p => p.id === id);
    const list = existing.filter(p => p.id !== id);
    localStorage.setItem(STORAGE_KEYS.HSE_PLANS, JSON.stringify(list));
    DocumentCascadeService.afterDocumentDeleted({
      projectId: target?.projectId,
      recordId: id,
      relatedIds: target?.planNumber ? [target.planNumber] : [],
      affectedKeys: [STORAGE_KEYS.HSE_PLANS],
      eventsToDispatch: ['hse-records-updated'],
    });
  }

  // CROSS-MODULE HELPERS FOR STATEMENTS (ARTICLE 21 DEDUCTIONS) & PLANNING (EOT/DELAY CANDIDATES)
  static getHseArticle21Deductions(projectId?: string): {
    totalPenaltyRial: number;
    openPenaltyRial: number;
    openSwoCount: number;
    openNcrCount: number;
    items: HseNcrAndSwoRecord[];
  } {
    const ncrs = this.getHseNcrs(projectId);
    const penaltyItems = ncrs.filter(n => Number(n.financialPenaltyAmount || 0) > 0);
    const openNcrs = ncrs.filter(n => n.status !== 'CLOSED');
    return {
      totalPenaltyRial: penaltyItems.reduce((s, n) => s + Number(n.financialPenaltyAmount || 0), 0),
      openPenaltyRial: penaltyItems.filter(n => n.status !== 'CLOSED').reduce((s, n) => s + Number(n.financialPenaltyAmount || 0), 0),
      openSwoCount: openNcrs.filter(n => n.stopWorkOrderIssued).length,
      openNcrCount: openNcrs.length,
      items: penaltyItems,
    };
  }

  static getHseStoppageCandidates(projectId?: string): Array<{
    sourceId: string;
    sourceKind: 'HSE_NCR_SWO' | 'HSE_INCIDENT';
    refNumber: string;
    title: string;
    date: string;
    stoppageHours: number;
    suggestedDays: number;
    wbsCode?: string;
    location?: string;
  }> {
    const candidates: Array<{
      sourceId: string;
      sourceKind: 'HSE_NCR_SWO' | 'HSE_INCIDENT';
      refNumber: string;
      title: string;
      date: string;
      stoppageHours: number;
      suggestedDays: number;
      wbsCode?: string;
      location?: string;
    }> = [];

    const ncrs = this.getHseNcrs(projectId);
    ncrs.forEach((n) => {
      const hrs = Number(n.stoppageHours || 0);
      if (n.stopWorkOrderIssued || hrs > 0) {
        const effHrs = hrs > 0 ? hrs : 8;
        candidates.push({
          sourceId: n.id,
          sourceKind: 'HSE_NCR_SWO',
          refNumber: n.ncrNumber,
          title: `توقف کار HSE (${n.ncrNumber}): ${n.title}`,
          date: toEnglishDigits(n.date || getTodayShamsi()),
          stoppageHours: effHrs,
          suggestedDays: Math.max(1, Math.round(effHrs / 8)),
          wbsCode: n.wbsCode,
          location: n.location,
        });
      }
    });

    const incidents = this.getIncidents(projectId);
    incidents.forEach((inc) => {
      const hrs = Number(inc.stoppageHours || 0);
      const hasMatchingSwo = candidates.some(c => c.refNumber === `SWO-${inc.incidentNumber}`);
      if ((inc.stopWorkOrderIssued || hrs > 0) && !hasMatchingSwo) {
        const effHrs = hrs > 0 ? hrs : 8;
        candidates.push({
          sourceId: inc.id,
          sourceKind: 'HSE_INCIDENT',
          refNumber: inc.incidentNumber,
          title: `توقف کار حادثه (${inc.incidentNumber}): ${inc.title}`,
          date: toEnglishDigits(inc.incidentDate || inc.date || getTodayShamsi()),
          stoppageHours: effHrs,
          suggestedDays: Math.max(1, Math.round(effHrs / 8)),
          wbsCode: inc.wbsCode,
          location: inc.location || inc.exactLocation,
        });
      }
    });

    return candidates;
  }

  // LIVE OSHA / ISO 45001 KPI ENGINE (Connected to Daily Reports, Incidents, Permits, Env, NCRs)
  static calculateHseStatistics(projectId?: string) {
    const stats = this.getProjectHseStats(projectId);
    const incidents = this.getIncidents(projectId);
    const openIncidents = incidents.filter(
      i => i.workflowStatus !== WorkflowStatus.APPROVED_FINAL && i.workflowStatus !== WorkflowStatus.REJECTED
    );
    return {
      safeManHours: stats.safeManHoursSinceLastLti,
      totalManHours: stats.totalManHours,
      safeDaysCount: stats.safeDaysCount,
      ltifr: parseFloat(stats.ltifr) || 0,
      ltisr: parseFloat(stats.ltisr) || 0,
      trir: parseFloat(stats.trir) || 0,
      lostWorkDays: stats.totalLostWorkDays,
      activePermitsCount: stats.activePermitsCount,
      openIncidentsCount: openIncidents.length,
      environmentalComplianceRate: stats.environmentalComplianceRate,
      tbmSessionsCount: stats.tbmSessionsCount,
      tbmAttendeesCount: stats.tbmAttendeesCount,
      openHseNcrCount: stats.openHseNcrCount,
      activeSwoCount: stats.activeSwoCount,
      totalPenaltyDeductions: stats.totalPenaltyDeductions
    };
  }

  static getProjectHseStats(projectId?: string) {
    const permits = this.getWorkPermits(projectId);
    const incidents = this.getIncidents(projectId);
    const envReports = this.getEnvironmentalReports(projectId);
    const periodicReports = this.getPeriodicReports(projectId);
    const hseNcrs = this.getHseNcrs(projectId);

    // 1. Live aggregation from Execution Daily Reports ('hamyar_daily_reports') — Exclude REJECTED reports
    let dailyReports: any[] = [];
    try {
      const rawDaily = localStorage.getItem('hamyar_daily_reports');
      const allDaily: any[] = rawDaily ? JSON.parse(rawDaily) : [];
      const validDaily = allDaily.filter(r => r.status !== WorkflowStatus.REJECTED);
      dailyReports = projectId
        ? validDaily.filter(r => String(r.projectId) === String(projectId))
        : validDaily;
    } catch {
      dailyReports = [];
    }

    let dailyManHours = 0;
    let dailyTbmSessions = 0;
    let dailyTbmAttendees = 0;

    // Sort daily reports chronologically
    const sortedDaily = [...dailyReports].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

    // Find latest LTI or Fatality date to compute "Safe Man-Hours Since Last LTI"
    const ltiIncidents = incidents.filter(
      i => i.incidentType === 'LOST_TIME_INJURY' || i.incidentType === 'FATALITY'
    );
    const latestLtiDate = ltiIncidents.reduce((maxD, inc) => {
      const d = inc.incidentDate || inc.date || '';
      return d > maxD ? d : maxD;
    }, '');

    let manHoursSinceLastLti = 0;
    let safeDaysCount = 0;

    sortedDaily.forEach(dr => {
      const laborList = Array.isArray(dr.labor) ? dr.labor : [];
      const dayHours = laborList.reduce(
        (sum: number, l: any) => sum + (Number(l.count) || 0) * (Number(l.workHours) || Number(dr.effectiveWorkHours) || 8),
        0
      );
      dailyManHours += dayHours;
      const isReportSafeDay = !dr.hseStatus || dr.hseStatus === 'SAFE' || dr.hseStatus === 'NEAR_MISS';
      if ((!latestLtiDate || String(dr.date || '') > latestLtiDate) && isReportSafeDay) {
        manHoursSinceLastLti += dayHours;
        safeDaysCount += 1;
      }
      if (Number(dr.toolboxTalkCount) > 0) {
        dailyTbmSessions += 1;
        dailyTbmAttendees += Number(dr.toolboxTalkCount);
      }
    });

    // Combine with periodic reports if daily reports are sparse
    const latestPeriodic = periodicReports[0];
    const periodicManHours = periodicReports.reduce(
      (acc, r) => acc + (Number(r.kpiStats?.safeManHours || r.safeManHoursPeriod || 0)),
      0
    );
    const periodicTbmSessions = periodicReports.reduce(
      (acc, r) => acc + (Number(r.kpiStats?.toolboxTalksCount || r.tbmCount || 0)),
      0
    );
    const periodicTbmAttendees = periodicReports.reduce(
      (acc, r) => acc + (Number(r.kpiStats?.toolboxTalksAttendees || r.tbmAttendeesTotal || 0)),
      0
    );

    const totalManHours =
      dailyManHours > 0
        ? dailyManHours + periodicManHours
        : latestPeriodic?.cumulativeSafeManHours || periodicManHours || 0;

    const safeManHoursSinceLastLti =
      latestLtiDate && dailyManHours > 0
        ? manHoursSinceLastLti
        : ltiIncidents.length === 0
        ? totalManHours
        : manHoursSinceLastLti;

    const ltiCount = ltiIncidents.length;
    const totalLostWorkDays = incidents.reduce((acc, i) => acc + (Number(i.lostWorkDays) || 0), 0);
    const recordableCount = incidents.filter(i =>
      ['FATALITY', 'LOST_TIME_INJURY', 'RESTRICTED_WORK', 'MEDICAL_TREATMENT'].includes(i.incidentType)
    ).length;

    const nearMissCount = incidents.filter(i => i.incidentType === 'NEAR_MISS').length;
    const firstAidCount = incidents.filter(i => i.incidentType === 'FIRST_AID').length;
    const activePermitsCount = permits.filter(
      p => p.workflowStatus === WorkflowStatus.APPROVED_FINAL || p.workflowStatus === WorkflowStatus.APPROVED_BY_EMPLOYER || (p as any).status === 'ACTIVE'
    ).length;
    const pendingPermitsCount = permits.filter(
      p => p.workflowStatus !== WorkflowStatus.APPROVED_FINAL && p.workflowStatus !== WorkflowStatus.REJECTED
    ).length;

    // International OSHA / IOGP Standard Rates (per 1,000,000 Man-Hours)
    const denom = totalManHours > 0 ? totalManHours : 0;
    const ltifr = denom > 0 ? ((ltiCount * 1000000) / denom).toFixed(2) : '0.00';
    const ltisr = denom > 0 ? ((totalLostWorkDays * 1000000) / denom).toFixed(2) : '0.00';
    const trir = denom > 0 ? ((recordableCount * 1000000) / denom).toFixed(2) : '0.00';

    // Real Environmental Compliance Rate (ISO 14001)
    const compliantEnvCount = envReports.filter(e => e.complianceStatus === 'COMPLIANT').length;
    const environmentalComplianceRate =
      envReports.length > 0 ? Math.round((compliantEnvCount / envReports.length) * 1000) / 10 : 100;

    // HSE NCRs & Stop Work Orders (Article 21)
    const openHseNcrs = hseNcrs.filter(n => n.status !== 'CLOSED');
    const activeSwos = openHseNcrs.filter(n => n.stopWorkOrderIssued);
    const totalPenaltyDeductions = hseNcrs.reduce((s, n) => s + (Number(n.financialPenaltyAmount) || 0), 0);

    return {
      totalManHours,
      safeManHoursSinceLastLti,
      safeDaysCount: safeDaysCount || sortedDaily.length,
      ltiCount,
      totalLostWorkDays,
      recordableCount,
      nearMissCount,
      firstAidCount,
      activePermitsCount,
      pendingPermitsCount,
      ltifr,
      ltisr,
      trir,
      environmentalComplianceRate,
      tbmSessionsCount: dailyTbmSessions + periodicTbmSessions,
      tbmAttendeesCount: dailyTbmAttendees + periodicTbmAttendees,
      openHseNcrCount: openHseNcrs.length,
      activeSwoCount: activeSwos.length,
      totalPenaltyDeductions,
      envReportsCount: envReports.length,
      periodicReportsCount: periodicReports.length
    };
  }
}

