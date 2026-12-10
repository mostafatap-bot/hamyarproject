import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileWarning,
  Users,
  Edit3,
  Eye,
  ShieldAlert,
} from 'lucide-react';
import { Personnel } from '../../../types';
import { Organization, SystemProject } from '../../../systemAdminTypes';
import {
  getContractTypeLabel,
  getExpiryStatus,
  getCertificateCategoryLabel,
  normalizeJobLevel,
} from '../../../services/hrService';

interface HrDeploymentMatrixViewProps {
  personnelList: Personnel[];
  projects: SystemProject[];
  organizations: Organization[];
  onViewDossier: (p: Personnel) => void;
  onEditPersonnel: (p: Personnel) => void;
  canEditPersonnel: (p: Personnel) => boolean;
}

interface ExpiryMonitorRow {
  personnel: Personnel;
  kind: 'CONTRACT' | 'CERTIFICATE';
  title: string;
  subLabel: string;
  expiryDate: string;
  status: 'EXPIRED' | 'EXPIRING_SOON' | 'VALID';
  daysLeft: number;
  label: string;
}

export const HrDeploymentMatrixView: React.FC<HrDeploymentMatrixViewProps> = ({
  personnelList,
  projects,
  organizations,
  onViewDossier,
  onEditPersonnel,
  canEditPersonnel,
}) => {
  const [expiryFilter, setExpiryFilter] = useState<'ALERTS_ONLY' | 'EXPIRED' | 'EXPIRING_SOON' | 'ALL'>('ALERTS_ONLY');

  const activePersonnel = useMemo(
    () => personnelList.filter((p) => p.employmentStatus !== 'TERMINATED'),
    [personnelList],
  );

  // Project Deployment Breakdown
  const projectDeployments = useMemo(() => {
    const rows = projects.map((proj) => {
      const pidStr = String(proj.id);
      const assigned = activePersonnel.filter((p) => {
        const pids =
          p.projectIds && p.projectIds.length > 0
            ? p.projectIds.map(String)
            : p.projectId
              ? [String(p.projectId)]
              : [];
        return pids.includes(pidStr);
      });

      const deptCounts = new Map<string, number>();
      let managersCount = 0;
      let supervisorsCount = 0;
      let staffCount = 0;

      assigned.forEach((m) => {
        const lvl = normalizeJobLevel(m.jobLevel);
        if (lvl === 'مدیر پروژه' || lvl === 'مدیر ارشد سازمان') managersCount++;
        else if (lvl === 'سرپرست کارگاه' || lvl === 'سرپرست واحد') supervisorsCount++;
        else staffCount++;

        const d = (m.department || 'عمومی').trim() || 'عمومی';
        deptCounts.set(d, (deptCounts.get(d) || 0) + 1);
      });

      return {
        project: proj,
        assigned,
        managersCount,
        supervisorsCount,
        staffCount,
        departments: Array.from(deptCounts.entries()).sort((a, b) => b[1] - a[1]),
      };
    });

    const unassignedGeneral = activePersonnel.filter((p) => {
      const pids =
        p.projectIds && p.projectIds.length > 0
          ? p.projectIds.map(String)
          : p.projectId
            ? [String(p.projectId)]
            : [];
      return pids.length === 0;
    });

    return { rows, unassignedGeneral };
  }, [activePersonnel, projects]);

  // Contracts & Certificates Expiry Monitor
  const expiryRows = useMemo(() => {
    const items: ExpiryMonitorRow[] = [];

    activePersonnel.forEach((p) => {
      if (p.contractType && p.contractType !== 'PERMANENT' && p.contractEndDate) {
        const res = getExpiryStatus(p.contractEndDate, 30);
        if (res.status !== 'UNKNOWN' && res.daysLeft !== null) {
          items.push({
            personnel: p,
            kind: 'CONTRACT',
            title: `قرارداد کار (${getContractTypeLabel(p.contractType)})`,
            subLabel: p.contractNumber ? `شماره: ${p.contractNumber}` : 'بدون شماره قرارداد',
            expiryDate: p.contractEndDate,
            status: res.status,
            daysLeft: res.daysLeft,
            label: res.label,
          });
        }
      }

      (p.certificates || []).forEach((cert) => {
        if (!cert.expiryDate) return;
        const res = getExpiryStatus(cert.expiryDate, 30);
        if (res.status !== 'UNKNOWN' && res.daysLeft !== null) {
          items.push({
            personnel: p,
            kind: 'CERTIFICATE',
            title: cert.title || 'گواهینامه تخصصی',
            subLabel: `${getCertificateCategoryLabel(cert.category)}${cert.issuer ? ` · ${cert.issuer}` : ''}`,
            expiryDate: cert.expiryDate,
            status: res.status,
            daysLeft: res.daysLeft,
            label: res.label,
          });
        }
      });
    });

    items.sort((a, b) => a.daysLeft - b.daysLeft);
    return items;
  }, [activePersonnel]);

  const filteredExpiryRows = useMemo(() => {
    if (expiryFilter === 'ALL') return expiryRows;
    if (expiryFilter === 'EXPIRED') return expiryRows.filter((r) => r.status === 'EXPIRED');
    if (expiryFilter === 'EXPIRING_SOON') return expiryRows.filter((r) => r.status === 'EXPIRING_SOON');
    return expiryRows.filter((r) => r.status === 'EXPIRED' || r.status === 'EXPIRING_SOON');
  }, [expiryRows, expiryFilter]);

  const getOrgName = (orgId: string) => organizations.find((o) => o.id === orgId)?.name || 'نامشخص';

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Section 1: Project Deployment Matrix */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-2xl">
              <Briefcase size={20} />
            </div>
            <div>
              <h3 className="text-base font-black text-stone-800 dark:text-slate-100">
                ماتریس استقرار و پراکندگی پرسنل در پروژه‌ها
              </h3>
              <p className="text-[11px] text-stone-500 dark:text-slate-400">
                نمای ترکیبی نیروی انسانی فعال به تفکیک هر پروژه و واحد تخصصی
              </p>
            </div>
          </div>

          <span className="text-xs font-bold text-stone-500 dark:text-slate-400 tabular-nums">
            کل پرسنل فعال: {activePersonnel.length.toLocaleString('fa-IR')} نفر
          </span>
        </div>

        <div className="p-6 space-y-5">
          {projectDeployments.rows.length === 0 ? (
            <div className="p-8 text-center text-xs font-bold text-stone-400">
              پروژه‌ای در محدوده دسترسی فعلی ثبت نشده است.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {projectDeployments.rows.map(
                ({ project, assigned, managersCount, supervisorsCount, staffCount, departments }) => (
                  <div
                    key={project.id}
                    className="p-4 rounded-2xl bg-stone-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/80 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-700 pb-2.5">
                        <div className="min-w-0">
                          <h4 className="font-black text-sm text-stone-800 dark:text-slate-100 truncate">
                            {project.name}
                          </h4>
                          {project.code && (
                            <span className="text-[10px] font-mono text-stone-400">
                              کد پروژه: {project.code}
                            </span>
                          )}
                        </div>
                        <span className="px-2.5 py-1 rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-300 text-xs font-black tabular-nums shrink-0">
                          {assigned.length.toLocaleString('fa-IR')} نفر
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700">
                          <div className="font-black text-purple-700 dark:text-purple-400 tabular-nums">
                            {managersCount.toLocaleString('fa-IR')}
                          </div>
                          <div className="text-stone-500 text-[10px]">مدیر پروژه</div>
                        </div>
                        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700">
                          <div className="font-black text-amber-700 dark:text-amber-400 tabular-nums">
                            {supervisorsCount.toLocaleString('fa-IR')}
                          </div>
                          <div className="text-stone-500 text-[10px]">سرپرست</div>
                        </div>
                        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700">
                          <div className="font-black text-blue-700 dark:text-blue-400 tabular-nums">
                            {staffCount.toLocaleString('fa-IR')}
                          </div>
                          <div className="text-stone-500 text-[10px]">کارشناس/فنی</div>
                        </div>
                      </div>

                      {departments.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {departments.map(([dept, cnt]) => (
                            <span
                              key={dept}
                              className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-stone-600 dark:text-slate-300 tabular-nums"
                            >
                              {dept}: {cnt.toLocaleString('fa-IR')}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {assigned.length > 0 ? (
                      <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70 flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                        {assigned.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => onViewDossier(p)}
                            className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-amber-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-stone-700 dark:text-slate-200 transition-colors cursor-pointer"
                            title={`${p.jobLevel}${p.department ? ` · ${p.department}` : ''}`}
                          >
                            {p.fullName}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-stone-400 italic pt-1">
                        هنوز پرسنلی به این پروژه تخصیص نیافته است.
                      </div>
                    )}
                  </div>
                ),
              )}
            </div>
          )}

          {projectDeployments.unassignedGeneral.length > 0 && (
            <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black text-stone-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Users size={15} className="text-stone-500" />
                  پرسنل ستادی / عمومی بدون انتساب به پروژه خاص ({projectDeployments.unassignedGeneral.length.toLocaleString('fa-IR')} نفر)
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {projectDeployments.unassignedGeneral.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onViewDossier(p)}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:border-amber-400 border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-700 dark:text-slate-200 cursor-pointer"
                  >
                    {p.fullName} ({normalizeJobLevel(p.jobLevel)})
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Section 2: Contracts & Certificates Expiry Monitor */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-red-500/10 text-red-600 dark:text-red-400 rounded-2xl">
              <ShieldAlert size={20} />
            </div>
            <div>
              <h3 className="text-base font-black text-stone-800 dark:text-slate-100">
                پایش اعتبار قراردادهای کار و گواهینامه‌های ایمنی و تخصصی (HSE / فنی)
              </h3>
              <p className="text-[11px] text-stone-500 dark:text-slate-400">
                نمایش قراردادها و مدارک منقضی‌شده یا در آستانه انقضا (کمتر از ۳۰ روز) جهت تمدید به‌موقع
              </p>
            </div>
          </div>

          <select
            value={expiryFilter}
            onChange={(e) => setExpiryFilter(e.target.value as any)}
            className="px-3.5 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-700 dark:text-slate-200 outline-none focus:border-amber-500"
          >
            <option value="ALERTS_ONLY">فقط هشدارها (منقضی و در آستانه انقضا)</option>
            <option value="EXPIRED">فقط منقضی‌شده‌ها</option>
            <option value="EXPIRING_SOON">فقط در آستانه انقضا (≤ ۳۰ روز)</option>
            <option value="ALL">تمامی قراردادها و مدارک دارای تاریخ انقضا</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700">
                <th className="p-3.5 font-black text-stone-600 dark:text-slate-300">پرسنل و سازمان</th>
                <th className="p-3.5 font-black text-stone-600 dark:text-slate-300">نوع مدرک / قرارداد</th>
                <th className="p-3.5 font-black text-stone-600 dark:text-slate-300">شرح / شماره</th>
                <th className="p-3.5 font-black text-stone-600 dark:text-slate-300">تاریخ انقضا</th>
                <th className="p-3.5 font-black text-stone-600 dark:text-slate-300">وضعیت اعتبار</th>
                <th className="p-3.5 font-black text-stone-600 dark:text-slate-300 text-center">اقدام</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredExpiryRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-10 text-center text-stone-400 font-bold">
                    {expiryRows.length === 0
                      ? 'هنوز قرارداد مدت‌دار یا گواهینامه دارای تاریخ انقضا در پرونده پرسنل ثبت نشده است.'
                      : 'در این فیلد موردی یافت نشد.'}
                  </td>
                </tr>
              ) : (
                filteredExpiryRows.map((row, idx) => (
                  <tr
                    key={`${row.personnel.id}-${row.kind}-${idx}`}
                    className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                  >
                    <td className="p-3.5">
                      <div className="font-black text-stone-800 dark:text-slate-100">
                        {row.personnel.fullName}
                      </div>
                      <div className="text-[11px] text-stone-400">
                        #{row.personnel.personnelCode} · {getOrgName(row.personnel.orgId)}
                      </div>
                    </td>
                    <td className="p-3.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black ${
                          row.kind === 'CONTRACT'
                            ? 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                            : 'bg-teal-500/10 text-teal-700 dark:text-teal-300'
                        }`}
                      >
                        {row.kind === 'CONTRACT' ? 'قرارداد کار' : 'گواهینامه / دوره'}
                      </span>
                    </td>
                    <td className="p-3.5">
                      <div className="font-bold text-stone-800 dark:text-slate-200">{row.title}</div>
                      <div className="text-[11px] text-stone-400">{row.subLabel}</div>
                    </td>
                    <td className="p-3.5 font-mono tabular-nums font-bold text-stone-700 dark:text-slate-200">
                      {row.expiryDate}
                    </td>
                    <td className="p-3.5">
                      {row.status === 'EXPIRED' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300 text-[11px] font-black">
                          <FileWarning size={13} />
                          {row.label}
                        </span>
                      ) : row.status === 'EXPIRING_SOON' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[11px] font-black">
                          <Clock size={13} />
                          {row.label}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 text-[11px] font-black">
                          <CheckCircle2 size={13} />
                          {row.label}
                        </span>
                      )}
                    </td>
                    <td className="p-3.5">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => onViewDossier(row.personnel)}
                          className="p-1.5 rounded-lg text-stone-600 hover:text-blue-600 hover:bg-blue-50 dark:text-slate-400 dark:hover:bg-slate-800 cursor-pointer"
                          title="مشاهده پرونده"
                        >
                          <Eye size={15} />
                        </button>
                        {canEditPersonnel(row.personnel) && (
                          <button
                            type="button"
                            onClick={() => onEditPersonnel(row.personnel)}
                            className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500 hover:text-stone-950 text-amber-800 dark:text-amber-300 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                            title="ویرایش و تمدید"
                          >
                            <Edit3 size={12} />
                            تمدید / ویرایش
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
