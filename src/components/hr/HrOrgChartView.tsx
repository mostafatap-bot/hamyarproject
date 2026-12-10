import React, { useMemo, useState } from 'react';
import {
  Building2,
  Users,
  ShieldCheck,
  PenTool,
  AlertTriangle,
  Crown,
  HardHat,
  UserCheck,
  Briefcase,
  Search,
} from 'lucide-react';
import { Personnel } from '../../../types';
import { Organization, SystemProject, SystemUser } from '../../../systemAdminTypes';
import {
  calculatePersonnelCompleteness,
  getPersonnelExpiryAlerts,
  normalizeJobLevel,
} from '../../../services/hrService';

interface HrOrgChartViewProps {
  personnelList: Personnel[];
  organizations: Organization[];
  projects: SystemProject[];
  systemUsers: SystemUser[];
  onSelectPersonnel: (p: Personnel) => void;
}

export const HrOrgChartView: React.FC<HrOrgChartViewProps> = ({
  personnelList,
  organizations,
  projects,
  systemUsers,
  onSelectPersonnel,
}) => {
  const [chartSearch, setChartSearch] = useState('');
  const [showTerminated, setShowTerminated] = useState(false);

  const visiblePersonnel = useMemo(() => {
    const q = chartSearch.trim().toLowerCase();
    return personnelList.filter((p) => {
      if (!showTerminated && p.employmentStatus === 'TERMINATED') return false;
      if (!q) return true;
      return (
        (p.fullName || '').toLowerCase().includes(q) ||
        (p.jobLevel || '').toLowerCase().includes(q) ||
        (p.jobTitle || '').toLowerCase().includes(q) ||
        (p.department || '').toLowerCase().includes(q) ||
        (p.personnelCode || '').toLowerCase().includes(q)
      );
    });
  }, [personnelList, chartSearch, showTerminated]);

  const orgGroups = useMemo(() => {
    const map = new Map<string, Personnel[]>();
    visiblePersonnel.forEach((p) => {
      const oid = p.orgId || 'UNKNOWN';
      const arr = map.get(oid) || [];
      arr.push(p);
      map.set(oid, arr);
    });

    return Array.from(map.entries()).map(([orgId, members]) => {
      const org = organizations.find((o) => o.id === orgId);

      const executives: Personnel[] = [];
      const siteManagers: Personnel[] = [];
      const deptMap = new Map<string, { heads: Personnel[]; staff: Personnel[] }>();

      members.forEach((m) => {
        const lvl = normalizeJobLevel(m.jobLevel);
        if (lvl === 'مدیر پروژه' || lvl === 'مدیر ارشد سازمان') {
          executives.push(m);
        } else if (lvl === 'سرپرست کارگاه') {
          siteManagers.push(m);
        } else {
          const deptName = (m.department || 'عمومی').trim() || 'عمومی';
          const grp = deptMap.get(deptName) || { heads: [], staff: [] };
          if (lvl === 'سرپرست واحد') {
            grp.heads.push(m);
          } else {
            grp.staff.push(m);
          }
          deptMap.set(deptName, grp);
        }
      });

      const departments = Array.from(deptMap.entries()).sort((a, b) =>
        a[0].localeCompare(b[0], 'fa'),
      );

      return {
        orgId,
        orgName: org?.name || 'سازمان نامشخص',
        orgType: org?.type,
        membersCount: members.length,
        executives,
        siteManagers,
        departments,
      };
    });
  }, [visiblePersonnel, organizations]);

  const getLinkedUsername = (p: Personnel) => {
    const u = systemUsers.find((usr) => usr.id === p.userId || usr.personnelId === p.id);
    return u?.username;
  };

  const renderNodeCard = (
    p: Personnel,
    accent: 'purple' | 'amber' | 'blue' | 'slate',
  ) => {
    const comp = calculatePersonnelCompleteness(p);
    const alerts = getPersonnelExpiryAlerts(p);
    const hasExpired = alerts.some((a) => a.status === 'EXPIRED');
    const hasExpiring = alerts.some((a) => a.status === 'EXPIRING_SOON');
    const username = getLinkedUsername(p);

    const accentBorder =
      accent === 'purple'
        ? 'border-purple-300 dark:border-purple-800/70 bg-purple-50/40 dark:bg-purple-950/20'
        : accent === 'amber'
          ? 'border-amber-300 dark:border-amber-700/70 bg-amber-50/40 dark:bg-amber-950/20'
          : accent === 'blue'
            ? 'border-blue-300 dark:border-blue-800/70 bg-blue-50/40 dark:bg-blue-950/20'
            : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900';

    const projCount = (p.projectIds && p.projectIds.length) || (p.projectId ? 1 : 0);
    const projTooltip =
      projCount > 0
        ? (p.projectIds || [p.projectId!])
            .map((pid) => projects.find((pr) => String(pr.id) === String(pid))?.name || '')
            .filter(Boolean)
            .join('، ')
        : 'عمومی سازمان';

    return (
      <button
        key={p.id}
        type="button"
        onClick={() => onSelectPersonnel(p)}
        className={`text-right w-full rounded-2xl border p-3.5 transition-all hover:shadow-md hover:-translate-y-0.5 cursor-pointer ${accentBorder} ${
          p.employmentStatus === 'TERMINATED' ? 'opacity-60' : ''
        }`}
      >
        <div className="flex items-start gap-3">
          {p.photo ? (
            <img
              src={p.photo}
              alt={p.fullName}
              className="w-11 h-11 rounded-xl object-cover shrink-0 border border-white dark:border-slate-700 shadow-xs"
            />
          ) : (
            <div className="w-11 h-11 rounded-xl bg-stone-800 text-amber-400 dark:bg-slate-800 flex items-center justify-center font-black text-sm shrink-0">
              {p.firstName?.slice(0, 1) || '?'}
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center justify-between gap-1.5">
              <span className="font-black text-xs text-stone-900 dark:text-slate-100 truncate">
                {p.fullName}
              </span>
              <span className="text-[10px] font-mono tabular-nums text-stone-400 shrink-0">
                #{p.personnelCode}
              </span>
            </div>

            <div className="text-[11px] font-bold text-amber-700 dark:text-amber-400 truncate">
              {normalizeJobLevel(p.jobLevel)}
              {p.jobTitle ? ` · ${p.jobTitle}` : ''}
            </div>

            <div className="flex items-center flex-wrap gap-1.5 pt-1">
              {username ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-blue-500/10 text-blue-700 dark:text-blue-300 text-[10px] font-bold">
                  <ShieldCheck size={10} />
                  {username}
                </span>
              ) : (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-stone-100 dark:bg-slate-800 text-stone-400 text-[10px] font-semibold">
                  بی‌اکانت
                </span>
              )}

              {p.signature && (
                <span
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold"
                  title="دارای امضای الکترونیکی"
                >
                  <PenTool size={10} />
                  امضا
                </span>
              )}

              {(hasExpired || hasExpiring) && (
                <span
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                    hasExpired
                      ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                      : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  }`}
                  title={alerts.map((a) => `${a.itemTitle}: ${a.label}`).join('\n')}
                >
                  <AlertTriangle size={10} />
                  {hasExpired ? 'منقضی' : 'انقضا نزدیک'}
                </span>
              )}

              <span
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 text-[10px] font-semibold mr-auto tabular-nums"
                title={projTooltip}
              >
                <Briefcase size={10} />
                {projCount > 0 ? `${projCount.toLocaleString('fa-IR')} پروژه` : 'ستادی'}
              </span>
            </div>

            <div className="w-full h-1 rounded-sm bg-stone-200 dark:bg-slate-700 overflow-hidden mt-1">
              <div
                className={`h-full ${
                  comp.score >= 85
                    ? 'bg-emerald-500'
                    : comp.score >= 55
                      ? 'bg-amber-500'
                      : 'bg-red-500'
                }`}
                style={{ width: `${comp.score}%` }}
              />
            </div>
          </div>
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Toolbar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={chartSearch}
            onChange={(e) => setChartSearch(e.target.value)}
            placeholder="جستجو در چارت سازمانی (نام، سمت، واحد، کد پرسنلی)..."
            className="w-full pr-10 pl-4 py-2.5 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
          />
        </div>

        <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-stone-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-700 dark:text-slate-200 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={showTerminated}
            onChange={(e) => setShowTerminated(e.target.checked)}
            className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500"
          />
          <span>نمایش پرسنل قطع همکاری‌شده</span>
        </label>
      </div>

      {orgGroups.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 p-12 rounded-3xl border border-slate-200 dark:border-slate-800 text-center space-y-2">
          <Users size={36} className="mx-auto text-stone-300 dark:text-slate-600" />
          <p className="text-sm font-bold text-stone-500 dark:text-slate-400">
            هیچ پرسنلی در محدوده فعلی برای رسم چارت سازمانی یافت نشد.
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {orgGroups.map((group) => (
            <div
              key={group.orgId}
              className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden"
            >
              {/* Org Header */}
              <div className="px-6 py-4 bg-stone-900 text-white flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-2xl bg-amber-500/20 text-amber-400">
                    <Building2 size={20} />
                  </div>
                  <div>
                    <h3 className="text-base font-black">{group.orgName}</h3>
                    <p className="text-[11px] text-stone-300">
                      ساختار سلسله‌مراتبی و تفکیک واحدهای سازمانی (کلیک روی هر کارت = مشاهده شناسنامه)
                    </p>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-xl bg-white/10 text-amber-300 text-xs font-black tabular-nums">
                  {group.membersCount.toLocaleString('fa-IR')} نفر
                </span>
              </div>

              <div className="p-6 space-y-6">
                {/* Level 1: Executives */}
                {group.executives.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-xs font-black text-purple-700 dark:text-purple-400">
                      <Crown size={15} />
                      <span>سطح ۱ · مدیریت ارشد و مدیر پروژه</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {group.executives.map((p) => renderNodeCard(p, 'purple'))}
                    </div>
                  </div>
                )}

                {/* Connector */}
                {group.executives.length > 0 &&
                  (group.siteManagers.length > 0 || group.departments.length > 0) && (
                    <div className="flex justify-center">
                      <div className="w-0.5 h-5 bg-slate-300 dark:bg-slate-700" />
                    </div>
                  )}

                {/* Level 2: Workshop Supervisors */}
                {group.siteManagers.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-xs font-black text-amber-700 dark:text-amber-400">
                      <HardHat size={15} />
                      <span>سطح ۲ · سرپرستی کارگاه / مدیریت اجرایی سایت</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {group.siteManagers.map((p) => renderNodeCard(p, 'amber'))}
                    </div>
                  </div>
                )}

                {group.siteManagers.length > 0 && group.departments.length > 0 && (
                  <div className="flex justify-center">
                    <div className="w-0.5 h-5 bg-slate-300 dark:bg-slate-700" />
                  </div>
                )}

                {/* Level 3 & 4: Departments -> Unit Heads + Staff */}
                {group.departments.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-xs font-black text-stone-700 dark:text-slate-300">
                      <UserCheck size={15} className="text-blue-500" />
                      <span>سطح ۳ و ۴ · واحدهای تخصصی، سرپرستان واحد و کارشناسان</span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {group.departments.map(([deptName, deptData]) => {
                        const deptCount = deptData.heads.length + deptData.staff.length;
                        return (
                          <div
                            key={deptName}
                            className="p-4 rounded-2xl bg-stone-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/80 space-y-3"
                          >
                            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-2">
                              <span className="text-xs font-black text-stone-800 dark:text-slate-100">
                                واحد: {deptName}
                              </span>
                              <span className="px-2 py-0.5 rounded-lg bg-stone-200/70 dark:bg-slate-700 text-stone-700 dark:text-slate-200 text-[10px] font-bold tabular-nums">
                                {deptCount.toLocaleString('fa-IR')} نفر
                              </span>
                            </div>

                            {deptData.heads.length > 0 && (
                              <div className="space-y-2">
                                <div className="text-[10px] font-black text-blue-700 dark:text-blue-400">
                                  سرپرست واحد
                                </div>
                                {deptData.heads.map((h) => renderNodeCard(h, 'blue'))}
                              </div>
                            )}

                            {deptData.staff.length > 0 && (
                              <div className="space-y-2">
                                <div className="text-[10px] font-black text-stone-500 dark:text-slate-400">
                                  کارشناسان و عوامل فنی ({deptData.staff.length.toLocaleString('fa-IR')})
                                </div>
                                {deptData.staff.map((st) => renderNodeCard(st, 'slate'))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
