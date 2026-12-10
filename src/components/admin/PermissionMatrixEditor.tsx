import React, { useMemo } from 'react';
import {
  Shield,
  Eye,
  PlusCircle,
  Edit3,
  Trash2,
  Send,
  CheckCircle2,
  RotateCcw,
  Award,
  Lock,
  Sparkles,
  CheckSquare,
  Info,
} from 'lucide-react';
import { ModuleId, OrganizationType, UserPermission } from '../../../systemAdminTypes';
import { APP_MODULES } from '../../../constants';
import { SystemAdminService } from '../../../services/systemAdminService';

export type PermissionActionKey =
  | 'canView'
  | 'canCreate'
  | 'canEdit'
  | 'canDelete'
  | 'canSend'
  | 'canApprove'
  | 'canReject'
  | 'canFinalApprove';

interface PermissionMatrixEditorProps {
  permissions: UserPermission[];
  onChange: (nextPermissions: UserPermission[]) => void;
  role: string;
  jobLevel?: string;
  department?: string;
  orgType?: OrganizationType;
  modules?: Array<{ id: ModuleId; label: string }>;
}

const ACTION_COLUMNS: Array<{
  key: PermissionActionKey;
  label: string;
  group: 'basic' | 'workflow';
  icon: React.ReactNode;
}> = [
  { key: 'canView', label: 'مشاهده', group: 'basic', icon: <Eye size={12} /> },
  { key: 'canCreate', label: 'ایجاد', group: 'basic', icon: <PlusCircle size={12} /> },
  { key: 'canEdit', label: 'ویرایش', group: 'basic', icon: <Edit3 size={12} /> },
  { key: 'canDelete', label: 'حذف', group: 'basic', icon: <Trash2 size={12} /> },
  { key: 'canSend', label: 'ارسال', group: 'workflow', icon: <Send size={12} /> },
  { key: 'canApprove', label: 'تایید', group: 'workflow', icon: <CheckCircle2 size={12} /> },
  { key: 'canReject', label: 'رد/عودت', group: 'workflow', icon: <RotateCcw size={12} /> },
  { key: 'canFinalApprove', label: 'تایید نهایی', group: 'workflow', icon: <Award size={12} /> },
];

const EMPTY_PERM = (moduleId: ModuleId): UserPermission => ({
  moduleId,
  canView: false,
  canCreate: false,
  canEdit: false,
  canDelete: false,
  canSend: false,
  canApprove: false,
  canReject: false,
  canFinalApprove: false,
});

export const PermissionMatrixEditor: React.FC<PermissionMatrixEditorProps> = ({
  permissions,
  onChange,
  role,
  jobLevel = '',
  department = '',
  orgType,
  modules = APP_MODULES,
}) => {
  const isFullAdminRole = role === 'SYSTEM_ADMIN' || role === 'ORG_ADMIN';
  const normalizedJobLevel =
    (jobLevel || '').trim() === 'سرپرست کارگاه (مسئول پروژه)'
      ? 'سرپرست کارگاه'
      : (jobLevel || '').trim();

  const isHRAllowedByRole =
    role === 'SYSTEM_ADMIN' ||
    role === 'ORG_ADMIN' ||
    role === 'ORG_MANAGER' ||
    normalizedJobLevel === 'مدیر پروژه' ||
    normalizedJobLevel === 'مدیر ارشد سازمان' ||
    normalizedJobLevel === 'سرپرست کارگاه';

  const canModifyProjectDef =
    role === 'SYSTEM_ADMIN' ||
    (orgType === OrganizationType.EMPLOYER &&
      (role === 'ORG_ADMIN' ||
        role === 'ORG_MANAGER' ||
        normalizedJobLevel === 'مدیر پروژه' ||
        normalizedJobLevel === 'سرپرست کارگاه'));

  const getEffectiveRow = (moduleId: ModuleId): UserPermission => {
    if (isFullAdminRole) {
      return {
        moduleId,
        canView: true,
        canCreate: moduleId !== ModuleId.DASHBOARD,
        canEdit: moduleId !== ModuleId.DASHBOARD,
        canDelete: moduleId !== ModuleId.DASHBOARD,
        canSend: moduleId !== ModuleId.DASHBOARD,
        canApprove: moduleId !== ModuleId.DASHBOARD,
        canReject: moduleId !== ModuleId.DASHBOARD,
        canFinalApprove: moduleId !== ModuleId.DASHBOARD,
      };
    }

    if (moduleId === ModuleId.HR) {
      return {
        moduleId,
        canView: isHRAllowedByRole,
        canCreate: isHRAllowedByRole,
        canEdit: isHRAllowedByRole,
        canDelete: isHRAllowedByRole,
        canSend: isHRAllowedByRole,
        canApprove: isHRAllowedByRole,
        canReject: isHRAllowedByRole,
        canFinalApprove: isHRAllowedByRole && role === 'ORG_ADMIN',
      };
    }

    const found = (permissions || []).find((p) => p.moduleId === moduleId);
    if (!found) return EMPTY_PERM(moduleId);
    return {
      ...EMPTY_PERM(moduleId),
      ...found,
      canDelete: found.canDelete ?? Boolean(found.canEdit),
      canReject: found.canReject ?? Boolean(found.canApprove),
    };
  };

  const isCellLocked = (moduleId: ModuleId, col: PermissionActionKey): boolean => {
    if (isFullAdminRole) return true;
    if (moduleId === ModuleId.HR) return true;
    if (moduleId === ModuleId.DASHBOARD && col !== 'canView') return true;
    if (
      moduleId === ModuleId.PROJECT_DEFINITION &&
      (col === 'canCreate' || col === 'canEdit' || col === 'canDelete') &&
      !canModifyProjectDef
    ) {
      return true;
    }
    return false;
  };

  const upsertModulePermission = (
    currentList: UserPermission[],
    moduleId: ModuleId,
    updater: (prev: UserPermission) => UserPermission
  ): UserPermission[] => {
    const base = getEffectiveRow(moduleId);
    const updated = updater(base);
    const list = [...(currentList || [])];
    const idx = list.findIndex((p) => p.moduleId === moduleId);
    if (idx >= 0) {
      list[idx] = updated;
    } else {
      list.push(updated);
    }
    return list;
  };

  const handleToggleCell = (moduleId: ModuleId, col: PermissionActionKey) => {
    if (isCellLocked(moduleId, col)) return;

    const next = upsertModulePermission(permissions, moduleId, (prev) => {
      const nextVal = !prev[col];
      if (col === 'canView') {
        if (!nextVal) {
          // Turning off view clears all sub-permissions
          return EMPTY_PERM(moduleId);
        }
        return { ...prev, canView: true };
      }

      const updated: UserPermission = {
        ...prev,
        [col]: nextVal,
        // Enabling any operational permission guarantees view is active
        canView: nextVal ? true : prev.canView,
      };

      // Final approve implies approve; turning off approve clears finalApprove
      if (col === 'canFinalApprove' && nextVal) {
        updated.canApprove = true;
      }
      if (col === 'canApprove' && !nextVal) {
        updated.canFinalApprove = false;
      }

      return updated;
    });

    onChange(next);
  };

  const handleToggleRowAll = (moduleId: ModuleId) => {
    if (isFullAdminRole || moduleId === ModuleId.HR) return;

    const current = getEffectiveRow(moduleId);
    const editableCols = ACTION_COLUMNS.filter((c) => !isCellLocked(moduleId, c.key));
    const allChecked = editableCols.length > 0 && editableCols.every((c) => Boolean(current[c.key]));

    const next = upsertModulePermission(permissions, moduleId, (prev) => {
      if (allChecked) {
        return EMPTY_PERM(moduleId);
      }
      const nextRow = { ...prev };
      editableCols.forEach((c) => {
        (nextRow as any)[c.key] = true;
      });
      return nextRow;
    });

    onChange(next);
  };

  const handleToggleColumnAll = (col: PermissionActionKey) => {
    if (isFullAdminRole) return;

    const editableModules = modules.filter((m) => !isCellLocked(m.id, col));
    if (editableModules.length === 0) return;

    const allChecked = editableModules.every((m) => Boolean(getEffectiveRow(m.id)[col]));
    let working = [...(permissions || [])];

    editableModules.forEach((m) => {
      working = upsertModulePermission(working, m.id, (prev) => {
        const nextVal = !allChecked;
        if (col === 'canView' && !nextVal) {
          return EMPTY_PERM(m.id);
        }
        const updated: UserPermission = {
          ...prev,
          [col]: nextVal,
          canView: nextVal ? true : prev.canView,
        };
        if (col === 'canFinalApprove' && nextVal) updated.canApprove = true;
        if (col === 'canApprove' && !nextVal) updated.canFinalApprove = false;
        return updated;
      });
    });

    onChange(working);
  };

  const applyPreset = (
    preset: 'SMART_DEFAULT' | 'VIEW_ONLY' | 'OPERATOR' | 'APPROVER' | 'FULL_ACCESS'
  ) => {
    if (isFullAdminRole) return;
    const next = SystemAdminService.getPermissionPreset(preset, jobLevel, role, department);
    onChange(next);
  };

  const summary = useMemo(() => {
    let visible = 0;
    let writable = 0;
    let approvers = 0;
    let finalApprovers = 0;

    modules.forEach((m) => {
      const row = getEffectiveRow(m.id);
      if (row.canView) visible++;
      if (row.canCreate || row.canEdit) writable++;
      if (row.canApprove) approvers++;
      if (row.canFinalApprove) finalApprovers++;
    });

    return {
      visible,
      total: modules.length,
      writable,
      approvers,
      finalApprovers,
    };
  }, [permissions, role, jobLevel, isFullAdminRole, modules]);

  return (
    <div className="space-y-3" dir="rtl">
      {/* Header + Presets */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Shield size={17} className="text-amber-500 shrink-0" />
          <span className="text-xs font-black text-stone-800 dark:text-stone-100">
            ماتریس ریز دسترسی به ماژول‌های سامانه (۸ سطح عملیاتی)
          </span>
        </div>

        {!isFullAdminRole && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => applyPreset('SMART_DEFAULT')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-black bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 transition-colors cursor-pointer"
              title="اعمال الگوی هوشمند بر اساس سمت و دپارتمان پرسنل"
            >
              <Sparkles size={12} />
              الگوی هوشمند سمت و واحد
            </button>
            <button
              type="button"
              onClick={() => applyPreset('VIEW_ONLY')}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-stone-100 hover:bg-stone-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-300 border border-stone-200 dark:border-slate-700 transition-colors cursor-pointer"
            >
              فقط مشاهده
            </button>
            <button
              type="button"
              onClick={() => applyPreset('OPERATOR')}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 transition-colors cursor-pointer"
            >
              ثبت و ارسال تخصصی
            </button>
            <button
              type="button"
              onClick={() => applyPreset('APPROVER')}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 transition-colors cursor-pointer"
            >
              تاییدکننده عملیات
            </button>
            <button
              type="button"
              onClick={() => applyPreset('FULL_ACCESS')}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-stone-900 hover:bg-stone-800 dark:bg-white dark:hover:bg-stone-200 text-white dark:text-stone-900 transition-colors cursor-pointer"
            >
              دسترسی کامل
            </button>
          </div>
        )}
      </div>

      {/* Summary & Governance Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800/70 border border-stone-200/80 dark:border-slate-700/80 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 font-bold text-stone-700 dark:text-slate-300">
            قابل مشاهده: <strong className="text-amber-600 dark:text-amber-400">{summary.visible}</strong> از {summary.total}
          </span>
          <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 font-bold text-stone-700 dark:text-slate-300">
            ثبت/ویرایش: <strong className="text-blue-600 dark:text-blue-400">{summary.writable}</strong>
          </span>
          <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 font-bold text-stone-700 dark:text-slate-300">
            حق تایید: <strong className="text-emerald-600 dark:text-emerald-400">{summary.approvers}</strong>
          </span>
          <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 font-bold text-stone-700 dark:text-slate-300">
            تایید نهایی: <strong className="text-purple-600 dark:text-purple-400">{summary.finalApprovers}</strong>
          </span>
        </div>

        {department && (
          <span className="text-[10px] font-bold text-stone-500 dark:text-slate-400">
            دپارتمان مبنا: <strong className="text-stone-700 dark:text-slate-200">{department}</strong>
          </span>
        )}
      </div>

      {isFullAdminRole && (
        <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/60 text-xs font-bold text-purple-800 dark:text-purple-200">
          <Lock size={15} className="shrink-0" />
          <span>
            حساب‌های دارای نقش «مدیر پروژه (ادمین سازمان)» یا «مدیر کل سیستم» به‌طور خودکار دارای دسترسی کامل در محدوده اختیارات خود هستند و نیازی به تنظیم دستی ماتریس ندارند.
          </span>
        </div>
      )}

      {/* 8-Column Granular Matrix Table */}
      <div className="border border-stone-200 dark:border-slate-800 rounded-2xl overflow-x-auto bg-white dark:bg-slate-900">
        <table className="w-full text-right border-collapse text-xs min-w-[760px]">
          <thead>
            <tr className="bg-stone-100/90 dark:bg-slate-800/90 text-[10px] font-black text-stone-500 dark:text-slate-400 border-b border-stone-200 dark:border-slate-700">
              <th rowSpan={2} className="p-3 text-right min-w-[190px] border-l border-stone-200 dark:border-slate-700">
                ماژول سامانه
              </th>
              <th colSpan={4} className="py-1.5 px-2 text-center bg-sky-50/70 dark:bg-sky-950/30 text-sky-800 dark:text-sky-300 border-l border-stone-200 dark:border-slate-700">
                عملیات پایه (CRUD)
              </th>
              <th colSpan={4} className="py-1.5 px-2 text-center bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-l border-stone-200 dark:border-slate-700">
                گردش کار و تاییدات
              </th>
              <th rowSpan={2} className="p-2 text-center w-16">
                همه
              </th>
            </tr>
            <tr className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-stone-300 border-b border-stone-200 dark:border-slate-700">
              {ACTION_COLUMNS.map((col, idx) => (
                <th
                  key={col.key}
                  className={`p-2 text-center font-bold whitespace-nowrap ${
                    idx === 3 || idx === 7 ? 'border-l border-stone-200 dark:border-slate-700' : ''
                  }`}
                >
                  <button
                    type="button"
                    disabled={isFullAdminRole}
                    onClick={() => handleToggleColumnAll(col.key)}
                    title={isFullAdminRole ? 'قفل برای نقش مدیریتی' : `انتخاب/لغو «${col.label}» برای همه ماژول‌ها`}
                    className={`inline-flex flex-col items-center gap-0.5 px-1.5 py-1 rounded-lg transition-colors ${
                      isFullAdminRole
                        ? 'cursor-default opacity-80'
                        : 'hover:bg-stone-200/80 dark:hover:bg-slate-700 cursor-pointer'
                    }`}
                  >
                    <span className="text-stone-500 dark:text-slate-400">{col.icon}</span>
                    <span className="text-[11px]">{col.label}</span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
            {modules.map((mod) => {
              const row = getEffectiveRow(mod.id);
              const isHrRow = mod.id === ModuleId.HR;
              const isProjRow = mod.id === ModuleId.PROJECT_DEFINITION;
              const isDashRow = mod.id === ModuleId.DASHBOARD;
              const editableCols = ACTION_COLUMNS.filter((c) => !isCellLocked(mod.id, c.key));
              const isRowAllChecked =
                editableCols.length > 0 && editableCols.every((c) => Boolean(row[c.key]));

              return (
                <tr
                  key={mod.id}
                  className={`transition-colors ${
                    !row.canView
                      ? 'bg-stone-50/50 dark:bg-slate-900/40 opacity-75 hover:opacity-100'
                      : 'hover:bg-amber-50/30 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <td className="p-3 border-l border-stone-100 dark:border-slate-800">
                    <div className="font-bold text-stone-800 dark:text-stone-100 flex items-center gap-1.5">
                      <span>{mod.label}</span>
                      {isHrRow && (
                        <span
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-stone-200/80 dark:bg-slate-700 text-[9px] font-black text-stone-600 dark:text-slate-300"
                          title="دسترسی این بخش خودکار بر اساس سمت مدیر پروژه یا سرپرست کارگاه تعیین می‌شود"
                        >
                          <Lock size={9} />
                          خودکار
                        </span>
                      )}
                      {isProjRow && !canModifyProjectDef && !isFullAdminRole && (
                        <span
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 text-[9px] font-bold text-amber-800 dark:text-amber-300"
                          title="ایجاد/ویرایش قرارداد فقط مجاز برای مدیر پروژه یا سرپرست کارگاه کارفرما است"
                        >
                          <Info size={9} />
                          فقط کارفرما
                        </span>
                      )}
                      {isDashRow && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-950/40 text-[9px] font-bold text-sky-700 dark:text-sky-300">
                          نمایشی
                        </span>
                      )}
                    </div>
                  </td>

                  {ACTION_COLUMNS.map((col, idx) => {
                    const locked = isCellLocked(mod.id, col.key);
                    const checked = Boolean(row[col.key]);

                    return (
                      <td
                        key={col.key}
                        className={`p-2 text-center ${
                          idx === 3 || idx === 7
                            ? 'border-l border-stone-100 dark:border-slate-800'
                            : ''
                        }`}
                      >
                        {locked && isDashRow && col.key !== 'canView' ? (
                          <span className="text-stone-300 dark:text-slate-700 select-none">—</span>
                        ) : (
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={locked}
                            onChange={() => handleToggleCell(mod.id, col.key)}
                            className={`w-4 h-4 rounded accent-amber-500 ${
                              locked
                                ? 'opacity-45 cursor-not-allowed'
                                : 'cursor-pointer'
                            }`}
                          />
                        )}
                      </td>
                    );
                  })}

                  <td className="p-2 text-center">
                    <button
                      type="button"
                      disabled={isFullAdminRole || isHrRow}
                      onClick={() => handleToggleRowAll(mod.id)}
                      className={`p-1.5 rounded-lg transition-colors ${
                        isFullAdminRole || isHrRow
                          ? 'text-stone-300 dark:text-slate-700 cursor-not-allowed'
                          : isRowAllChecked
                          ? 'text-amber-600 bg-amber-100/80 dark:bg-amber-950/50 dark:text-amber-400 cursor-pointer'
                          : 'text-stone-400 hover:text-stone-700 hover:bg-stone-100 dark:hover:bg-slate-800 cursor-pointer'
                      }`}
                      title="انتخاب / لغو تمام مجوزهای این ماژول"
                    >
                      <CheckSquare size={15} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="text-[10px] font-bold text-stone-500 dark:text-slate-400 flex items-center gap-1.5">
        <Info size={12} className="text-amber-500 shrink-0" />
        <span>
          برداشتن تیک «مشاهده» تمامی مجوزهای عملیاتی آن ماژول را غیرفعال می‌کند و فعال‌سازی «تایید نهایی» به‌صورت خودکار مجوز «تایید» را نیز فعال می‌سازد.
        </span>
      </p>
    </div>
  );
};
