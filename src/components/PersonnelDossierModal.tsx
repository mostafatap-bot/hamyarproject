import React, { useMemo, useState } from 'react';
import {
  X,
  Printer,
  User,
  Briefcase,
  GraduationCap,
  Award,
  FileText,
  Phone,
  Mail,
  ShieldCheck,
  PenTool,
  Sparkles,
  UserPlus,
  AlertCircle,
  ShieldAlert,
  Paperclip,
  Download,
  Eye,
  History,
  FileCheck,
} from 'lucide-react';
import { Personnel, PersonnelAttachment } from '../../types';
import { Organization, SystemProject, SystemUser } from '../../systemAdminTypes';
import {
  calculatePersonnelCompleteness,
  getContractTypeLabel,
  getInsuranceTypeLabel,
  getCertificateCategoryLabel,
  getAttachmentCategoryLabel,
  getExpiryStatus,
} from '../../services/hrService';
import {
  buildHrOfficialReportParts,
  resolvePersonnelProjectTitles,
} from '../../services/hrReportTemplate';
import { triggerSynchronousPortalPrint } from '../../services/officialReportTemplate';

interface PersonnelDossierModalProps {
  isOpen: boolean;
  onClose: () => void;
  personnel: Personnel | null;
  organization?: Organization;
  organizations?: Organization[];
  projects?: SystemProject[];
  systemUsers?: SystemUser[];
  onEdit?: (p: Personnel) => void;
  onCreateUserAccount?: (p: Personnel) => void;
  canEdit?: boolean;
}

export const PersonnelDossierModal: React.FC<PersonnelDossierModalProps> = ({
  isOpen,
  onClose,
  personnel,
  organization,
  organizations = [],
  projects = [],
  systemUsers = [],
  onEdit,
  onCreateUserAccount,
  canEdit = false,
}) => {
  const [previewAttachment, setPreviewAttachment] = useState<PersonnelAttachment | null>(null);

  const completeness = useMemo(
    () => (personnel ? calculatePersonnelCompleteness(personnel) : { score: 0, missing: [] }),
    [personnel],
  );

  const projectNames = useMemo(
    () => (personnel ? resolvePersonnelProjectTitles(personnel, projects) : []),
    [personnel, projects],
  );

  const linkedUser = useMemo(() => {
    if (!personnel) return undefined;
    return systemUsers.find((u) => u.id === personnel.userId || u.personnelId === personnel.id);
  }, [personnel, systemUsers]);

  if (!isOpen || !personnel) return null;

  const contractExpiry =
    personnel.contractType !== 'PERMANENT' && personnel.contractEndDate
      ? getExpiryStatus(personnel.contractEndDate, 30)
      : null;

  const handlePrint = () => {
    const orgList = organization
      ? [organization, ...organizations.filter((o) => o.id !== organization.id)]
      : organizations;

    const parts = buildHrOfficialReportParts({
      scopedList: [personnel],
      allScopeList: [personnel],
      organizations: orgList,
      projects,
      systemUsers,
      config: {
        kind: 'DOSSIER',
        orientation: 'portrait',
        scopeMode: 'ALL_SCOPE',
        selectedPersonnelId: personnel.id,
        includeContactAndNational: true,
        includeEducationAndProjects: true,
        includeExperienceAndSkills: true,
        includeAccountAndSignature: true,
        scopeLabel: organization?.name || 'پرونده انفرادی',
      },
    });
    triggerSynchronousPortalPrint(parts.portalCss, parts.bodyHtml, parts.title, parts.standaloneHtml, parts.docCode);
  };

  const getMaritalStatusLabel = (status?: string) => {
    if (status === 'MARRIED') return 'متأهل';
    if (status === 'SINGLE') return 'مجرد';
    return 'ثبت نشده';
  };

  const getMilitaryStatusLabel = (status?: string) => {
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

  const getDegreeLabel = (deg?: string) => {
    switch (deg) {
      case 'BELOW_DIPLOMA':
        return 'زیر دیپلم';
      case 'DIPLOMA':
        return 'دیپلم';
      case 'ASSOCIATE':
        return 'کاردانی (فوق دیپلم)';
      case 'BACHELOR':
        return 'کارشناسی (لیسانس)';
      case 'MASTER':
        return 'کارشناسی ارشد (فوق لیسانس)';
      case 'DOCTORATE':
        return 'دکتری تخصصی (PhD)';
      default:
        return 'ثبت نشده';
    }
  };

  const getSkillLevelBadge = (level: string) => {
    switch (level) {
      case 'EXPERT':
        return (
          <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300 whitespace-nowrap">
            متخصص / ارشد
          </span>
        );
      case 'ADVANCED':
        return (
          <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 whitespace-nowrap">
            پیشرفته
          </span>
        );
      case 'INTERMEDIATE':
        return (
          <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 whitespace-nowrap">
            متوسط
          </span>
        );
      case 'BEGINNER':
      default:
        return (
          <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-stone-100 text-stone-700 dark:bg-slate-800 dark:text-slate-300 whitespace-nowrap">
            مقدماتی
          </span>
        );
    }
  };

  return (
    <div
      className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4 overflow-y-auto"
      dir="rtl"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-4xl shadow-2xl animate-scaleIn max-h-[92vh] flex flex-col border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Modal Header */}
        <div className="flex flex-wrap justify-between items-center gap-3 px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/50 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-2xl shrink-0">
              <FileText size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-black text-stone-800 dark:text-slate-100 truncate">
                شناسنامه جامع و پرونده پرسنلی
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-slate-400 font-mono tabular-nums truncate">
                کد پرسنلی: #{personnel.personnelCode} | سازمان: {organization?.name || '---'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {!personnel.userId && personnel.employmentStatus === 'ACTIVE' && onCreateUserAccount && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onCreateUserAccount(personnel);
                }}
                className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserPlus size={15} />
                <span>ساخت حساب کاربری</span>
              </button>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-stone-100 text-stone-700 dark:text-slate-200 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-all whitespace-nowrap shrink-0 cursor-pointer"
              title="چاپ رسمی A4 پرونده پرسنلی"
            >
              <Printer size={15} />
              <span>چاپ رسمی پرونده</span>
            </button>
            {canEdit && onEdit && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(personnel);
                }}
                className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>ویرایش مشخصات</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 rounded-xl transition-all shrink-0 cursor-pointer"
              title="بستن"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 md:p-8 space-y-6 overflow-y-auto">
          {/* Completeness Bar */}
          <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="text-xs font-black text-stone-800 dark:text-slate-100 whitespace-nowrap">
                شاخص تکمیل پرونده:
                <span className="mr-1.5 font-mono tabular-nums text-amber-600 dark:text-amber-400">
                  {completeness.score.toLocaleString('fa-IR')}٪
                </span>
              </div>
              <div className="w-32 h-2 rounded-full bg-stone-200 dark:bg-slate-700 overflow-hidden shrink-0">
                <div
                  className={`h-full rounded-full transition-all ${
                    completeness.score >= 85
                      ? 'bg-emerald-500'
                      : completeness.score >= 55
                        ? 'bg-amber-500'
                        : 'bg-red-500'
                  }`}
                  style={{ width: `${completeness.score}%` }}
                />
              </div>
            </div>
            {completeness.missing.length > 0 ? (
              <div className="text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1.5 flex-wrap">
                <AlertCircle size={13} className="shrink-0" />
                <span>موارد ناقص: {completeness.missing.join('، ')}</span>
              </div>
            ) : (
              <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                <ShieldCheck size={14} />
                <span>پرونده کامل و آماده استفاده در تمامی گردش‌کارها است</span>
              </div>
            )}
          </div>

          {/* Official Dossier Hero */}
          <div className="border-b-2 border-stone-800 dark:border-slate-700 pb-5 flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4 text-right">
              {personnel.photo ? (
                <img
                  src={personnel.photo}
                  alt={personnel.fullName}
                  className="w-24 h-24 rounded-3xl object-cover shadow-md border-2 border-white dark:border-slate-700 shrink-0"
                />
              ) : (
                <div
                  className={`w-24 h-24 rounded-3xl flex items-center justify-center font-black text-2xl shadow-md border-2 border-white dark:border-slate-700 shrink-0 ${
                    personnel.gender === 'female'
                      ? 'bg-purple-600 text-white'
                      : 'bg-stone-900 text-amber-400'
                  }`}
                >
                  {personnel.firstName.slice(0, 1)}
                </div>
              )}
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-xl md:text-2xl font-black text-stone-900 dark:text-white">
                    {personnel.fullName}
                  </h1>
                  {personnel.employmentStatus === 'ACTIVE' && (
                    <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      شاغل رسمی
                    </span>
                  )}
                  {personnel.employmentStatus === 'ON_LEAVE' && (
                    <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      مرخصی / تعلیق
                    </span>
                  )}
                  {personnel.employmentStatus === 'TERMINATED' && (
                    <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300">
                      قطع همکاری
                    </span>
                  )}
                </div>
                <div className="text-xs font-bold text-amber-700 dark:text-amber-400 mt-1">
                  {personnel.jobLevel} {personnel.jobTitle ? `— ${personnel.jobTitle}` : ''} (
                  {personnel.department || 'عمومی'})
                </div>
                <div className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                  {organization?.name ? `سازمان متبوع: ${organization.name}` : ''}
                </div>
                <div className="text-[11px] text-stone-600 dark:text-slate-300 mt-1">
                  پروژه‌های تخصیصی:{' '}
                  <span className="font-bold">
                    {projectNames.length > 0 ? projectNames.join('، ') : 'عمومی / سطح سازمان'}
                  </span>
                </div>
              </div>
            </div>

            <div className="text-left font-mono tabular-nums text-xs space-y-1 bg-stone-50 dark:bg-slate-800 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 min-w-[200px]">
              <div className="flex justify-between gap-4">
                <span className="text-stone-500">کد پرسنلی:</span>
                <span className="font-bold text-stone-800 dark:text-slate-100">
                  #{personnel.personnelCode}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-stone-500">کد ملی:</span>
                <span className="font-bold text-stone-800 dark:text-slate-100">
                  {personnel.nationalCode || '---'}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-stone-500">تاریخ استخدام:</span>
                <span className="font-bold text-stone-800 dark:text-slate-100">
                  {personnel.hireDate || '---'}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-stone-500">حساب کاربری:</span>
                <span className="font-bold text-stone-800 dark:text-slate-100">
                  {linkedUser ? linkedUser.username : 'فاقد حساب'}
                </span>
              </div>
            </div>
          </div>

          {/* Section 1: مشخصات فردی و شناسنامه‌ای */}
          <div className="space-y-3">
            <h3 className="text-xs font-black text-stone-800 dark:text-slate-200 flex items-center gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-800">
              <User size={15} className="text-amber-500" />
              <span>مشخصات هویتی و شناسنامه‌ای</span>
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 bg-stone-50/60 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 text-xs">
              <div>
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">نام پدر:</span>
                <span className="font-bold text-stone-800 dark:text-slate-100">
                  {personnel.fatherName || '---'}
                </span>
              </div>
              <div>
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">
                  شماره شناسنامه:
                </span>
                <span className="font-bold font-mono tabular-nums text-stone-800 dark:text-slate-100">
                  {personnel.birthCertificateNumber || '---'}
                </span>
              </div>
              <div>
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">جنسیت:</span>
                <span className="font-bold text-stone-800 dark:text-slate-100">
                  {personnel.gender === 'female' ? 'زن' : 'مرد'}
                </span>
              </div>
              <div>
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">
                  وضعیت تأهل:
                </span>
                <span className="font-bold text-stone-800 dark:text-slate-100">
                  {getMaritalStatusLabel(personnel.maritalStatus)}
                </span>
              </div>
              <div className="col-span-2 sm:col-span-3 md:col-span-4">
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">
                  وضعیت نظام وظیفه:
                </span>
                <span className="font-bold text-stone-800 dark:text-slate-100">
                  {getMilitaryStatusLabel(personnel.militaryStatus)}
                </span>
              </div>
            </div>
          </div>

          {/* Section 2: تحصیلات و دانشگاه */}
          <div className="space-y-3">
            <h3 className="text-xs font-black text-stone-800 dark:text-slate-200 flex items-center gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-800">
              <GraduationCap size={16} className="text-blue-500" />
              <span>سوابق تحصیلی و دانشگاهی</span>
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-blue-50/30 dark:bg-slate-800/40 p-4 rounded-2xl border border-blue-100 dark:border-slate-700/80 text-xs">
              <div>
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">
                  آخرین مدرک تحصیلی:
                </span>
                <span className="font-bold text-stone-800 dark:text-slate-100">
                  {getDegreeLabel(personnel.educationDegree)}
                </span>
              </div>
              <div>
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">
                  رشته تحصیلی:
                </span>
                <span className="font-bold text-stone-800 dark:text-slate-100">
                  {personnel.fieldOfStudy || '---'}
                </span>
              </div>
              <div>
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">
                  دانشگاه / مؤسسه:
                </span>
                <span className="font-bold text-stone-800 dark:text-slate-100">
                  {personnel.university || '---'}
                </span>
              </div>
              <div>
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">
                  تاریخ فارغ‌التحصیلی:
                </span>
                <span className="font-bold font-mono tabular-nums text-stone-800 dark:text-slate-100">
                  {personnel.graduationDate || '---'}
                </span>
              </div>
            </div>
          </div>

          {/* Section 3: سوابق کاری و تجارب شغلی */}
          <div className="space-y-3">
            <h3 className="text-xs font-black text-stone-800 dark:text-slate-200 flex items-center gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-800">
              <Briefcase size={15} className="text-emerald-500" />
              <span>سوابق کاری و تجارب حرفه‌ای</span>
            </h3>
            {!personnel.workExperiences || personnel.workExperiences.length === 0 ? (
              <div className="p-4 bg-stone-50 dark:bg-slate-800/40 rounded-2xl text-xs text-stone-400 text-center border border-slate-200/80 dark:border-slate-700">
                سوابق کاری ثبت نشده است.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-700">
                <table className="w-full text-right text-xs">
                  <thead className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300">
                    <tr>
                      <th className="p-3 font-bold w-12 text-center">#</th>
                      <th className="p-3 font-bold">سمت / شغل</th>
                      <th className="p-3 font-bold">نام شرکت / کارفرما / پروژه</th>
                      <th className="p-3 font-bold">دوره اشتغال</th>
                      <th className="p-3 font-bold">شرح وظایف و دستاوردها</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {personnel.workExperiences.map((exp, idx) => (
                      <tr key={exp.id || idx} className="hover:bg-stone-50/60 dark:hover:bg-slate-800/30">
                        <td className="p-3 text-center font-mono tabular-nums text-stone-400">
                          {idx + 1}
                        </td>
                        <td className="p-3 font-bold text-stone-800 dark:text-slate-100">
                          {exp.jobTitle}
                        </td>
                        <td className="p-3 text-stone-600 dark:text-slate-300">{exp.companyName}</td>
                        <td className="p-3 font-mono tabular-nums text-stone-500 text-[11px]">
                          {exp.startDate || '---'} تا {exp.endDate || 'در حال اشتغال'}
                        </td>
                        <td className="p-3 text-stone-600 dark:text-slate-400 text-[11px] leading-relaxed">
                          {exp.description || '---'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Section 4: مهارت‌ها و تخصص‌ها */}
          <div className="space-y-3">
            <h3 className="text-xs font-black text-stone-800 dark:text-slate-200 flex items-center gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-800">
              <Award size={15} className="text-indigo-500" />
              <span>مهارت‌ها، تخصص‌ها و گواهی‌ها</span>
            </h3>
            {!personnel.skills || personnel.skills.length === 0 ? (
              <div className="p-4 bg-stone-50 dark:bg-slate-800/40 rounded-2xl text-xs text-stone-400 text-center border border-slate-200/80 dark:border-slate-700">
                مهارت یا تخصصی ثبت نشده است.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {personnel.skills.map((sk, idx) => (
                  <div
                    key={sk.id || idx}
                    className="p-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-start justify-between gap-2"
                  >
                    <div>
                      <div className="font-bold text-xs text-stone-800 dark:text-slate-100 flex items-center gap-1.5">
                        <Sparkles size={13} className="text-amber-500 shrink-0" />
                        <span>{sk.title}</span>
                      </div>
                      {sk.description && (
                        <div className="text-[11px] text-stone-500 dark:text-slate-400 mt-1">
                          {sk.description}
                        </div>
                      )}
                    </div>
                    {getSkillLevelBadge(sk.level)}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section 4.5: قرارداد کار، بیمه و گواهینامه‌های تخصصی / HSE */}
          <div className="space-y-3">
            <h3 className="text-xs font-black text-stone-800 dark:text-slate-200 flex items-center gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-800">
              <FileCheck size={15} className="text-teal-600" />
              <span>وضعیت قرارداد، بیمه و گواهینامه‌های تخصصی / ایمنی (HSE)</span>
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 bg-teal-50/30 dark:bg-slate-800/40 p-4 rounded-2xl border border-teal-200/70 dark:border-slate-700/80 text-xs">
              <div>
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">نوع قرارداد:</span>
                <span className="font-bold text-stone-800 dark:text-slate-100">
                  {getContractTypeLabel(personnel.contractType)}
                </span>
              </div>
              <div>
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">شماره قرارداد:</span>
                <span className="font-bold font-mono tabular-nums text-stone-800 dark:text-slate-100">
                  {personnel.contractNumber || '---'}
                </span>
              </div>
              <div>
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">شروع قرارداد:</span>
                <span className="font-bold font-mono tabular-nums text-stone-800 dark:text-slate-100">
                  {personnel.contractStartDate || '---'}
                </span>
              </div>
              <div>
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">پایان قرارداد:</span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-bold font-mono tabular-nums text-stone-800 dark:text-slate-100">
                    {personnel.contractType === 'PERMANENT' ? 'دائمی' : personnel.contractEndDate || '---'}
                  </span>
                  {contractExpiry && contractExpiry.status !== 'UNKNOWN' && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-black ${
                        contractExpiry.status === 'EXPIRED'
                          ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                          : contractExpiry.status === 'EXPIRING_SOON'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      }`}
                    >
                      {contractExpiry.label}
                    </span>
                  )}
                </div>
              </div>
              <div>
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">وضعیت بیمه:</span>
                <span className="font-bold text-stone-800 dark:text-slate-100">
                  {getInsuranceTypeLabel(personnel.insuranceType)}
                </span>
              </div>
              <div>
                <span className="text-stone-400 dark:text-slate-500 block text-[11px]">شماره بیمه:</span>
                <span className="font-bold font-mono tabular-nums text-stone-800 dark:text-slate-100">
                  {personnel.insuranceNumber || '---'}
                </span>
              </div>
            </div>

            {personnel.certificates && personnel.certificates.length > 0 && (
              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-700">
                <table className="w-full text-right text-xs">
                  <thead className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300">
                    <tr>
                      <th className="p-2.5 font-bold">عنوان گواهینامه / دوره</th>
                      <th className="p-2.5 font-bold">گروه</th>
                      <th className="p-2.5 font-bold">مرجع صادرکننده</th>
                      <th className="p-2.5 font-bold">تاریخ صدور</th>
                      <th className="p-2.5 font-bold">تاریخ انقضا و اعتبار</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {personnel.certificates.map((cert, cIdx) => {
                      const cExp = getExpiryStatus(cert.expiryDate, 30);
                      return (
                        <tr key={cert.id || cIdx}>
                          <td className="p-2.5 font-bold text-stone-800 dark:text-slate-100">
                            {cert.title}
                            {cert.certificateNumber ? ` (${cert.certificateNumber})` : ''}
                          </td>
                          <td className="p-2.5 text-stone-600 dark:text-slate-300">
                            {getCertificateCategoryLabel(cert.category)}
                          </td>
                          <td className="p-2.5 text-stone-600 dark:text-slate-300">{cert.issuer || '---'}</td>
                          <td className="p-2.5 font-mono tabular-nums text-stone-500">{cert.issueDate || '---'}</td>
                          <td className="p-2.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono tabular-nums text-stone-700 dark:text-slate-200">
                                {cert.expiryDate || 'بدون انقضا'}
                              </span>
                              {cExp.status !== 'UNKNOWN' && (
                                <span
                                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                                    cExp.status === 'EXPIRED'
                                      ? 'bg-red-100 text-red-700'
                                      : cExp.status === 'EXPIRING_SOON'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-emerald-100 text-emerald-700'
                                  }`}
                                >
                                  {cExp.label}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Section 4.6: ضمائم و مدارک پرونده */}
          {personnel.attachments && personnel.attachments.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-xs font-black text-stone-800 dark:text-slate-200 flex items-center gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-800">
                <Paperclip size={15} className="text-blue-500" />
                <span>اسناد و مدارک پیوست‌شده ({personnel.attachments.length.toLocaleString('fa-IR')} فایل)</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                {personnel.attachments.map((att, aIdx) => (
                  <div
                    key={att.id || aIdx}
                    className="p-3 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-stone-800 dark:text-slate-100 truncate">{att.title}</div>
                      <div className="text-[10px] text-stone-400 truncate">
                        {getAttachmentCategoryLabel(att.category)} · {att.uploadDate}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewAttachment(att)}
                        className="p-1.5 rounded-lg bg-blue-500/10 text-blue-600 hover:bg-blue-500/20 cursor-pointer"
                        title="مشاهده پیش‌نمایش"
                      >
                        <Eye size={14} />
                      </button>
                      <a
                        href={att.dataUrl}
                        download={att.fileName}
                        className="p-1.5 rounded-lg bg-stone-200/70 dark:bg-slate-700 text-stone-700 dark:text-slate-200 hover:bg-stone-300"
                        title="دانلود فایل"
                      >
                        <Download size={14} />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Section 4.7: تاریخچه تغییرات سمت و انتساب */}
          {personnel.positionHistory && personnel.positionHistory.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-xs font-black text-stone-800 dark:text-slate-200 flex items-center gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-800">
                <History size={15} className="text-purple-500" />
                <span>تاریخچه تغییرات سمت، واحد و تمدید قرارداد</span>
              </h3>
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {personnel.positionHistory.map((h, hIdx) => (
                  <div
                    key={h.id || hIdx}
                    className="p-2.5 rounded-xl bg-stone-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="font-bold text-stone-700 dark:text-slate-200">{h.note || 'تغییر پرونده'}</span>
                    <span className="font-mono tabular-nums text-stone-400">
                      {h.date} {h.actorName ? `· ${h.actorName}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Section 5: اطلاعات تماس و امضای الکترونیکی رسمی */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            {/* Contact Details */}
            <div className="bg-stone-50 dark:bg-slate-800/50 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
              <h4 className="font-black text-stone-800 dark:text-slate-200 mb-2">اطلاعات ارتباطی</h4>
              <div className="flex items-center gap-2 text-stone-600 dark:text-slate-300">
                <Phone size={14} className="text-stone-400" />
                <span>شماره همراه:</span>
                <span className="font-bold font-mono tabular-nums dir-ltr">
                  {personnel.mobile || '---'}
                </span>
              </div>
              <div className="flex items-center gap-2 text-stone-600 dark:text-slate-300">
                <Mail size={14} className="text-stone-400" />
                <span>پست الکترونیک:</span>
                <span className="font-mono text-[11px]">{personnel.email || '---'}</span>
              </div>
              {personnel.notes && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-700 text-stone-500 text-[11px]">
                  <span className="font-bold block mb-1">یادداشت:</span>
                  {personnel.notes}
                </div>
              )}
            </div>

            {/* Official Electronic Signature Card (Light card surface ensures ink stays crisp in dark mode) */}
            <div className="bg-white p-4 rounded-2xl border-2 border-stone-300 dark:border-slate-700 flex flex-col justify-between items-center text-center relative overflow-hidden">
              <div className="w-full flex justify-between items-center border-b border-slate-100 pb-2 mb-2">
                <span className="text-[11px] font-black text-stone-700 flex items-center gap-1">
                  <PenTool size={13} className="text-amber-500" />
                  امضای الکترونیکی معتبر پرسنل
                </span>
                {personnel.signature ? (
                  <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-lg inline-flex items-center gap-1 whitespace-nowrap">
                    <ShieldCheck size={11} />
                    تأییدشده در سامانه
                  </span>
                ) : (
                  <span className="text-[10px] bg-stone-100 text-stone-600 font-bold px-2 py-0.5 rounded-lg whitespace-nowrap">
                    فاقد امضا
                  </span>
                )}
              </div>

              <div className="my-2 min-h-[90px] flex items-center justify-center w-full bg-white rounded-xl">
                {personnel.signature ? (
                  <img
                    src={personnel.signature}
                    alt={`امضای ${personnel.fullName}`}
                    className="max-h-24 max-w-full object-contain"
                  />
                ) : (
                  <div className="text-stone-400 text-xs italic">
                    امضای الکترونیکی ثبت نشده است.
                  </div>
                )}
              </div>

              <div className="w-full border-t border-dashed border-slate-200 pt-2 text-[10px] text-stone-500 flex justify-between items-center tabular-nums">
                <span>{personnel.fullName}</span>
                <span>
                  {personnel.signatureDate
                    ? `تاریخ ثبت: ${personnel.signatureDate}`
                    : 'امضای دیجیتال ثبت‌شده در پرونده'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* In-App Attachment Preview Modal (No window.open) */}
      {previewAttachment && (
        <div
          className="fixed inset-0 bg-stone-950/75 backdrop-blur-xs flex items-center justify-center z-[60] p-4"
          onClick={() => setPreviewAttachment(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden border border-slate-200 dark:border-slate-700 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h4 className="font-black text-sm text-stone-800 dark:text-slate-100 truncate">
                  {previewAttachment.title}
                </h4>
                <p className="text-[11px] text-stone-400 truncate">{previewAttachment.fileName}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewAttachment.dataUrl}
                  download={previewAttachment.fileName}
                  className="px-3 py-1.5 rounded-xl bg-amber-500 text-stone-950 text-xs font-bold inline-flex items-center gap-1"
                >
                  <Download size={14} />
                  دانلود
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewAttachment(null)}
                  className="p-1.5 rounded-xl text-stone-400 hover:text-stone-800 dark:hover:text-white cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>
            <div className="p-4 overflow-auto flex-1 flex items-center justify-center bg-stone-100 dark:bg-slate-950">
              {previewAttachment.fileType.startsWith('image/') ? (
                <img
                  src={previewAttachment.dataUrl}
                  alt={previewAttachment.title}
                  className="max-w-full max-h-[70vh] rounded-xl object-contain shadow"
                />
              ) : previewAttachment.fileType === 'application/pdf' ? (
                <iframe
                  src={previewAttachment.dataUrl}
                  title={previewAttachment.title}
                  className="w-full h-[70vh] rounded-xl border border-slate-200 bg-white"
                />
              ) : (
                <div className="text-center space-y-2 py-10 text-xs text-stone-500">
                  <ShieldAlert size={32} className="mx-auto text-stone-400" />
                  <p>پیش‌نمایش مستقیم برای این نوع فایل فعال نیست. لطفاً از دکمه «دانلود» استفاده کنید.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

