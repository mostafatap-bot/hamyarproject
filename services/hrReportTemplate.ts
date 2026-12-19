import { Personnel } from '../types';
import { Organization, SystemProject, SystemUser } from '../systemAdminTypes';
import {
  OfficialPrintOrientation,
  SYSTEM_REPORT_VERSION,
  buildOfficialReportCssRules,
  escapeHtml,
  formatFaNumber,
  renderFormalSignaturesMatrix,
  resolveAggregatedSignatories,
} from './officialReportTemplate';
import {
  calculatePersonnelCompleteness,
  getContractTypeLabel,
  getInsuranceTypeLabel,
  getCertificateCategoryLabel,
  getExpiryStatus,
  getPersonnelExpiryAlerts,
} from './hrService';

export type HrReportKind = 'DOSSIER' | 'ROSTER' | 'ANALYTICS_SUMMARY' | 'ID_CARDS';
export type HrScopeMode = 'ALL_SCOPE' | 'ACTIVE_FILTERS';

export interface HrReportConfig {
  kind: HrReportKind;
  orientation: OfficialPrintOrientation;
  scopeMode: HrScopeMode;
  selectedPersonnelId?: string;
  includeContactAndNational: boolean;
  includeEducationAndProjects: boolean;
  includeExperienceAndSkills: boolean;
  includeAccountAndSignature: boolean;
  activeFiltersSummary?: string;
  scopeLabel?: string;
}

export interface HrReportParts {
  title: string;
  docCode: string;
  standaloneHtml: string;
  printableHtml: string;
  portalCss: string;
  bodyHtml: string;
}

export interface BuildHrReportParams {
  scopedList: Personnel[];
  allScopeList: Personnel[];
  organizations: Organization[];
  projects: SystemProject[];
  systemUsers: SystemUser[];
  config: HrReportConfig;
}

export const getEmploymentStatusLabel = (status?: string): string => {
  switch (status) {
    case 'ACTIVE':
      return 'شاغل (فعال)';
    case 'ON_LEAVE':
      return 'مرخصی / تعلیق';
    case 'TERMINATED':
      return 'قطع همکاری';
    default:
      return 'نامشخص';
  }
};

export const getDegreeLabel = (deg?: string): string => {
  switch (deg) {
    case 'BELOW_DIPLOMA':
      return 'زیر دیپلم';
    case 'DIPLOMA':
      return 'دیپلم';
    case 'ASSOCIATE':
      return 'کاردانی';
    case 'BACHELOR':
      return 'کارشناسی';
    case 'MASTER':
      return 'کارشناسی ارشد';
    case 'DOCTORATE':
      return 'دکتری تخصصی (PhD)';
    default:
      return 'ثبت نشده';
  }
};

export const getMaritalLabel = (status?: string): string => {
  if (status === 'MARRIED') return 'متأهل';
  if (status === 'SINGLE') return 'مجرد';
  return 'ثبت نشده';
};

export const getMilitaryLabel = (status?: string): string => {
  switch (status) {
    case 'COMPLETED':
      return 'کارت پایان خدمت';
    case 'PERMANENT_EXEMPTION':
      return 'معافیت دائم';
    case 'EDUCATIONAL_EXEMPTION':
      return 'معافیت تحصیلی';
    case 'MEDICAL_EXEMPTION':
      return 'معافیت پزشکی';
    case 'SUBJECT':
      return 'مشمول خدمت';
    case 'EXEMPT_FEMALE':
      return 'عدم شمولیت (بانوان)';
    default:
      return 'ثبت نشده';
  }
};

export const getSkillLevelLabel = (level?: string): string => {
  switch (level) {
    case 'EXPERT':
      return 'متخصص / ارشد';
    case 'ADVANCED':
      return 'پیشرفته';
    case 'INTERMEDIATE':
      return 'متوسط';
    default:
      return 'مقدماتی';
  }
};

export const resolvePersonnelProjectTitles = (
  p: Personnel,
  projects: SystemProject[],
): string[] => {
  const pids = (p.projectIds && p.projectIds.length > 0)
    ? p.projectIds.map(String)
    : (p.projectId ? [String(p.projectId)] : []);

  if (pids.length === 0) return [];
  return pids
    .map((id) => {
      const found = projects.find((pr) => String(pr.id) === id);
      return found ? found.name : undefined;
    })
    .filter((n): n is string => Boolean(n));
};

const getHrExtraCss = (prefix: string): string => `
  ${prefix} .hr-kpi-grid {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 4px;
    margin-bottom: 4px;
  }
  ${prefix} .hr-kpi-card {
    border: 1px solid #94a3b8;
    background: #f8fafc;
    padding: 3px 6px;
    text-align: center;
  }
  ${prefix} .hr-kpi-val {
    font-size: 9.5pt;
    font-weight: 800;
    color: #0f172a;
    font-variant-numeric: tabular-nums;
  }
  ${prefix} .hr-kpi-lbl {
    font-size: 6.7pt;
    color: #475569;
    font-weight: 600;
    margin-top: 1px;
  }
  ${prefix} .hr-dossier-hero {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    border: 1.3px solid #0f172a;
    background: #f8fafc;
    padding: 5px 8px;
    margin-bottom: 4px;
  }
  ${prefix} .hr-photo-box {
    width: 58px;
    height: 68px;
    border: 1.2px solid #334155;
    background: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    flex-shrink: 0;
  }
  ${prefix} .hr-photo-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  ${prefix} .hr-photo-fallback {
    font-size: 16pt;
    font-weight: 800;
    color: #334155;
  }
  ${prefix} .hr-sig-box {
    border: 1px solid #64748b;
    background: #ffffff;
    padding: 4px;
    min-height: 48px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
  }
  ${prefix} .hr-sig-img {
    max-height: 36px;
    max-width: 130px;
    object-fit: contain;
  }
  ${prefix} .hr-analytics-two-col {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 5px;
    margin-top: 4px;
  }
  ${prefix} .hr-signoff-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
    border: 1px solid #334155;
    border-top: none;
    padding: 4px;
    background: #ffffff;
  }
  ${prefix} .hr-signoff-cell {
    border: 1px dashed #94a3b8;
    padding: 4px;
    min-height: 54px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    text-align: center;
  }
  ${prefix} .hr-badge {
    display: inline-block;
    padding: 0.5px 4px;
    border: 1px solid #cbd5e1;
    background: #f1f5f9;
    font-size: 6.8pt;
    font-weight: 700;
    color: #0f172a;
    white-space: nowrap;
  }
  ${prefix} .hr-badge-active {
    background: #ecfdf5;
    border-color: #10b981;
    color: #065f46;
  }
  ${prefix} .hr-badge-leave {
    background: #fffbeb;
    border-color: #f59e0b;
    color: #92400e;
  }
  ${prefix} .hr-badge-terminated {
    background: #fef2f2;
    border-color: #ef4444;
    color: #991b1b;
  }
  ${prefix} .id-cards-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 6px;
    margin-top: 4px;
  }
  ${prefix} .id-cards-grid.landscape-cards {
    grid-template-columns: repeat(3, 1fr);
  }
  ${prefix} .id-card {
    border: 1.3px solid #0f172a;
    background: #ffffff;
    padding: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 165px;
    break-inside: avoid;
    page-break-inside: avoid;
    position: relative;
  }
  ${prefix} .id-card-header {
    background: #0f172a;
    color: #ffffff;
    padding: 4px 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  ${prefix} .id-card-org {
    font-size: 7.5pt;
    font-weight: 800;
    line-height: 1.25;
  }
  ${prefix} .id-card-sub {
    font-size: 6.2pt;
    color: #cbd5e1;
  }
  ${prefix} .id-card-logo {
    height: 20px;
    max-width: 48px;
    object-fit: contain;
    background: #ffffff;
    padding: 1px 3px;
    border-radius: 2px;
  }
  ${prefix} .id-card-body {
    padding: 5px 8px;
    display: flex;
    gap: 8px;
    align-items: flex-start;
    flex: 1;
  }
  ${prefix} .id-card-photo {
    width: 54px;
    height: 66px;
    border: 1px solid #475569;
    background: #f8fafc;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    flex-shrink: 0;
  }
  ${prefix} .id-card-info {
    flex: 1;
    min-width: 0;
    font-size: 7pt;
    line-height: 1.4;
  }
  ${prefix} .id-card-name {
    font-size: 8.8pt;
    font-weight: 800;
    color: #0f172a;
    margin-bottom: 1px;
  }
  ${prefix} .id-card-role {
    font-size: 7.2pt;
    font-weight: 700;
    color: #92400e;
    margin-bottom: 2px;
  }
  ${prefix} .id-card-footer {
    border-top: 1px dashed #94a3b8;
    background: #f8fafc;
    padding: 3px 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 6.4pt;
    color: #334155;
  }
`;

export const buildHrOfficialReportParts = (params: BuildHrReportParams): HrReportParts => {
  const { scopedList, allScopeList, organizations, projects, systemUsers, config } = params;
  const nowDate = new Date().toLocaleDateString('fa-IR');

  const activeList = config.scopeMode === 'ALL_SCOPE' ? allScopeList : scopedList;
  const targetPersonnel =
    activeList.find((p) => p.id === config.selectedPersonnelId) ||
    allScopeList.find((p) => p.id === config.selectedPersonnelId) ||
    activeList[0] ||
    allScopeList[0];

  let reportTitle = 'گزارش رسمی منابع انسانی و کارگزینی';
  let docPrefix = 'HR-REP';
  if (config.kind === 'DOSSIER') {
    reportTitle = `پرونده رسمی و شناسنامه جامع پرسنلی — ${targetPersonnel?.fullName || ''}`;
    docPrefix = `HR-DOS-${targetPersonnel?.personnelCode || '000'}`;
  } else if (config.kind === 'ROSTER') {
    reportTitle = 'فهرست رسمی و شناسنامه جامع پرسنل (کارگزینی و تشکیلات)';
    docPrefix = 'HR-ROSTER';
  } else if (config.kind === 'ANALYTICS_SUMMARY') {
    reportTitle = 'گزارش تحلیلی و آماری سرمایه انسانی، رده‌های شغلی و آمادگی سامانه';
    docPrefix = 'HR-STAT';
  } else if (config.kind === 'ID_CARDS') {
    reportTitle = 'کارت‌های شناسایی رسمی پرسنل و استقرار در کارگاه';
    docPrefix = 'HR-IDCARD';
  }

  const docCode = `${docPrefix}-${nowDate.replace(/\//g, '')}`;

  // Determine logos from involved organizations (max 3)
  const involvedOrgIds = Array.from(
    new Set(
      (config.kind === 'DOSSIER' && targetPersonnel
        ? [targetPersonnel.orgId]
        : activeList.map((p) => p.orgId)
      ).filter(Boolean),
    ),
  );
  const logoTags = involvedOrgIds
    .map((id) => organizations.find((o) => o.id === id))
    .filter((o): o is Organization => Boolean(o && o.logo))
    .slice(0, 3)
    .map((o) => `<img src="${o.logo}" alt="${escapeHtml(o.name)}" class="org-logo" />`)
    .join('');

  const defaultCrestSvg = `
    <svg width="24" height="24" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="1" y="1" width="30" height="30" rx="5" stroke="#0f172a" stroke-width="1.6" fill="#f8fafc"/>
      <path d="M9 9V23M23 9V23M9 16H23" stroke="#0f172a" stroke-width="2.2" stroke-linecap="round"/>
    </svg>
  `;

  const getOrgName = (orgId?: string) => {
    if (!orgId) return 'نامشخص';
    return organizations.find((o) => o.id === orgId)?.name || 'نامشخص';
  };

  const renderBadge = (status?: string) => {
    if (status === 'ACTIVE') return `<span class="hr-badge hr-badge-active">شاغل رسمی</span>`;
    if (status === 'ON_LEAVE') return `<span class="hr-badge hr-badge-leave">مرخصی / تعلیق</span>`;
    if (status === 'TERMINATED') return `<span class="hr-badge hr-badge-terminated">قطع همکاری</span>`;
    return `<span class="hr-badge">نامشخص</span>`;
  };

  const renderHeader = (subTitle: string, countLabel: string, scopeLabel: string) => `
    <table class="doc-header-table">
      <tbody>
        <tr>
          <td class="brand-cell">
            <div class="logos-row">${logoTags || defaultCrestSvg}</div>
            <div class="system-name">مدیریت منابع انسانی و تشکیلات پروژه</div>
          </td>
          <td class="title-cell">
            <h1 class="doc-main-title">${escapeHtml(reportTitle)}</h1>
            <div class="doc-sub-title">${escapeHtml(subTitle)}</div>
          </td>
          <td class="meta-cell">
            <table class="meta-inner-table">
              <tbody>
                <tr>
                  <td class="meta-lbl">کد مدرک</td>
                  <td class="meta-val mono-code">${escapeHtml(docCode)}</td>
                </tr>
                <tr>
                  <td class="meta-lbl">تاریخ صدور</td>
                  <td class="meta-val">${escapeHtml(nowDate)}</td>
                </tr>
                <tr>
                  <td class="meta-lbl">تعداد / وضعیت</td>
                  <td class="meta-val">${escapeHtml(countLabel)}</td>
                </tr>
                <tr>
                  <td class="meta-lbl">دامنه گزارش</td>
                  <td class="meta-val">${escapeHtml(scopeLabel)}</td>
                </tr>
              </tbody>
            </table>
          </td>
        </tr>
      </tbody>
    </table>
  `;

  const renderSignoffFooter = (_primaryOrgName?: string) => {
    const contractorOrg = organizations.find((o) => o.type === 'CONTRACTOR')?.name;
    const consultantOrg = organizations.find((o) => o.type === 'CONSULTANT')?.name;
    const employerOrg = organizations.find((o) => o.type === 'EMPLOYER')?.name;
    const pseudoProject = {
      ...(projects[0] || {}),
      contractorName: (projects[0] as any)?.contractorName || contractorOrg || 'سازمان پیمانکار',
      consultantName: (projects[0] as any)?.consultantName || consultantOrg || 'دستگاه نظارت',
      employerName: (projects[0] as any)?.employerName || employerOrg || 'دستگاه اجرایی',
    } as any;
    const sigs = resolveAggregatedSignatories([], pseudoProject, config.includeAccountAndSignature);
    return renderFormalSignaturesMatrix(sigs, pseudoProject);
  };

  let headerHtml = '';
  let bodyInnerHtml = '';
  let footerHtml = '';
  const scopeDesc =
    config.scopeMode === 'ACTIVE_FILTERS' && config.activeFiltersSummary
      ? `مطابق فیلتر فعال (${config.activeFiltersSummary})`
      : (config.scopeLabel || 'تمامی پرسنل محدوده مجاز');

  if (config.kind === 'DOSSIER') {
    if (!targetPersonnel) {
      headerHtml = renderHeader('شناسنامه جامع پرسنل', '۰ پرونده', scopeDesc);
      bodyInnerHtml = `<div class="empty-box">هیچ پرونده پرسنلی برای چاپ انتخاب نشده است.</div>`;
      footerHtml = renderSignoffFooter();
    } else {
      const orgName = getOrgName(targetPersonnel.orgId);
      const linkedUser = systemUsers.find(
        (u) => u.id === targetPersonnel.userId || u.personnelId === targetPersonnel.id,
      );
      const projNames = resolvePersonnelProjectTitles(targetPersonnel, projects);
      const completeness = calculatePersonnelCompleteness(targetPersonnel);

      headerHtml = renderHeader(
        `سازمان متبوع: ${orgName}`,
        `#${targetPersonnel.personnelCode} — تکمیل ${formatFaNumber(completeness.score)}٪`,
        'پرونده انفرادی',
      );
      footerHtml = renderSignoffFooter(orgName);

      bodyInnerHtml = `
        <div class="hr-dossier-hero keep-together">
          <div style="display:flex;align-items:center;gap:8px;">
            <div class="hr-photo-box">
              ${
                targetPersonnel.photo
                  ? `<img src="${targetPersonnel.photo}" alt="${escapeHtml(targetPersonnel.fullName)}" class="hr-photo-img" />`
                  : `<div class="hr-photo-fallback">${escapeHtml(targetPersonnel.firstName.slice(0, 1))}</div>`
              }
            </div>
            <div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span style="font-size:10.5pt;font-weight:800;color:#0f172a;">${escapeHtml(targetPersonnel.fullName)}</span>
                ${renderBadge(targetPersonnel.employmentStatus)}
              </div>
              <div style="font-size:8pt;font-weight:700;color:#92400e;margin-top:2px;">
                ${escapeHtml(targetPersonnel.jobLevel)}${targetPersonnel.jobTitle ? ` — ${escapeHtml(targetPersonnel.jobTitle)}` : ''}
                (${escapeHtml(targetPersonnel.department || 'عمومی')})
              </div>
              <div style="font-size:7.4pt;color:#475569;margin-top:2px;">
                سازمان: <strong>${escapeHtml(orgName)}</strong> |
                پروژه‌های تخصیصی: <strong>${projNames.length > 0 ? escapeHtml(projNames.join('، ')) : 'سطح سازمان / عمومی'}</strong>
              </div>
            </div>
          </div>

          <table class="meta-inner-table" style="width:195px;border:1px solid #cbd5e1;background:#ffffff;">
            <tbody>
              <tr>
                <td class="meta-lbl">کد پرسنلی</td>
                <td class="meta-val mono-code">#${escapeHtml(targetPersonnel.personnelCode)}</td>
              </tr>
              <tr>
                <td class="meta-lbl">تاریخ استخدام</td>
                <td class="meta-val">${escapeHtml(targetPersonnel.hireDate || '---')}</td>
              </tr>
              <tr>
                <td class="meta-lbl">تاریخ ثبت پرونده</td>
                <td class="meta-val">${escapeHtml(targetPersonnel.createdAt || '---')}</td>
              </tr>
              <tr>
                <td class="meta-lbl">درصد تکمیل</td>
                <td class="meta-val">${formatFaNumber(completeness.score)}٪</td>
              </tr>
            </tbody>
          </table>
        </div>

        ${
          config.includeContactAndNational
            ? `
          <section class="keep-together block-gap">
            <div class="section-bar">۱. مشخصات هویتی، شناسنامه‌ای و اطلاعات تماس</div>
            <table class="project-spec-table" style="margin-bottom:0;">
              <tbody>
                <tr>
                  <td class="spec-lbl">کد ملی</td>
                  <td class="spec-val mono-code">${escapeHtml(targetPersonnel.nationalCode || '---')}</td>
                  <td class="spec-lbl">شماره شناسنامه</td>
                  <td class="spec-val mono-code">${escapeHtml(targetPersonnel.birthCertificateNumber || '---')}</td>
                </tr>
                <tr>
                  <td class="spec-lbl">نام پدر</td>
                  <td class="spec-val">${escapeHtml(targetPersonnel.fatherName || '---')}</td>
                  <td class="spec-lbl">جنسیت / تأهل</td>
                  <td class="spec-val">${targetPersonnel.gender === 'female' ? 'زن' : 'مرد'} · ${escapeHtml(getMaritalLabel(targetPersonnel.maritalStatus))}</td>
                </tr>
                <tr>
                  <td class="spec-lbl">وضعیت نظام وظیفه</td>
                  <td class="spec-val">${escapeHtml(getMilitaryLabel(targetPersonnel.militaryStatus))}</td>
                  <td class="spec-lbl">شماره همراه</td>
                  <td class="spec-val mono-code" style="direction:ltr;text-align:right;">${escapeHtml(targetPersonnel.mobile || '---')}</td>
                </tr>
                <tr>
                  <td class="spec-lbl">پست الکترونیک</td>
                  <td class="spec-val mono-code" colspan="3" style="direction:ltr;text-align:right;">${escapeHtml(targetPersonnel.email || '---')}</td>
                </tr>
              </tbody>
            </table>
          </section>
        `
            : ''
        }

        ${
          config.includeEducationAndProjects
            ? `
          <section class="keep-together block-gap">
            <div class="section-bar">۲. سوابق تحصیلی، دانشگاهی و استقرار پروژه‌ای</div>
            <table class="project-spec-table" style="margin-bottom:0;">
              <tbody>
                <tr>
                  <td class="spec-lbl">آخرین مدرک</td>
                  <td class="spec-val">${escapeHtml(getDegreeLabel(targetPersonnel.educationDegree))}</td>
                  <td class="spec-lbl">رشته تحصیلی</td>
                  <td class="spec-val">${escapeHtml(targetPersonnel.fieldOfStudy || '---')}</td>
                </tr>
                <tr>
                  <td class="spec-lbl">دانشگاه / مؤسسه</td>
                  <td class="spec-val">${escapeHtml(targetPersonnel.university || '---')}</td>
                  <td class="spec-lbl">تاریخ فراغت از تحصیل</td>
                  <td class="spec-val mono-code">${escapeHtml(targetPersonnel.graduationDate || '---')}</td>
                </tr>
                <tr>
                  <td class="spec-lbl">پروژه‌های تخصیصی</td>
                  <td class="spec-val" colspan="3">${projNames.length > 0 ? escapeHtml(projNames.join('  |  ')) : 'تخصیص عمومی در سطح سازمان'}</td>
                </tr>
              </tbody>
            </table>
          </section>
        `
            : ''
        }

        ${
          config.includeExperienceAndSkills
            ? `
          <section class="keep-together block-gap">
            <div class="section-bar">۳. سوابق شغلی و تجارب کاری (${formatFaNumber((targetPersonnel.workExperiences || []).length)} مورد)</div>
            ${
              !targetPersonnel.workExperiences || targetPersonnel.workExperiences.length === 0
                ? `<div class="sub-note-bar">سابقه کاری پیشینی ثبت نشده است.</div>`
                : `
              <table class="formal-table">
                <thead>
                  <tr>
                    <th style="width:32px;">ردیف</th>
                    <th>سمت / عنوان شغلی</th>
                    <th>نام شرکت / کارفرما / پروژه</th>
                    <th style="width:125px;">دوره اشتغال</th>
                    <th>شرح وظایف و دستاوردها</th>
                  </tr>
                </thead>
                <tbody>
                  ${targetPersonnel.workExperiences
                    .map(
                      (exp, idx) => `
                    <tr>
                      <td class="center-cell">${formatFaNumber(idx + 1)}</td>
                      <td class="strong">${escapeHtml(exp.jobTitle || '---')}</td>
                      <td>${escapeHtml(exp.companyName || '---')}</td>
                      <td class="num-cell">${escapeHtml(exp.startDate || '---')} تا ${escapeHtml(exp.endDate || 'ادامه دارد')}</td>
                      <td class="desc-cell">${escapeHtml(exp.description || '---')}</td>
                    </tr>
                  `,
                    )
                    .join('')}
                </tbody>
              </table>
            `
            }
          </section>

          <section class="keep-together block-gap">
            <div class="section-bar">۴. مهارت‌ها، نرم‌افزارها و تخصص‌های حرفه‌ای (${formatFaNumber((targetPersonnel.skills || []).length)} مورد)</div>
            ${
              !targetPersonnel.skills || targetPersonnel.skills.length === 0
                ? `<div class="sub-note-bar">مهارت یا تخصصی ثبت نشده است.</div>`
                : `
              <table class="formal-table">
                <thead>
                  <tr>
                    <th style="width:32px;">ردیف</th>
                    <th>عنوان مهارت / تخصص</th>
                    <th style="width:110px;">سطح تسلط</th>
                    <th>توضیحات تکمیلی</th>
                  </tr>
                </thead>
                <tbody>
                  ${targetPersonnel.skills
                    .map(
                      (sk, idx) => `
                    <tr>
                      <td class="center-cell">${formatFaNumber(idx + 1)}</td>
                      <td class="strong">${escapeHtml(sk.title)}</td>
                      <td class="center-cell">${escapeHtml(getSkillLevelLabel(sk.level))}</td>
                      <td class="desc-cell">${escapeHtml(sk.description || '---')}</td>
                    </tr>
                  `,
                    )
                    .join('')}
                </tbody>
              </table>
            `
            }
          </section>
        `
            : ''
        }

        ${
          config.includeAccountAndSignature
            ? `
          <section class="keep-together block-gap">
            <div class="section-bar">۵. وضعیت قرارداد کار، بیمه و گواهینامه‌های تخصصی / ایمنی (${formatFaNumber((targetPersonnel.certificates || []).length)} گواهینامه)</div>
            <table class="project-spec-table" style="margin-bottom:2px;">
              <tbody>
                <tr>
                  <td class="spec-lbl">نوع و شماره قرارداد</td>
                  <td class="spec-val">${escapeHtml(getContractTypeLabel(targetPersonnel.contractType))}${targetPersonnel.contractNumber ? ` (${escapeHtml(targetPersonnel.contractNumber)})` : ''}</td>
                  <td class="spec-lbl">مدت قرارداد</td>
                  <td class="spec-val mono-code">${escapeHtml(targetPersonnel.contractStartDate || '---')} تا ${escapeHtml(targetPersonnel.contractType === 'PERMANENT' ? 'دائمی' : (targetPersonnel.contractEndDate || '---'))}</td>
                </tr>
                <tr>
                  <td class="spec-lbl">نوع و شماره بیمه</td>
                  <td class="spec-val">${escapeHtml(getInsuranceTypeLabel(targetPersonnel.insuranceType))}</td>
                  <td class="spec-lbl">شماره بیمه</td>
                  <td class="spec-val mono-code">${escapeHtml(targetPersonnel.insuranceNumber || '---')}</td>
                </tr>
              </tbody>
            </table>
            ${
              targetPersonnel.certificates && targetPersonnel.certificates.length > 0
                ? `
              <table class="formal-table compact-table">
                <thead>
                  <tr>
                    <th style="width:28px;">ردیف</th>
                    <th>عنوان گواهینامه / دوره</th>
                    <th>گروه</th>
                    <th>صادرکننده</th>
                    <th style="width:82px;">تاریخ انقضا</th>
                    <th style="width:100px;">وضعیت اعتبار</th>
                  </tr>
                </thead>
                <tbody>
                  ${targetPersonnel.certificates
                    .map(
                      (c, cIdx) => {
                        const cExp = getExpiryStatus(c.expiryDate, 30);
                        return `
                    <tr>
                      <td class="center-cell">${formatFaNumber(cIdx + 1)}</td>
                      <td class="strong">${escapeHtml(c.title)}</td>
                      <td>${escapeHtml(getCertificateCategoryLabel(c.category))}</td>
                      <td>${escapeHtml(c.issuer || '---')}</td>
                      <td class="center-cell mono-code">${escapeHtml(c.expiryDate || '---')}</td>
                      <td class="center-cell">${escapeHtml(cExp.label)}</td>
                    </tr>
                  `;
                      },
                    )
                    .join('')}
                </tbody>
              </table>
            `
                : `<div class="sub-note-bar">گواهینامه تخصصی یا ایمنی (HSE) ثبت نشده است.</div>`
            }
          </section>

          <section class="keep-together block-gap">
            <div class="section-bar">۶. وضعیت حساب کاربری و نمونه امضای رسمی پرسنل</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;border:1px solid #334155;border-top:none;padding:4px;background:#ffffff;">
              <div style="border:1px solid #cbd5e1;padding:4px 6px;font-size:7.3pt;line-height:1.45;">
                <div><strong>نام کاربری در سامانه:</strong> <span class="mono-code">${escapeHtml(linkedUser?.username || 'فاقد حساب کاربری')}</span></div>
                <div><strong>نقش و سطح دسترسی:</strong> ${linkedUser ? (linkedUser.role === 'ORG_ADMIN' ? 'مدیر ارشد سازمان' : linkedUser.role === 'ORG_MANAGER' ? 'سرپرست کارگاه' : 'کاربر عادی') : '---'}</div>
                <div><strong>وضعیت دسترسی حساب:</strong> ${linkedUser ? (linkedUser.isActive ? 'فعال' : 'غیرفعال / مسدود') : '---'}</div>
                ${targetPersonnel.notes ? `<div><strong>یادداشت کارگزینی:</strong> ${escapeHtml(targetPersonnel.notes)}</div>` : ''}
              </div>
              <div class="hr-sig-box">
                <div style="font-size:6.8pt;font-weight:700;color:#475569;margin-bottom:2px;">نمونه امضای الکترونیکی ثبت‌شده در سامانه</div>
                ${
                  targetPersonnel.signature
                    ? `<img src="${targetPersonnel.signature}" alt="امضا" class="hr-sig-img" />`
                    : `<div style="font-size:7.2pt;color:#94a3b8;">امضای الکترونیکی ثبت نشده است</div>`
                }
                <div style="font-size:6.5pt;color:#64748b;margin-top:2px;">
                  ${targetPersonnel.signatureDate ? `تاریخ ثبت امضا: ${escapeHtml(targetPersonnel.signatureDate)}` : ''}
                </div>
              </div>
            </div>
          </section>
        `
            : ''
        }
      `;
    }
  } else if (config.kind === 'ROSTER') {
    const activeCount = activeList.filter((p) => p.employmentStatus === 'ACTIVE').length;
    const withAccCount = activeList.filter((p) => Boolean(p.userId)).length;
    const withSigCount = activeList.filter((p) => Boolean(p.signature)).length;
    const avgScore =
      activeList.length > 0
        ? Math.round(
            activeList.reduce((acc, p) => acc + calculatePersonnelCompleteness(p).score, 0) /
              activeList.length,
          )
        : 0;

    headerHtml = renderHeader(
      'فهرست تطبیقی مشخصات هویتی، سمت سازمانی و آمادگی کارتابل پرسنل',
      `${formatFaNumber(activeList.length)} نفر`,
      scopeDesc,
    );
    footerHtml = renderSignoffFooter(involvedOrgIds.length === 1 ? getOrgName(involvedOrgIds[0]) : undefined);

    bodyInnerHtml = `
      <div class="hr-kpi-grid keep-together">
        <div class="hr-kpi-card">
          <div class="hr-kpi-val">${formatFaNumber(activeList.length)}</div>
          <div class="hr-kpi-lbl">تعداد کل پرسنل</div>
        </div>
        <div class="hr-kpi-card">
          <div class="hr-kpi-val">${formatFaNumber(activeCount)}</div>
          <div class="hr-kpi-lbl">شاغل فعال</div>
        </div>
        <div class="hr-kpi-card">
          <div class="hr-kpi-val">${formatFaNumber(withAccCount)}</div>
          <div class="hr-kpi-lbl">دارای حساب کاربری</div>
        </div>
        <div class="hr-kpi-card">
          <div class="hr-kpi-val">${formatFaNumber(withSigCount)}</div>
          <div class="hr-kpi-lbl">دارای امضای دیجیتال</div>
        </div>
        <div class="hr-kpi-card">
          <div class="hr-kpi-val">${formatFaNumber(avgScore)}٪</div>
          <div class="hr-kpi-lbl">میانگین تکمیل پرونده</div>
        </div>
      </div>

      ${
        activeList.length === 0
          ? `<div class="empty-box">هیچ پرسنلی در دامنه انتخاب‌شده یافت نشد.</div>`
          : `
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:28px;">ردیف</th>
              <th style="width:62px;">کد پرسنلی</th>
              <th>نام و نام خانوادگی</th>
              <th>سازمان متبوع</th>
              <th>سمت / عنوان شغلی</th>
              ${config.includeContactAndNational ? '<th>کد ملی و تماس</th>' : ''}
              ${config.includeEducationAndProjects ? '<th>تحصیلات و پروژه‌ها</th>' : ''}
              ${config.includeAccountAndSignature ? '<th style="width:88px;">وضعیت / حساب / امضا</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${activeList
              .map((p, idx) => {
                const orgName = getOrgName(p.orgId);
                const linkedUser = systemUsers.find((u) => u.id === p.userId || u.personnelId === p.id);
                const projTitles = resolvePersonnelProjectTitles(p, projects);
                return `
                  <tr>
                    <td class="center-cell">${formatFaNumber(idx + 1)}</td>
                    <td class="center-cell mono-code">#${escapeHtml(p.personnelCode)}</td>
                    <td class="desc-cell">
                      <span class="strong">${escapeHtml(p.fullName)}</span>
                      ${p.fatherName ? `<div class="row-subnote">فرزند: ${escapeHtml(p.fatherName)}</div>` : ''}
                    </td>
                    <td class="desc-cell">${escapeHtml(orgName)}</td>
                    <td class="desc-cell">
                      <span class="strong">${escapeHtml(p.jobLevel)}</span>
                      ${p.jobTitle ? `<div class="row-subnote">${escapeHtml(p.jobTitle)} · ${escapeHtml(p.department || 'عمومی')}</div>` : `<div class="row-subnote">${escapeHtml(p.department || 'عمومی')}</div>`}
                    </td>
                    ${
                      config.includeContactAndNational
                        ? `
                      <td class="desc-cell">
                        <div class="mono-code">${escapeHtml(p.nationalCode || '---')}</div>
                        <div class="row-subnote mono-code" style="direction:ltr;text-align:right;">${escapeHtml(p.mobile || '---')}</div>
                      </td>
                    `
                        : ''
                    }
                    ${
                      config.includeEducationAndProjects
                        ? `
                      <td class="desc-cell">
                        <div>${escapeHtml(getDegreeLabel(p.educationDegree))}${p.fieldOfStudy ? ` (${escapeHtml(p.fieldOfStudy)})` : ''}</div>
                        <div class="row-subnote">${projTitles.length > 0 ? escapeHtml(projTitles.join('، ')) : 'سطح سازمان'}</div>
                      </td>
                    `
                        : ''
                    }
                    ${
                      config.includeAccountAndSignature
                        ? `
                      <td class="center-cell">
                        <div>${renderBadge(p.employmentStatus)}</div>
                        <div class="row-subnote">${linkedUser ? escapeHtml(linkedUser.username) : 'فاقد حساب'} | ${p.signature ? 'دارای امضا' : 'بی‌امضا'}</div>
                      </td>
                    `
                        : ''
                    }
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      `
      }
    `;
  } else if (config.kind === 'ANALYTICS_SUMMARY') {
    const total = activeList.length || 1;
    const countMap = (items: string[]) => {
      const map = new Map<string, number>();
      items.forEach((key) => {
        const clean = (key || 'ثبت نشده').trim() || 'ثبت نشده';
        map.set(clean, (map.get(clean) || 0) + 1);
      });
      return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
    };

    const byJobLevel = countMap(activeList.map((p) => p.jobLevel || 'نامشخص'));
    const byDepartment = countMap(activeList.map((p) => p.department || 'عمومی'));
    const byDegree = countMap(activeList.map((p) => getDegreeLabel(p.educationDegree)));
    const byStatus = [
      ['شاغل (فعال)', activeList.filter((p) => p.employmentStatus === 'ACTIVE').length],
      ['مرخصی / تعلیق', activeList.filter((p) => p.employmentStatus === 'ON_LEAVE').length],
      ['قطع همکاری', activeList.filter((p) => p.employmentStatus === 'TERMINATED').length],
    ] as [string, number][];

    const renderDistTable = (title: string, rows: [string, number][]) => `
      <div class="keep-together">
        <div class="section-bar">${escapeHtml(title)}</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th>عنوان دسته</th>
              <th style="width:60px;">تعداد</th>
              <th style="width:65px;">سهم (٪)</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length === 0
                ? `<tr><td colspan="3" class="center-cell">داده‌ای ثبت نشده است</td></tr>`
                : rows
                    .map(
                      ([k, c]) => `
                <tr>
                  <td class="desc-cell strong">${escapeHtml(k)}</td>
                  <td class="num-cell">${formatFaNumber(c)}</td>
                  <td class="num-cell">${formatFaNumber(Math.round((c / total) * 100))}٪</td>
                </tr>
              `,
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    `;

    const hasPhoto = activeList.filter((p) => Boolean(p.photo)).length;
    const hasNatCode = activeList.filter((p) => Boolean(p.nationalCode?.trim())).length;
    const hasSig = activeList.filter((p) => Boolean(p.signature)).length;
    const hasAccount = activeList.filter((p) => Boolean(p.userId)).length;
    const hasExp = activeList.filter((p) => (p.workExperiences?.length || 0) > 0).length;

    headerHtml = renderHeader(
      'تحلیل آماری ترکیب نیروی انسانی، مدارک تحصیلی و تکمیل پرونده‌های دیجیتال',
      `${formatFaNumber(activeList.length)} پرونده`,
      scopeDesc,
    );
    footerHtml = renderSignoffFooter(involvedOrgIds.length === 1 ? getOrgName(involvedOrgIds[0]) : undefined);

    bodyInnerHtml = `
      <div class="hr-kpi-grid keep-together">
        <div class="hr-kpi-card">
          <div class="hr-kpi-val">${formatFaNumber(activeList.length)}</div>
          <div class="hr-kpi-lbl">کل نیروی انسانی</div>
        </div>
        <div class="hr-kpi-card">
          <div class="hr-kpi-val">${formatFaNumber(hasPhoto)}</div>
          <div class="hr-kpi-lbl">دارای عکس پرسنلی</div>
        </div>
        <div class="hr-kpi-card">
          <div class="hr-kpi-val">${formatFaNumber(hasNatCode)}</div>
          <div class="hr-kpi-lbl">دارای کد ملی</div>
        </div>
        <div class="hr-kpi-card">
          <div class="hr-kpi-val">${formatFaNumber(hasSig)}</div>
          <div class="hr-kpi-lbl">دارای امضای دیجیتال</div>
        </div>
        <div class="hr-kpi-card">
          <div class="hr-kpi-val">${formatFaNumber(hasAccount)}</div>
          <div class="hr-kpi-lbl">متصل به کارتابل</div>
        </div>
      </div>

      <div class="hr-analytics-two-col">
        ${renderDistTable('۱. توزیع بر اساس رده و سمت سازمانی', byJobLevel)}
        ${renderDistTable('۲. توزیع بر اساس واحد / دپارتمان', byDepartment)}
        ${renderDistTable('۳. ترکیب مدارک تحصیلی', byDegree)}
        ${renderDistTable('۴. وضعیت اشتغال و همکاری', byStatus)}
      </div>

      <section class="keep-together block-gap">
        <div class="section-bar">۵. شاخص ممیزی و آمادگی پرونده‌های دیجیتال کارگزینی</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th>شاخص کیفی پرونده</th>
              <th>تعداد پرونده واجد شرایط</th>
              <th>نرخ پوشش (٪)</th>
              <th>وضعیت کلی</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="desc-cell strong">ثبت تصویر پرسنلی استاندارد (قابل چاپ روی کارت)</td>
              <td class="num-cell">${formatFaNumber(hasPhoto)} از ${formatFaNumber(activeList.length)}</td>
              <td class="num-cell">${formatFaNumber(Math.round((hasPhoto / total) * 100))}٪</td>
              <td class="center-cell">${hasPhoto === activeList.length ? 'کامل' : 'نیازمند تکمیل'}</td>
            </tr>
            <tr>
              <td class="desc-cell strong">ثبت و صحت‌سنجی کد ملی ۱۰ رقمی</td>
              <td class="num-cell">${formatFaNumber(hasNatCode)} از ${formatFaNumber(activeList.length)}</td>
              <td class="num-cell">${formatFaNumber(Math.round((hasNatCode / total) * 100))}٪</td>
              <td class="center-cell">${hasNatCode === activeList.length ? 'کامل' : 'نیازمند تکمیل'}</td>
            </tr>
            <tr>
              <td class="desc-cell strong">امضای الکترونیکی معتبر برای اسناد فنی و مالی</td>
              <td class="num-cell">${formatFaNumber(hasSig)} از ${formatFaNumber(activeList.length)}</td>
              <td class="num-cell">${formatFaNumber(Math.round((hasSig / total) * 100))}٪</td>
              <td class="center-cell">${hasSig === activeList.length ? 'کامل' : 'نیازمند تکمیل'}</td>
            </tr>
            <tr>
              <td class="desc-cell strong">اتصال به حساب کاربری فعال سامانه</td>
              <td class="num-cell">${formatFaNumber(hasAccount)} از ${formatFaNumber(activeList.length)}</td>
              <td class="num-cell">${formatFaNumber(Math.round((hasAccount / total) * 100))}٪</td>
              <td class="center-cell">${hasAccount === activeList.length ? 'کامل' : 'در جریان'}</td>
            </tr>
            <tr>
              <td class="desc-cell strong">ثبت سوابق کاری و تجارب حرفه‌ای</td>
              <td class="num-cell">${formatFaNumber(hasExp)} از ${formatFaNumber(activeList.length)}</td>
              <td class="num-cell">${formatFaNumber(Math.round((hasExp / total) * 100))}٪</td>
              <td class="center-cell">${hasExp === activeList.length ? 'کامل' : 'قابل ارتقا'}</td>
            </tr>
          </tbody>
        </table>
      </section>
    `;
  } else if (config.kind === 'ID_CARDS') {
    headerHtml = renderHeader(
      'چاپ کارت شناسایی استاندارد کارگاهی و پرسنلی (قطع آماده برش)',
      `${formatFaNumber(activeList.length)} کارت`,
      scopeDesc,
    );
    footerHtml = renderSignoffFooter(involvedOrgIds.length === 1 ? getOrgName(involvedOrgIds[0]) : undefined);

    bodyInnerHtml = `
      ${
        activeList.length === 0
          ? `<div class="empty-box">هیچ پرسنلی در دامنه انتخاب‌شده برای صدور کارت یافت نشد.</div>`
          : `
        <div class="id-cards-grid ${config.orientation === 'landscape' ? 'landscape-cards' : ''}">
          ${activeList
            .map((p) => {
              const org = organizations.find((o) => o.id === p.orgId);
              const projTitles = resolvePersonnelProjectTitles(p, projects);
              return `
                <div class="id-card">
                  <div class="id-card-header">
                    <div>
                      <div class="id-card-org">${escapeHtml(org?.name || 'سازمان متبوع')}</div>
                      <div class="id-card-sub">کارت تردد و شناسایی رسمی پروژه</div>
                    </div>
                    ${org?.logo ? `<img src="${org.logo}" alt="${escapeHtml(org.name)}" class="id-card-logo" />` : ''}
                  </div>
                  <div class="id-card-body">
                    <div class="id-card-photo">
                      ${
                        p.photo
                          ? `<img src="${p.photo}" alt="${escapeHtml(p.fullName)}" class="hr-photo-img" />`
                          : `<div class="hr-photo-fallback" style="font-size:14pt;">${escapeHtml(p.firstName.slice(0, 1))}</div>`
                      }
                    </div>
                    <div class="id-card-info">
                      <div class="id-card-name">${escapeHtml(p.fullName)}</div>
                      <div class="id-card-role">${escapeHtml(p.jobLevel)}${p.jobTitle ? ` — ${escapeHtml(p.jobTitle)}` : ''}</div>
                      <div><strong>کد پرسنلی:</strong> <span class="mono-code">#${escapeHtml(p.personnelCode)}</span></div>
                      <div><strong>واحد سازمانی:</strong> ${escapeHtml(p.department || 'عمومی')}</div>
                      ${p.nationalCode ? `<div><strong>کد ملی:</strong> <span class="mono-code">${escapeHtml(p.nationalCode)}</span></div>` : ''}
                      <div><strong>پروژه:</strong> ${projTitles.length > 0 ? escapeHtml(projTitles.slice(0, 2).join('، ')) : 'همه پروژه‌های سازمان'}</div>
                    </div>
                  </div>
                  <div class="id-card-footer">
                    <span>استخدام: ${escapeHtml(p.hireDate || '---')}</span>
                    <span>وضعیت: ${escapeHtml(getEmploymentStatusLabel(p.employmentStatus))}</span>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `
      }
    `;
  }

  const buildShell = (_prefix: string) => `
    <div class="sheet-container">
      <div class="report-body-flow">
        <table class="official-page-shell-table">
          <thead class="official-page-thead">
            <tr>
              <td class="official-page-shell-cell">
                ${headerHtml}
              </td>
            </tr>
          </thead>
          <tbody class="official-page-tbody">
            <tr>
              <td class="official-page-shell-cell">
                ${bodyInnerHtml}
              </td>
            </tr>
          </tbody>
          <tfoot class="official-page-tfoot">
            <tr>
              <td class="official-page-shell-cell">
                ${footerHtml}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  `;

  const portalCss = `
    @media screen {
      #hamyar-official-print-root { display: none !important; }
    }
    @media print {
      html, html.dark, body, html.dark body, body.dark {
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        overflow: visible !important;
        background: #ffffff !important;
        background-color: #ffffff !important;
        background-image: none !important;
        color: #0f172a !important;
        margin: 0 !important;
        padding: 0 !important;
      }
      body > *:not(#hamyar-official-print-root) {
        display: none !important;
      }
      #hamyar-official-print-root {
        display: block !important;
        position: static !important;
        width: 100% !important;
        height: auto !important;
        max-height: none !important;
        overflow: visible !important;
        background: #ffffff !important;
        color: #0f172a !important;
      }
    }
    ${buildOfficialReportCssRules(config.orientation, docCode, '#hamyar-official-print-root')}
    ${getHrExtraCss('#hamyar-official-print-root')}
  `;

  const standaloneCss = `
    ${buildOfficialReportCssRules(config.orientation, docCode, '')}
    ${getHrExtraCss('')}
  `;

  const standaloneHtml = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(reportTitle)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>${standaloneCss}</style>
</head>
<body>
  ${buildShell('')}
</body>
</html>`;

  const printableHtml = standaloneHtml;

  return {
    title: reportTitle,
    docCode,
    standaloneHtml,
    printableHtml,
    portalCss,
    bodyHtml: buildShell('#hamyar-official-print-root'),
  };
};

const escapeCsvCell = (val: unknown): string => {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
};

export const exportPersonnelCsv = (
  personnelList: Personnel[],
  organizations: Organization[],
  projects: SystemProject[],
  systemUsers: SystemUser[],
  scopeLabel = 'HR_Personnel',
): void => {
  const headers = [
    'ردیف',
    'کد پرسنلی',
    'نام و نام خانوادگی',
    'نام پدر',
    'کد ملی',
    'شماره شناسنامه',
    'جنسیت',
    'تأهل',
    'وضعیت نظام وظیفه',
    'سازمان متبوع',
    'واحد / دپارتمان',
    'رده / سمت سازمانی',
    'عنوان شغلی',
    'پروژه‌های تخصیصی',
    'مدرک تحصیلی',
    'رشته تحصیلی',
    'دانشگاه',
    'تاریخ استخدام',
    'وضعیت اشتغال',
    'شماره همراه',
    'پست الکترونیک',
    'حساب کاربری',
    'امضای دیجیتال',
    'تعداد سوابق کاری',
    'تعداد مهارت‌ها',
    'نوع قرارداد',
    'شماره قرارداد',
    'پایان قرارداد',
    'وضعیت بیمه',
    'شماره بیمه',
    'تعداد گواهینامه',
    'تعداد مدارک پیوست',
    'وضعیت هشدار انقضا',
    'درصد تکمیل پرونده',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];

  personnelList.forEach((p, idx) => {
    const orgName = organizations.find((o) => o.id === p.orgId)?.name || 'نامشخص';
    const projTitles = resolvePersonnelProjectTitles(p, projects);
    const linkedUser = systemUsers.find((u) => u.id === p.userId || u.personnelId === p.id);
    const comp = calculatePersonnelCompleteness(p);
    const alerts = getPersonnelExpiryAlerts(p, 30);

    lines.push(
      [
        idx + 1,
        p.personnelCode,
        p.fullName,
        p.fatherName || '',
        p.nationalCode || '',
        p.birthCertificateNumber || '',
        p.gender === 'female' ? 'زن' : 'مرد',
        getMaritalLabel(p.maritalStatus),
        getMilitaryLabel(p.militaryStatus),
        orgName,
        p.department || 'عمومی',
        p.jobLevel,
        p.jobTitle || '',
        projTitles.length > 0 ? projTitles.join(' | ') : 'سطح سازمان',
        getDegreeLabel(p.educationDegree),
        p.fieldOfStudy || '',
        p.university || '',
        p.hireDate || '',
        getEmploymentStatusLabel(p.employmentStatus),
        p.mobile || '',
        p.email || '',
        linkedUser ? linkedUser.username : 'فاقد حساب',
        p.signature ? 'دارد' : 'ندارد',
        p.workExperiences?.length || 0,
        p.skills?.length || 0,
        getContractTypeLabel(p.contractType),
        p.contractNumber || '',
        p.contractType === 'PERMANENT' ? 'دائمی' : (p.contractEndDate || ''),
        getInsuranceTypeLabel(p.insuranceType),
        p.insuranceNumber || '',
        p.certificates?.length || 0,
        p.attachments?.length || 0,
        alerts.length > 0 ? alerts.map((a) => `${a.itemTitle}: ${a.label}`).join(' | ') : 'بدون هشدار',
        `${comp.score}%`,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  });

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeLabel = scopeLabel.replace(/[^\w\u0600-\u06FF-]+/g, '_');
  link.href = url;
  link.download = `HR_Personnel_${safeLabel}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
