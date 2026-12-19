import {
  Organization,
  OrganizationType,
  SystemUser,
  OrgProjectAccess
} from '../systemAdminTypes';
import {
  Personnel,
  Project,
  CbsContract,
  CbsMappingItem,
  EstimateItem,
  PlanningActivity,
  PriceList,
  WorkflowStatus
} from '../types';
import { SystemAdminService } from './systemAdminService';
import { PlanningV2Store } from '../src/planning/v2/planningStore';
import { GlobalCacheService } from './globalCacheService';

const SAMPLE_SEED_FLAG = 'hamyar_sample_fehrest_test_v1';

const createSvgSignature = (text: string, color: string): string => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="80" viewBox="0 0 240 80">
    <path d="M25,55 C55,20 85,65 120,35 C145,15 175,55 215,30" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M40,62 C95,48 150,52 200,45" fill="none" stroke="${color}" stroke-width="1.5" stroke-dasharray="4 2" stroke-linecap="round"/>
    <text x="120" y="74" font-family="Tahoma, sans-serif" font-size="10" fill="${color}" text-anchor="middle">${text}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};

export function buildSampleFehrestBahaPayload() {
  const nowMs = Date.now();
  const projectId = 'proj_fehrest_1404';
  const contractId = 'con_fehrest_1404';
  const priceListId = 'pl_abnieh_1403';

  // 1. Three Organizations (Employer, Consultant, Contractor)
  const sampleOrgs: Organization[] = [
    {
      id: 'org_employer_1',
      name: 'شرکت توسعه و عمران زیرساخت پارس',
      code: 'EMP-101',
      type: OrganizationType.EMPLOYER,
      isActive: true,
      createdAt: '1404/01/10',
      description: 'سازمان کارفرما و سرمایه‌گذار اصلی پروژه‌های عمرانی و زیرساختی',
      nationalId: '10102845960',
      economicCode: '411358964125',
      registrationNumber: '245890',
      ceoName: 'مهندس حمیدرضا رستمی',
      phone: '021-88776655',
      email: 'info@pars-infra.ir',
      website: 'https://pars-infra.ir',
      postalCode: '1587543211',
      establishedYear: '1384',
      brandColor: '#2563eb',
      address: 'تهران، خیابان ولیعصر، بالاتر از میدان ونک، برج نگین پارس، طبقه ۱۰'
    },
    {
      id: 'org_consultant_1',
      name: 'مهندسین مشاور طرح و کاوش البرز',
      code: 'CNS-201',
      type: OrganizationType.CONSULTANT,
      isActive: true,
      createdAt: '1404/01/10',
      description: 'مهندسین مشاور پایه یک در طراحی، نظارت عالیه و کارگاهی پروژه‌های ابنیه و تاسیسات',
      nationalId: '10103459821',
      economicCode: '411489632541',
      registrationNumber: '312450',
      ceoName: 'دکتر فرهاد نوریان',
      phone: '021-22334455',
      email: 'office@alborz-consult.ir',
      website: 'https://alborz-consult.ir',
      postalCode: '1939547852',
      establishedYear: '1387',
      brandColor: '#7c3aed',
      address: 'تهران، بلوار میرداماد، خیابان نفت شمالی، پلاک ۴۲، طبقه ۴'
    },
    {
      id: 'org_contractor_1',
      name: 'شرکت مهندسی و ساختمانی سازه‌گستر آریا',
      code: 'CTR-301',
      type: OrganizationType.CONTRACTOR,
      isActive: true,
      createdAt: '1404/01/10',
      description: 'پیمانکار رتبه یک ابنیه و تاسیسات از سازمان برنامه و بودجه کشور',
      nationalId: '10104125789',
      economicCode: '411596321478',
      registrationNumber: '408920',
      ceoName: 'مهندس سعید فرهمند',
      phone: '021-44556677',
      email: 'contracts@sazeh-arya.ir',
      website: 'https://sazeh-arya.ir',
      postalCode: '1465893214',
      establishedYear: '1389',
      brandColor: '#d97706',
      address: 'تهران، شهرک غرب، بلوار فرحزادی، خیابان سپهر، پلاک ۱۸'
    }
  ];

  // 2. Three Project Managers in HR & Personnel (1 per organization)
  const samplePersonnel: Personnel[] = [
    {
      id: 'pers_emp_pm_1',
      userId: 'user_emp_pm_1',
      orgId: 'org_employer_1',
      personnelCode: '1001',
      firstName: 'حمیدرضا',
      lastName: 'رستمی',
      fullName: 'مهندس حمیدرضا رستمی',
      fatherName: 'محمود',
      nationalCode: '0079028748', // valid mod-11 check digit
      birthCertificateNumber: '2458',
      gender: 'male',
      maritalStatus: 'MARRIED',
      militaryStatus: 'COMPLETED',
      mobile: '09121112233',
      email: 'rostami@pars-infra.ir',
      educationDegree: 'MASTER',
      fieldOfStudy: 'مهندسی عمران - مدیریت ساخت',
      university: 'دانشگاه صنعتی امیرکبیر',
      graduationDate: '1383/06/31',
      jobTitle: 'مدیر پروژه و نماینده کارفرما',
      jobLevel: 'مدیر پروژه',
      department: 'مدیریت پروژه',
      employmentStatus: 'ACTIVE',
      contractType: 'PERMANENT',
      contractNumber: 'EMP-CNT-1404-01',
      hireDate: '1400/01/15',
      contractStartDate: '1404/01/01',
      contractEndDate: '1405/12/29',
      insuranceType: 'TAMIN',
      insuranceNumber: '1425367890',
      projectId,
      projectIds: [projectId],
      signature: createSvgSignature('حمیدرضا رستمی - کارفرما', '#1d4ed8'),
      signatureDate: '1404/01/10',
      workExperiences: [
        {
          id: 'wx_emp_1',
          companyName: 'شرکت توسعه و عمران زیرساخت پارس',
          jobTitle: 'مدیر پروژه عمرانی',
          startDate: '1395/01/15',
          endDate: '1404/01/01',
          description: 'مدیریت عالی و راهبری قراردادهای فهرست بهایی و EPC'
        }
      ],
      skills: [
        { id: 'sk_emp_1', title: 'مدیریت پیمان و شرایط عمومی پیمان (نشریه ۴۳۱۱)', level: 'EXPERT' },
        { id: 'sk_emp_2', title: 'کنترل بودجه و فهرست بهای سازمان برنامه و بودجه', level: 'EXPERT' }
      ],
      certificates: [
        {
          id: 'cert_emp_1',
          title: 'گواهینامه بین‌المللی مدیریت پروژه (PMP)',
          category: 'MANAGEMENT',
          issuer: 'PMI',
          issueDate: '1397/06/01',
          certificateNumber: 'PMP-884512'
        }
      ],
      positionHistory: [
        {
          id: 'ph_emp_1',
          date: '1404/01/10',
          changeType: 'HIRE',
          toJobLevel: 'مدیر پروژه',
          toDepartment: 'مدیریت پروژه',
          toProjectNames: 'احداث ساختمان اداری، سالن آمفی‌تئاتر و محوطه‌سازی مجتمع مرکزی',
          actorName: 'مدیر کل سیستم (admin)',
          note: 'انتصاب به عنوان مدیر پروژه و نماینده کارفرما در قرارداد پ/۱۴۰۴/۱۰۸۵'
        }
      ],
      createdAt: '1404/01/10',
      updatedAt: nowMs
    },
    {
      id: 'pers_con_pm_1',
      userId: 'user_con_pm_1',
      orgId: 'org_consultant_1',
      personnelCode: '2001',
      firstName: 'فرهاد',
      lastName: 'نوریان',
      fullName: 'دکتر فرهاد نوریان',
      fatherName: 'حسین',
      nationalCode: '0064512381', // valid mod-11 check digit
      birthCertificateNumber: '1892',
      gender: 'male',
      maritalStatus: 'MARRIED',
      militaryStatus: 'COMPLETED',
      mobile: '09122223344',
      email: 'nourian@alborz-consult.ir',
      educationDegree: 'DOCTORATE',
      fieldOfStudy: 'مهندسی عمران - سازه',
      university: 'دانشگاه تهران',
      graduationDate: '1385/07/01',
      jobTitle: 'مدیر پروژه و سرپرست عالی نظارت',
      jobLevel: 'مدیر پروژه',
      department: 'مدیریت پروژه',
      employmentStatus: 'ACTIVE',
      contractType: 'PERMANENT',
      contractNumber: 'CNS-CNT-1404-01',
      hireDate: '1399/02/01',
      contractStartDate: '1404/01/01',
      contractEndDate: '1405/12/29',
      insuranceType: 'TAMIN',
      insuranceNumber: '2536478901',
      projectId,
      projectIds: [projectId],
      signature: createSvgSignature('دکتر فرهاد نوریان - مشاور', '#6d28d9'),
      signatureDate: '1404/01/10',
      workExperiences: [
        {
          id: 'wx_con_1',
          companyName: 'مهندسین مشاور طرح و کاوش البرز',
          jobTitle: 'مدیر پروژه و مدیر نظارت عالیه',
          startDate: '1394/03/01',
          endDate: '1404/01/01',
          description: 'نظارت عالیه و کارگاهی بر پروژه‌های ابنیه، رسیدگی به صورت‌وضعیت‌ها و تعدیل'
        }
      ],
      skills: [
        { id: 'sk_con_1', title: 'رسیدگی به صورت‌وضعیت‌های فهرست بهایی و تعدیل آحاد بها', level: 'EXPERT' },
        { id: 'sk_con_2', title: 'کنترل فنی نقشه‌های اجرایی و دستورکارهای مهندسی', level: 'EXPERT' }
      ],
      certificates: [
        {
          id: 'cert_con_1',
          title: 'پروانه اشتغال به کار مهندسی پایه یک (نظارت و محاسبات)',
          category: 'TECHNICAL',
          issuer: 'سازمان نظام مهندسی ساختمان استان تهران',
          issueDate: '1390/02/15',
          certificateNumber: 'ENG-104928'
        }
      ],
      positionHistory: [
        {
          id: 'ph_con_1',
          date: '1404/01/10',
          changeType: 'HIRE',
          toJobLevel: 'مدیر پروژه',
          toDepartment: 'مدیریت پروژه',
          toProjectNames: 'احداث ساختمان اداری، سالن آمفی‌تئاتر و محوطه‌سازی مجتمع مرکزی',
          actorName: 'مدیر کل سیستم (admin)',
          note: 'انتصاب به عنوان مدیر پروژه دستگاه نظارت در قرارداد پ/۱۴۰۴/۱۰۸۵'
        }
      ],
      createdAt: '1404/01/10',
      updatedAt: nowMs
    },
    {
      id: 'pers_ctr_pm_1',
      userId: 'user_ctr_pm_1',
      orgId: 'org_contractor_1',
      personnelCode: '3001',
      firstName: 'سعید',
      lastName: 'فرهمند',
      fullName: 'مهندس سعید فرهمند',
      fatherName: 'ابراهیم',
      nationalCode: '0082345678', // valid mod-11 check digit
      birthCertificateNumber: '4120',
      gender: 'male',
      maritalStatus: 'MARRIED',
      militaryStatus: 'COMPLETED',
      mobile: '09123334455',
      email: 'farahmand@sazeh-arya.ir',
      educationDegree: 'MASTER',
      fieldOfStudy: 'مهندسی عمران - مهندسی و مدیریت ساخت',
      university: 'دانشگاه صنعتی شریف',
      graduationDate: '1386/06/30',
      jobTitle: 'مدیر پروژه پیمانکار',
      jobLevel: 'مدیر پروژه',
      department: 'مدیریت پروژه',
      employmentStatus: 'ACTIVE',
      contractType: 'PERMANENT',
      contractNumber: 'CTR-CNT-1404-01',
      hireDate: '1398/04/01',
      contractStartDate: '1404/01/01',
      contractEndDate: '1405/12/29',
      insuranceType: 'TAMIN',
      insuranceNumber: '3647589012',
      projectId,
      projectIds: [projectId],
      signature: createSvgSignature('مهندس سعید فرهمند - پیمانکار', '#b45309'),
      signatureDate: '1404/01/10',
      workExperiences: [
        {
          id: 'wx_ctr_1',
          companyName: 'شرکت مهندسی و ساختمانی سازه‌گستر آریا',
          jobTitle: 'مدیر پروژه اجرایی',
          startDate: '1396/01/01',
          endDate: '1404/01/01',
          description: 'مدیریت اجرا، متره و برآورد، برنامه‌ریزی و کنترل پروژه در قراردادهای فهرست بهایی'
        }
      ],
      skills: [
        { id: 'sk_ctr_1', title: 'مدیریت اجرایی کارگاه و تهیه صورت‌وضعیت‌های فهرست بهایی', level: 'EXPERT' },
        { id: 'sk_ctr_2', title: 'زمان‌بندی WBS/CBS و مدیریت ارزش کسب‌شده (EVM)', level: 'EXPERT' }
      ],
      certificates: [
        {
          id: 'cert_ctr_1',
          title: 'پروانه اشتغال به کار مهندسی پایه یک (اجرا)',
          category: 'TECHNICAL',
          issuer: 'سازمان نظام مهندسی ساختمان استان تهران',
          issueDate: '1392/05/10',
          certificateNumber: 'EXE-339104'
        }
      ],
      positionHistory: [
        {
          id: 'ph_ctr_1',
          date: '1404/01/10',
          changeType: 'HIRE',
          toJobLevel: 'مدیر پروژه',
          toDepartment: 'مدیریت پروژه',
          toProjectNames: 'احداث ساختمان اداری، سالن آمفی‌تئاتر و محوطه‌سازی مجتمع مرکزی',
          actorName: 'مدیر کل سیستم (admin)',
          note: 'انتصاب به عنوان مدیر پروژه پیمانکار در قرارداد پ/۱۴۰۴/۱۰۸۵'
        }
      ],
      createdAt: '1404/01/10',
      updatedAt: nowMs
    }
  ];

  // 3. System Users for the 3 Project Managers (linked bidirectionally to HR Personnel)
  const pmPermissions = SystemAdminService.getStandardPermissions('مدیر پروژه', 'ORG_ADMIN', 'مدیریت پروژه');

  const sampleUsers: SystemUser[] = [
    {
      id: 'user_emp_pm_1',
      username: 'emp_pm',
      fullName: 'مهندس حمیدرضا رستمی',
      role: 'ORG_ADMIN',
      orgId: 'org_employer_1',
      personnelId: 'pers_emp_pm_1',
      gender: 'male',
      mobile: '09121112233',
      email: 'rostami@pars-infra.ir',
      jobTitle: 'مدیر پروژه و نماینده کارفرما',
      jobLevel: 'مدیر پروژه',
      department: 'مدیریت پروژه',
      isActive: true,
      projectIds: [projectId],
      signature: samplePersonnel[0].signature,
      signatureDate: '1404/01/10',
      permissions: pmPermissions,
      updatedAt: nowMs
    },
    {
      id: 'user_con_pm_1',
      username: 'con_pm',
      fullName: 'دکتر فرهاد نوریان',
      role: 'ORG_ADMIN',
      orgId: 'org_consultant_1',
      personnelId: 'pers_con_pm_1',
      gender: 'male',
      mobile: '09122223344',
      email: 'nourian@alborz-consult.ir',
      jobTitle: 'مدیر پروژه و سرپرست عالی نظارت',
      jobLevel: 'مدیر پروژه',
      department: 'مدیریت پروژه',
      isActive: true,
      projectIds: [projectId],
      signature: samplePersonnel[1].signature,
      signatureDate: '1404/01/10',
      permissions: pmPermissions,
      updatedAt: nowMs
    },
    {
      id: 'user_ctr_pm_1',
      username: 'ctr_pm',
      fullName: 'مهندس سعید فرهمند',
      role: 'ORG_ADMIN',
      orgId: 'org_contractor_1',
      personnelId: 'pers_ctr_pm_1',
      gender: 'male',
      mobile: '09123334455',
      email: 'farahmand@sazeh-arya.ir',
      jobTitle: 'مدیر پروژه پیمانکار',
      jobLevel: 'مدیر پروژه',
      department: 'مدیریت پروژه',
      isActive: true,
      projectIds: [projectId],
      signature: samplePersonnel[2].signature,
      signatureDate: '1404/01/10',
      permissions: pmPermissions,
      updatedAt: nowMs
    }
  ];

  // 4. Base Fehrest-Baha Price List (فهرست بهای واحد پایه رشته ابنیه سال ۱۴۰۳)
  const samplePriceList: PriceList = {
    id: priceListId,
    title: 'فهرست بهای واحد پایه رشته ابنیه سال ۱۴۰۳',
    year: '1403',
    type: 'فهرست بهای پایه سازمان برنامه و بودجه',
    discipline: 'CIVIL',
    disciplineTitle: 'ابنیه',
    contractorCoefficient: 1.05,
    fileName: 'fehrest_abnieh_1403.xlsx',
    uploadDate: '1404/01/10',
    items: [
      { code: '010201', itemCode: '010201', description: 'تخریب و تسطیح اراضی و آماده‌سازی محل اجرای ساختمان', unit: 'مترمربع', price: 850000, priceListId, priceListTitle: 'فهرست بهای واحد پایه رشته ابنیه سال ۱۴۰۳' },
      { code: '030202', itemCode: '030202', description: 'گودبرداری و خاکبرداری با ماشین‌آلات در زمین‌های سخت و حمل به خارج کارگاه', unit: 'مترمکعب', price: 1650000, priceListId, priceListTitle: 'فهرست بهای واحد پایه رشته ابنیه سال ۱۴۰۳' },
      { code: '050102', itemCode: '050102', description: 'تهیه و اجرای قالب‌بندی فلزی و چوبی سطوح بتنی فونداسیون، ستون و سقف', unit: 'مترمربع', price: 4800000, priceListId, priceListTitle: 'فهرست بهای واحد پایه رشته ابنیه سال ۱۴۰۳' },
      { code: '060403', itemCode: '060403', description: 'تهیه، برش، خم و بستن میلگرد آجدار A-III در فونداسیون و اسکلت بتنی', unit: 'کیلوگرم', price: 380000, priceListId, priceListTitle: 'فهرست بهای واحد پایه رشته ابنیه سال ۱۴۰۳' },
      { code: '070201', itemCode: '070201', description: 'تهیه و اجرای بتن مگر با عیار ۲۰۰ کیلوگرم سیمان و بتن مسلح فونداسیون با عیار ۳۵۰', unit: 'مترمکعب', price: 28500000, priceListId, priceListTitle: 'فهرست بهای واحد پایه رشته ابنیه سال ۱۴۰۳' },
      { code: '090104', itemCode: '090104', description: 'ساخت، حمل و نصب اسکلت فلزی پیچ و مهره‌ای و جوشی سالن آمفی‌تئاتر', unit: 'کیلوگرم', price: 690000, priceListId, priceListTitle: 'فهرست بهای واحد پایه رشته ابنیه سال ۱۴۰۳' },
      { code: '110101', itemCode: '110101', description: 'چیدن دیوار با بلوک سفالی و آجر فشاری به همراه اندود سیمانی و گچ‌کاری', unit: 'مترمربع', price: 3200000, priceListId, priceListTitle: 'فهرست بهای واحد پایه رشته ابنیه سال ۱۴۰۳' },
      { code: '260201', itemCode: '260201', description: 'اجرای نمای ترکیبی سنگ تراورتن، سرامیک خشک، کف‌سازی، سقف کاذب و نازک‌کاری', unit: 'مترمربع', price: 12500000, priceListId, priceListTitle: 'فهرست بهای واحد پایه رشته ابنیه سال ۱۴۰۳' }
    ]
  };

  // 5. General & Chapter Coefficients (ضرایب عمومی و فصلی قرارداد فهرست بهایی)
  const combinedGeneralCoeff = 1.30 * 1.04 * 1.05; // 1.4196
  const chapterMultMap: Record<string, number> = {
    '01': 1.0,
    '03': 1.0,
    '05': 1.04,
    '06': 1.05,
    '07': 1.05,
    '09': 1.06,
    '11': 1.03,
    '26': 1.04
  };
  const chapterTitleMap: Record<string, string> = {
    '01': 'عملیات تخریب',
    '03': 'عملیات خاکی با ماشین',
    '05': 'قالب‌بندی و چوب‌بست',
    '06': 'کارهای فولادی با میلگرد',
    '07': 'بتن درجا',
    '09': 'کارهای فولادی سنگین',
    '11': 'آجرکاری و شفته‌ریزی',
    '26': 'سنگ‌کاری با سنگ پلاک'
  };

  // 6. BOQ Estimate Rows (8 Fehrest-Baha items linked to 6 WBS work packages)
  const rawBoqDefinitions = [
    {
      id: `est_${projectId}_0`,
      wbsCode: 'WBS-1.1',
      wbsTitle: 'تجهیز کارگاه، تخریب، گودبرداری و پایدارسازی گود',
      code: '010201',
      chapterCode: '01',
      description: 'تخریب و تسطیح اراضی و آماده‌سازی محل اجرای ساختمان',
      unit: 'مترمربع',
      quantity: 3200,
      unitPrice: 850000
    },
    {
      id: `est_${projectId}_1`,
      wbsCode: 'WBS-1.1',
      wbsTitle: 'تجهیز کارگاه، تخریب، گودبرداری و پایدارسازی گود',
      code: '030202',
      chapterCode: '03',
      description: 'گودبرداری و خاکبرداری با ماشین‌آلات در زمین‌های سخت و حمل به خارج کارگاه',
      unit: 'مترمکعب',
      quantity: 4500,
      unitPrice: 1650000
    },
    {
      id: `est_${projectId}_2`,
      wbsCode: 'WBS-1.2',
      wbsTitle: 'اجرای بتن مگر، آرماتوربندی، قالب‌بندی و بتن‌ریزی فونداسیون',
      code: '070201',
      chapterCode: '07',
      description: 'تهیه و اجرای بتن مگر با عیار ۲۰۰ کیلوگرم سیمان و بتن مسلح فونداسیون با عیار ۳۵۰',
      unit: 'مترمکعب',
      quantity: 1200,
      unitPrice: 28500000
    },
    {
      id: `est_${projectId}_3`,
      wbsCode: 'WBS-1.2',
      wbsTitle: 'اجرای بتن مگر، آرماتوربندی، قالب‌بندی و بتن‌ریزی فونداسیون',
      code: '050102',
      chapterCode: '05',
      description: 'تهیه و اجرای قالب‌بندی فلزی و چوبی سطوح بتنی فونداسیون، ستون و سقف',
      unit: 'مترمربع',
      quantity: 3500,
      unitPrice: 4800000
    },
    {
      id: `est_${projectId}_4`,
      wbsCode: 'WBS-1.3',
      wbsTitle: 'آرماتوربندی و اجرای اسکلت بتنی طبقات ساختمان اداری',
      code: '060403',
      chapterCode: '06',
      description: 'تهیه، برش، خم و بستن میلگرد آجدار A-III در فونداسیون و اسکلت بتنی',
      unit: 'کیلوگرم',
      quantity: 110000,
      unitPrice: 380000
    },
    {
      id: `est_${projectId}_5`,
      wbsCode: 'WBS-1.4',
      wbsTitle: 'ساخت و نصب اسکلت فلزی سالن آمفی‌تئاتر و قاب‌های دهانه بلند',
      code: '090104',
      chapterCode: '09',
      description: 'ساخت، حمل و نصب اسکلت فلزی پیچ و مهره‌ای و جوشی سالن آمفی‌تئاتر',
      unit: 'کیلوگرم',
      quantity: 65000,
      unitPrice: 690000
    },
    {
      id: `est_${projectId}_6`,
      wbsCode: 'WBS-1.5',
      wbsTitle: 'دیوارچینی، سفت‌کاری، عایق‌کاری و اندودهای داخلی',
      code: '110101',
      chapterCode: '11',
      description: 'چیدن دیوار با بلوک سفالی و آجر فشاری به همراه اندود سیمانی و گچ‌کاری',
      unit: 'مترمربع',
      quantity: 4800,
      unitPrice: 3200000
    },
    {
      id: `est_${projectId}_7`,
      wbsCode: 'WBS-1.6',
      wbsTitle: 'اجرای نما، نازک‌کاری معماری، کف‌سازی و محوطه‌سازی',
      code: '260201',
      chapterCode: '26',
      description: 'اجرای نمای ترکیبی سنگ تراورتن، سرامیک خشک، کف‌سازی، سقف کاذب و نازک‌کاری',
      unit: 'مترمربع',
      quantity: 3200,
      unitPrice: 12500000
    }
  ];

  const baseBudgetAmount = rawBoqDefinitions.reduce((sum, r) => sum + Math.round(r.quantity * r.unitPrice), 0);

  const computedRows = rawBoqDefinitions.map(r => {
    const chMult = chapterMultMap[r.chapterCode] || 1.0;
    const effectiveTotal = Math.round(r.quantity * r.unitPrice * chMult * combinedGeneralCoeff);
    return {
      ...r,
      effectiveTotal
    };
  });

  const contractInitialAmount = computedRows.reduce((sum, r) => sum + r.effectiveTotal, 0);

  let boqWeightAcc = 0;
  const sampleEstimates: EstimateItem[] = computedRows.map((r, idx) => {
    let weightPercent = 0;
    if (idx === computedRows.length - 1) {
      weightPercent = Number((100 - boqWeightAcc).toFixed(2));
    } else {
      weightPercent = Number(((r.effectiveTotal / contractInitialAmount) * 100).toFixed(2));
      boqWeightAcc += weightPercent;
    }

    return {
      id: r.id,
      projectId,
      priceListId,
      discipline: 'CIVIL',
      disciplineTitle: 'ابنیه',
      code: r.code,
      itemCode: r.code,
      description: r.description,
      unit: r.unit,
      quantity: r.quantity,
      unitPrice: r.unitPrice,
      itemType: 'NORMAL',
      weightPercent,
      wbsCode: r.wbsCode,
      wbsTitle: r.wbsTitle,
      status: WorkflowStatus.APPROVED_BY_EMPLOYER,
      createdById: 'admin',
      ownerOrgId: 'org_contractor_1',
      currentOrgId: 'org_employer_1',
      isFinalFrozen: true,
      total: r.effectiveTotal,
      workflowHistory: [
        {
          id: `wf_est_${idx}`,
          timestamp: nowMs,
          actorUserId: 'admin',
          actorName: 'مدیر کل سیستم',
          actorTitle: 'مدیر کل سیستم',
          actorOrgName: 'مدیریت کل سامانه',
          action: 'FINAL_APPROVE',
          fromStatus: WorkflowStatus.DRAFT,
          toStatus: WorkflowStatus.APPROVED_BY_EMPLOYER,
          comment: 'ثبت، تایید نهایی و انجماد جدول برآورد اولیه قرارداد فهرست بهایی پ/۱۴۰۴/۱۰۸۵'
        }
      ]
    };
  });

  // 7. Six WBS / CBS Baseline Schedule Activities summing to 100%
  const wbsGroupDefs = [
    { activityId: 'act_wbs_1', wbsCode: 'WBS-1.1', title: 'تجهیز کارگاه، تخریب، گودبرداری و پایدارسازی گود', startDate: '1404/01/20', endDate: '1404/03/05', durationDays: 45, predecessorCodes: '', actualProgress: 100, plannedProgress: 100 },
    { activityId: 'act_wbs_2', wbsCode: 'WBS-1.2', title: 'اجرای بتن مگر، آرماتوربندی، قالب‌بندی و بتن‌ریزی فونداسیون', startDate: '1404/03/06', endDate: '1404/05/05', durationDays: 60, predecessorCodes: 'WBS-1.1', actualProgress: 85, plannedProgress: 80 },
    { activityId: 'act_wbs_3', wbsCode: 'WBS-1.3', title: 'آرماتوربندی و اجرای اسکلت بتنی طبقات ساختمان اداری', startDate: '1404/05/06', endDate: '1404/08/05', durationDays: 90, predecessorCodes: 'WBS-1.2', actualProgress: 40, plannedProgress: 35 },
    { activityId: 'act_wbs_4', wbsCode: 'WBS-1.4', title: 'ساخت و نصب اسکلت فلزی سالن آمفی‌تئاتر و قاب‌های دهانه بلند', startDate: '1404/07/01', endDate: '1404/09/30', durationDays: 90, predecessorCodes: 'WBS-1.3', actualProgress: 15, plannedProgress: 10 },
    { activityId: 'act_wbs_5', wbsCode: 'WBS-1.5', title: 'دیوارچینی، سفت‌کاری، عایق‌کاری و اندودهای داخلی', startDate: '1404/09/15', endDate: '1404/11/30', durationDays: 75, predecessorCodes: 'WBS-1.4', actualProgress: 0, plannedProgress: 0 },
    { activityId: 'act_wbs_6', wbsCode: 'WBS-1.6', title: 'اجرای نما، نازک‌کاری معماری، کف‌سازی و محوطه‌سازی', startDate: '1404/11/15', endDate: '1405/03/25', durationDays: 130, predecessorCodes: 'WBS-1.5', actualProgress: 0, plannedProgress: 0 }
  ];

  let wbsWeightAcc = 0;
  const cbsMapping: CbsMappingItem[] = wbsGroupDefs.map((wbs, idx) => {
    const linkedRows = sampleEstimates.filter(e => e.wbsCode === wbs.wbsCode);
    const allocatedAmount = linkedRows.reduce((s, r) => s + (r.total || 0), 0);
    let weightPercent = 0;
    if (idx === wbsGroupDefs.length - 1) {
      weightPercent = Number((100 - wbsWeightAcc).toFixed(2));
    } else {
      weightPercent = Number(((allocatedAmount / contractInitialAmount) * 100).toFixed(2));
      wbsWeightAcc += weightPercent;
    }

    return {
      cbsCode: wbs.wbsCode,
      wbsCode: wbs.wbsCode,
      activityId: wbs.activityId,
      activityType: 'NORMAL',
      description: wbs.title,
      unit: linkedRows[0]?.unit || 'مجموعه',
      quantity: linkedRows.reduce((s, r) => s + r.quantity, 0),
      unitPrice: linkedRows[0]?.unitPrice || 0,
      allocatedAmount,
      weightPercent,
      financialWeightPercent: weightPercent,
      baselineStartDate: wbs.startDate,
      baselineEndDate: wbs.endDate,
      durationDays: wbs.durationDays,
      predecessorCodes: wbs.predecessorCodes,
      itemType: 'NORMAL',
      discipline: 'CIVIL',
      disciplineTitle: 'ابنیه',
      priceListId,
      mappedBoqCodes: linkedRows.map(r => r.code),
      linkedContractCode: wbs.wbsCode,
      isCriticalPath: idx < 4,
      totalFloatDays: idx < 4 ? 0 : 5,
      freeFloatDays: 0,
      actualProgress: wbs.actualProgress
    };
  });

  const warranties = [
    {
      id: 'war_perf_1',
      type: 'PERFORMANCE_BOND' as const,
      issuerBank: 'بانک پاسارگاد - شعبه شهرک غرب',
      referenceNumber: 'ض/۱۴۰۴/۹۹۸۱۲',
      amount: Math.round(contractInitialAmount * 0.05),
      issueDate: '1404/01/08',
      expiryDate: '1405/06/25',
      status: 'ACTIVE' as const,
      description: 'ضمانت‌نامه بانکی انجام تعهدات (۵ درصد مبلغ اولیه پیمان)'
    },
    {
      id: 'war_adv_1',
      type: 'ADVANCE_PAYMENT' as const,
      issuerBank: 'بانک پاسارگاد - شعبه شهرک غرب',
      referenceNumber: 'ض/۱۴۰۴/۹۹۸۴۵',
      amount: Math.round(contractInitialAmount * 0.20),
      issueDate: '1404/01/16',
      expiryDate: '1405/03/25',
      status: 'ACTIVE' as const,
      description: 'ضمانت‌نامه بانکی پیش‌پرداخت (۲۰ درصد مبلغ اولیه پیمان)'
    },
    {
      id: 'war_car_1',
      type: 'INSURANCE_CAR' as const,
      issuerBank: 'شرکت بیمه البرز - شعبه مرکزی',
      referenceNumber: 'CAR-1404-55210',
      amount: contractInitialAmount,
      issueDate: '1404/01/19',
      expiryDate: '1405/03/25',
      status: 'ACTIVE' as const,
      description: 'بیمه‌نامه تمام‌خطر پیمانکاران (CAR) و مسئولیت مدنی کارفرما'
    }
  ];

  const revisions = [
    {
      id: 'rev_initial_0',
      version: 'نسخه ۱.۰ (ابلاغ اولیه)',
      type: 'AMENDMENT' as const,
      date: '1404/01/10',
      approvedDate: '1404/01/10',
      changesDescription: 'ابلاغ اولیه قرارداد، ثبت ساختار شکست کار (WBS/CBS) و انجماد برآورد فهرست بهای پایه ابنیه ۱۴۰۳',
      amountDifference: 0,
      durationDifference: 0,
      status: 'APPROVED' as const,
      orderNumber: 'پ/۱۴۰۴/۱۰۸۵-ابلاغ',
      clauseRef: 'ماده ۱۹ شرایط عمومی پیمان (نشریه ۴۳۱۱)',
      sourceOrigin: 'MANUAL' as const
    }
  ];

  // 8. Project Record (hamyar_projects)
  const sampleProject: Project = {
    id: projectId,
    title: 'احداث ساختمان اداری، سالن آمفی‌تئاتر و محوطه‌سازی مجتمع مرکزی',
    contractNumber: 'پ/۱۴۰۴/۱۰۸۵',
    contractType: 'فهرست بهایی',
    employerName: 'شرکت توسعه و عمران زیرساخت پارس',
    consultantName: 'مهندسین مشاور طرح و کاوش البرز',
    contractorName: 'شرکت مهندسی و ساختمانی سازه‌گستر آریا',
    employerOrgId: 'org_employer_1',
    consultantOrgId: 'org_consultant_1',
    contractorOrgId: 'org_contractor_1',
    status: 'ACTIVE',
    issueDate: '1404/01/10',
    siteDeliveryDate: '1404/01/18',
    startDate: '1404/01/20',
    endDate: '1405/03/25',
    tempDeliveryDate: '1405/04/10',
    finalDeliveryDate: '1406/04/10',
    guaranteePeriodMonths: 12,
    priceLists: [samplePriceList],
    initialBudget: contractInitialAmount,
    baseBudget: baseBudgetAmount,
    resources: [
      {
        id: 'res_pl_1403',
        name: 'فهرست بهای واحد پایه رشته ابنیه سال ۱۴۰۳',
        type: 'PRICE_LIST',
        uploadDate: '1404/01/10',
        fileSize: '1.2 MB'
      }
    ],
    coefficients: {
      // General multipliers are represented cleanly in generalCoefficients (1.30 * 1.04 * 1.05 = 1.4196);
      // scalar legacy fields stay at 1.0 to prevent double-multiplication in financial engines.
      regional: 1.0,
      overhead: 1.0,
      contractor: 1.0,
      equipment: 1.0,
      others: 1.0,
      generalCoefficients: [
        { id: 'gc_1', name: 'ضریب بالاسری طرح‌های عمرانی', value: 1.30 },
        { id: 'gc_2', name: 'ضریب منطقه‌ای پروژه', value: 1.04 },
        { id: 'gc_3', name: 'ضریب پیشنهادی پیمانکار (پلوس ۵ درصد)', value: 1.05 }
      ],
      chapterCoefficients: Object.entries(chapterMultMap).map(([chapterCode, multiplier], i) => ({
        id: `ch_coeff_${i + 1}`,
        chapterCode,
        chapterTitle: chapterTitleMap[chapterCode] || `فصل ${chapterCode}`,
        multiplier
      }))
    },
    createdByUserId: 'admin',
    createdByUsername: 'admin',
    createdByOrgId: 'SYSTEM',
    createdByRole: 'SYSTEM_ADMIN',
    createdByJobLevel: 'مدیر کل سیستم',
    createdAt: nowMs,
    updatedAt: nowMs,
    paymentTerms: 'پرداخت صورت‌وضعیت‌های موقت ماهانه پس از تایید مهندس مشاور و نماینده کارفرما، با کسر ۱۰٪ سپرده حسن انجام کار و استهلاک متناسب پیش‌پرداخت طبق شرایط عمومی پیمان (نشریه ۴۳۱۱).',
    billingPeriod: 'ماهانه',
    adjustmentPeriod: 'سه‌ماهه (طبق شاخص‌های ابلاغی سازمان برنامه و بودجه)',
    advancePaymentPercent: 20,
    advancePaymentAmount: Math.round(contractInitialAmount * 0.20),
    advanceRetentionPercent: 20,
    advancePaymentDeductionPercent: 20,
    goodPerformanceRetentionPercent: 10,
    performanceBondPercent: 5,
    insurancePercent: 5,
    taxPercent: 3,
    isTaxExempt: false,
    includeVat: true,
    vatPercent: 10,
    otherDeductions: 'کسورات قانونی بیمه و مالیات تکلیفی طبق ماده ۳۸ قانون تامین اجتماعی',
    specialConditions: 'پیمانکار موظف است کلیه صورت‌جلسات کارگاهی، دستورکارها و صورت‌وضعیت‌ها را بر اساس ردیف‌های ۶ رقمی فهرست بهای پایه ابنیه ۱۴۰۳ و ساختار شکست کار (WBS/CBS) مصوب تنظیم نماید.',
    financialProgress: 22.5,
    approvedCumulativeAmount: Math.round(contractInitialAmount * 0.225),
    approvedAdjustmentAmount: Math.round(contractInitialAmount * 0.035),
    warranties,
    revisions,
    projectType: 'ابنیه و ساختمان اداری-فرهنگی',
    location: 'تهران، منطقه ۲۲، بلوار پژوهش، سایت مجتمع مرکزی',
    calendar: 'شمسی (۶ روز کاری در هفته - شنبه تا پنج‌شنبه)',
    currency: 'ریال',
    priceIndexPeriod: 'سه‌ماهه چهارم ۱۴۰۲ (شاخص مبنا)',
    disciplines: ['ابنیه'],
    cbsMapping,
    wbsScheduleMapping: cbsMapping,
    boqEstimateItems: sampleEstimates,
    notesList: [
      {
        id: 'note_con_1',
        author: 'مهندس حمیدرضا رستمی (مدیر پروژه کارفرما)',
        date: '1404/01/15',
        text: 'تحویل زمین بدون معارض انجام شد و برنامه زمان‌بندی مبنا (Baseline) و جدول برآورد فهرست بهایی پس از کنترل مهندس مشاور تایید و منجمد گردید.'
      },
      {
        id: 'note_con_2',
        author: 'دکتر فرهاد نوریان (مدیر پروژه مشاور)',
        date: '1404/01/18',
        text: 'ضرایب فصلی، ضریب بالاسری ۱.۳۰، ضریب منطقه‌ای ۱.۰۴ و ضریب پیشنهادی ۱.۰۵ پیمانکار در ساختار شکست هزینه (CBS) و دفتر فنی اعمال شد.'
      }
    ],
    attachmentsList: [
      {
        id: 'att_con_1',
        name: 'موافقت‌نامه و شرایط عمومی و خصوصی پیمان (پ-۱۴۰۴-۱۰۸۵).pdf',
        size: '2.4 MB',
        date: '1404/01/10',
        purpose: 'موافقت‌نامه و شرایط پیمان',
        category: 'AGREEMENT',
        url: '#'
      },
      {
        id: 'att_con_2',
        name: 'دفترچه فهرست بها و خلاصه برآورد مالی منضم به پیمان (ابنیه ۱۴۰۳).xlsx',
        size: '1.1 MB',
        date: '1404/01/10',
        purpose: 'دفترچه برآورد و فهرست بها',
        category: 'PRICE_LIST',
        url: '#'
      }
    ],
    auditLogsList: [
      {
        id: 'aud_con_1',
        user: 'مدیر کل سیستم (admin)',
        action: 'ثبت قرارداد فهرست بهایی و همگام‌سازی ۱ به ۱ ساختار WBS/CBS',
        details: 'ثبت کامل قرارداد پ/۱۴۰۴/۱۰۸۵ به همراه ۳ سازمان (کارفرما، مشاور، پیمانکار)، ضرایب عمومی و فصلی و جدول برآورد فهرست بهای ابنیه ۱۴۰۳',
        date: '1404/01/10'
      }
    ],
    defaultSettings: {
      allowOverBudget: false,
      requireWorkflowApproval: true,
      autoLockFrozenItems: true,
      notifyOnStatusChange: true
    }
  };

  // 9. CbsContract record (hamyar_cbs_contracts)
  const sampleCbsContract: CbsContract = {
    id: contractId,
    projectId,
    number: sampleProject.contractNumber,
    title: sampleProject.title,
    type: 'UNIT_PRICE',
    status: 'ACTIVE',
    employer: sampleProject.employerName,
    consultant: sampleProject.consultantName,
    contractor: sampleProject.contractorName,
    employerOrgId: 'org_employer_1',
    consultantOrgId: 'org_consultant_1',
    contractorOrgId: 'org_contractor_1',
    issueDate: '1404/01/10',
    startDate: '1404/01/20',
    siteDeliveryDate: '1404/01/18',
    tempDeliveryDate: '1405/04/10',
    finalDeliveryDate: '1406/04/10',
    guaranteePeriodMonths: 12,
    duration: 425,
    initialEndDate: '1405/03/25',
    currentEndDate: '1405/03/25',
    initialAmount: contractInitialAmount,
    baseBudgetAmount,
    currency: 'ریال',
    exchangeRate: 1,
    paymentTerms: sampleProject.paymentTerms!,
    billingPeriod: 'ماهانه',
    adjustmentPeriod: 'سه‌ماهه',
    advancePaymentPercent: 20,
    advancePaymentAmount: Math.round(contractInitialAmount * 0.20),
    advanceRetentionPercent: 20,
    advancePaymentDeductionPercent: 20,
    goodPerformanceRetentionPercent: 10,
    insurancePercent: 5,
    taxPercent: 3,
    isTaxExempt: false,
    includeVat: true,
    vatPercent: 10,
    otherDeductions: sampleProject.otherDeductions!,
    specialConditions: sampleProject.specialConditions!,
    cbsMapping,
    warranties,
    revisions,
    attachments: [
      {
        id: 'att_con_1',
        name: 'موافقت‌نامه و شرایط عمومی و خصوصی پیمان (پ-۱۴۰۴-۱۰۸۵).pdf',
        type: 'application/pdf',
        size: '2.4 MB',
        date: '1404/01/10',
        category: 'AGREEMENT',
        url: '#'
      },
      {
        id: 'att_con_2',
        name: 'دفترچه فهرست بها و خلاصه برآورد مالی منضم به پیمان (ابنیه ۱۴۰۳).xlsx',
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        size: '1.1 MB',
        date: '1404/01/10',
        category: 'PRICE_LIST',
        url: '#'
      }
    ],
    notes: sampleProject.notesList || [],
    auditLogs: sampleProject.auditLogsList || [],
    createdByUserId: 'admin',
    createdByUsername: 'admin',
    createdByOrgId: 'SYSTEM',
    createdByRole: 'SYSTEM_ADMIN',
    createdByJobLevel: 'مدیر کل سیستم',
    contractCoefficients: [
      { id: 'gc_1', title: 'ضریب بالاسری طرح‌های عمرانی', factor: 1.30 },
      { id: 'gc_2', title: 'ضریب منطقه‌ای پروژه', factor: 1.04 },
      { id: 'gc_3', title: 'ضریب پیشنهادی پیمانکار (پلوس ۵ درصد)', factor: 1.05 }
    ],
    calendarConfig: {
      workingDays: ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'],
      dailyWorkHours: 8
    },
    scheduleActivities: cbsMapping.map(item => ({
      activityId: item.activityId || item.cbsCode,
      wbsCode: item.wbsCode || item.cbsCode,
      name: item.description || item.cbsCode,
      activityType: 'NORMAL' as const,
      durationDays: item.durationDays || 30,
      startDate: item.baselineStartDate || '1404/01/20',
      endDate: item.baselineEndDate || '1405/03/25',
      predecessors: item.predecessorCodes || '',
      weightFactor: item.weightPercent,
      linkedContractCode: item.cbsCode
    }))
  };

  // 10. CBS Tree Nodes (hamyar_cbs_nodes)
  const physicalProgress = Number(
    cbsMapping.reduce((sum, item) => sum + ((item.actualProgress || 0) * item.weightPercent) / 100, 0).toFixed(1)
  );

  const sampleCbsNodes = [
    {
      id: `cbs_root_${projectId}`,
      projectId,
      parentId: null,
      code: 'CBS-00',
      title: sampleProject.title,
      level: 1,
      weightPercentage: 100,
      initialBudget: contractInitialAmount,
      revisedBudget: contractInitialAmount,
      actualCost: Math.round(contractInitialAmount * 0.225),
      earnedValue: Math.round(contractInitialAmount * (physicalProgress / 100)),
      linkedWbsId: 'WBS-00'
    },
    ...cbsMapping.map((item, idx) => ({
      id: `cbs_${projectId}_${idx}_${item.cbsCode}`,
      projectId,
      parentId: `cbs_root_${projectId}`,
      code: item.cbsCode,
      title: item.description || item.cbsCode,
      level: 2,
      weightPercentage: item.weightPercent,
      initialBudget: item.allocatedAmount,
      revisedBudget: item.allocatedAmount,
      actualCost: Math.round(item.allocatedAmount * ((item.actualProgress || 0) / 100)),
      earnedValue: Math.round(item.allocatedAmount * ((item.actualProgress || 0) / 100)),
      linkedWbsId: item.wbsCode || item.cbsCode,
      boqCodes: item.mappedBoqCodes || []
    }))
  ];

  // 11. Baseline Schedule Activities (hamyar_planning_activities)
  const samplePlanningActivities: PlanningActivity[] = cbsMapping.map((item, idx) => ({
    id: item.activityId || `act_${idx + 1}`,
    projectId,
    code: item.wbsCode || item.cbsCode,
    title: item.description || item.cbsCode,
    cbsNodeId: `cbs_${projectId}_${idx}_${item.cbsCode}`,
    weightPercent: item.weightPercent,
    financialWeightPercent: item.financialWeightPercent || item.weightPercent,
    discipline: 'CIVIL',
    disciplineTitle: 'ابنیه',
    mappedBoqCodes: item.mappedBoqCodes || [],
    baselineStartDate: item.baselineStartDate || '1404/01/20',
    baselineEndDate: item.baselineEndDate || '1405/03/25',
    durationDays: item.durationDays || 30,
    plannedProgress: wbsGroupDefs[idx]?.plannedProgress || 0,
    actualProgress: item.actualProgress || 0,
    isCriticalPath: Boolean(item.isCriticalPath),
    totalFloatDays: item.totalFloatDays || 0,
    freeFloatDays: item.freeFloatDays || 0,
    level: 2,
    status: (item.actualProgress || 0) >= 100
      ? 'COMPLETED'
      : (item.actualProgress || 0) > 0
      ? 'IN_PROGRESS'
      : 'NOT_STARTED',
    predecessorCodes: item.predecessorCodes || '',
    unit: item.unit,
    totalQuantity: item.quantity,
    unitPrice: item.unitPrice,
    allocatedAmount: item.allocatedAmount
  }));

  // 12. Organization-Project Access matrix (system_admin_access)
  const sampleAccess: OrgProjectAccess[] = [
    {
      id: 'acc_org_emp_1',
      orgId: 'org_employer_1',
      projectId,
      isActive: true
    },
    {
      id: 'acc_org_con_1',
      orgId: 'org_consultant_1',
      projectId,
      isActive: true
    },
    {
      id: 'acc_org_ctr_1',
      orgId: 'org_contractor_1',
      projectId,
      isActive: true
    }
  ];

  return {
    nowMs,
    projectId,
    contractId,
    priceListId,
    sampleOrgs,
    samplePersonnel,
    sampleUsers,
    samplePriceList,
    sampleProject,
    sampleCbsContract,
    sampleCbsNodes,
    sampleEstimates,
    samplePlanningActivities,
    sampleAccess
  };
}

export function ensureSampleFehrestBahaTestDataSeeded(): void {
  if (typeof window === 'undefined') return;

  try {
    const payload = buildSampleFehrestBahaPayload();

    const mergeById = <T extends { id: string }>(storageKey: string, itemsToSeed: T[]): T[] => {
      let existing: T[] = [];
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) existing = parsed;
        }
      } catch {
        existing = [];
      }

      const map = new Map<string, T>();
      existing.forEach(item => {
        if (item && item.id) map.set(item.id, item);
      });
      itemsToSeed.forEach(item => {
        map.set(item.id, item);
      });
      const merged = Array.from(map.values());
      localStorage.setItem(storageKey, JSON.stringify(merged));
      GlobalCacheService.invalidate(storageKey);
      return merged;
    };

    const alreadySeeded = localStorage.getItem(SAMPLE_SEED_FLAG) === 'true';
    const existingOrgsRaw = localStorage.getItem('system_admin_organizations');
    const hasSeededOrg = existingOrgsRaw ? existingOrgsRaw.includes('org_employer_1') : false;
    const existingProjectsRaw = localStorage.getItem('hamyar_projects');
    const hasSeededProject = existingProjectsRaw ? existingProjectsRaw.includes(payload.projectId) : false;

    if (alreadySeeded && hasSeededOrg && hasSeededProject) {
      return;
    }

    // 1. Organizations
    mergeById('system_admin_organizations', payload.sampleOrgs);

    // 2. HR Personnel
    mergeById('hamyar_hr_personnel', payload.samplePersonnel);

    // 3. System Users (keep admin + merge the 3 PM users)
    const currentUsers = SystemAdminService.getUsers();
    const userMap = new Map<string, SystemUser>();
    currentUsers.forEach(u => userMap.set(u.id, u));
    payload.sampleUsers.forEach(u => userMap.set(u.id, u));
    const sysAdmin = Array.from(userMap.values()).find(u => u.role === 'SYSTEM_ADMIN');
    if (sysAdmin) {
      const pIds = new Set(sysAdmin.projectIds || []);
      pIds.add(payload.projectId);
      sysAdmin.projectIds = Array.from(pIds);
      userMap.set(sysAdmin.id, sysAdmin);
    }
    const mergedUsers = Array.from(userMap.values());
    localStorage.setItem('system_admin_users', JSON.stringify(mergedUsers));
    GlobalCacheService.invalidate('system_admin_users');

    // 4. Org-Project Access
    mergeById('system_admin_access', payload.sampleAccess);

    // 5. Base Price List
    mergeById('hamyar_price_lists', [payload.samplePriceList]);

    // 6. Project & CbsContract & CBS Nodes & Estimates & Planning Activities
    mergeById('hamyar_projects', [payload.sampleProject]);
    mergeById('hamyar_cbs_contracts', [payload.sampleCbsContract]);
    mergeById('hamyar_cbs_nodes', payload.sampleCbsNodes);
    mergeById('hamyar_estimates', payload.sampleEstimates);
    mergeById('hamyar_planning_activities', payload.samplePlanningActivities);

    // 7. Planning V2 Store Sync
    try {
      PlanningV2Store.syncProjectWithContractAndExecution(payload.projectId);
    } catch {
      // ignore if store not ready
    }

    localStorage.setItem(SAMPLE_SEED_FLAG, 'true');
  } catch (err) {
    console.error('[SampleFehrestBahaSeed] Failed to seed sample test data:', err);
  }
}
