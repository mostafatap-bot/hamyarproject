import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Lock,
  Printer,
  RefreshCw,
  Search,
  Unlock,
  X,
} from 'lucide-react';
import { Project } from '../../../../types';
import {
  addDaysToShamsiDate,
  compareShamsiDates,
  getTodayShamsi,
  jalaliToDayNumber,
  parseShamsiDate,
} from '../../../../utils/dateUtils';
import {
  BaselineLegalTrigger,
  ContractStrategySummary,
  CpmAndTiaEngine,
  PlanningContractAdapter,
  PlanningV2Store,
  ProjectControlWorkspaceV2,
} from '../index';

interface ScheduleWorkspaceProps {
  projectId: string;
  project?: Project;
  workspace: ProjectControlWorkspaceV2;
  contractSummary: ContractStrategySummary;
  canEditWbs: boolean;
  canUnlockReplan: boolean;
  onWorkspaceChange: (ws: ProjectControlWorkspaceV2) => void;
  onSyncAll: () => void;
  onShowToast: (msg: string) => void;
  onOpenPrintModal: (kind: 'OVERALL_STATUS' | 'CRITICAL_PATH_FLOAT' | 'AS_PLANNED_VS_BUILT') => void;
}

type ScheduleViewMode = 'TABLE_CPM' | 'GANTT' | 'LOOKAHEAD_30D' | 'AS_PLANNED_VS_BUILT';
type ScheduleFilterMode = 'ALL' | 'CRITICAL' | 'DELAYED' | 'BLOCKED' | 'REPLANNED';

export const ScheduleWorkspace: React.FC<ScheduleWorkspaceProps> = ({
  projectId,
  project,
  workspace,
  contractSummary,
  canEditWbs,
  canUnlockReplan,
  onWorkspaceChange,
  onSyncAll,
  onShowToast,
  onOpenPrintModal,
}) => {
  const [viewMode, setViewMode] = useState<ScheduleViewMode>('TABLE_CPM');
  const [filterMode, setFilterMode] = useState<ScheduleFilterMode>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [isBaselineModalOpen, setIsBaselineModalOpen] = useState(false);

  // Baseline / Rebaseline modal state
  const [blTitle, setBlTitle] = useState('');
  const [blTrigger, setBlTrigger] = useState<BaselineLegalTrigger>('INITIAL_CONTRACT');
  const [blRefNumber, setBlRefNumber] = useState('');
  const [blDescription, setBlDescription] = useState('');

  const todayShamsi = useMemo(() => getTodayShamsi(), []);
  const lookaheadEndShamsi = useMemo(() => addDaysToShamsiDate(todayShamsi, 30), [todayShamsi]);

  const safeNodes = useMemo(
    () => (Array.isArray(workspace?.activeNodes) ? workspace.activeNodes.filter(Boolean) : []),
    [workspace?.activeNodes],
  );
  const safeBaselines = useMemo(
    () => (Array.isArray(workspace?.baselines) ? workspace.baselines.filter(Boolean) : []),
    [workspace?.baselines],
  );

  const activeBaseline = useMemo(
    () => safeBaselines.find((b) => b.status === 'ACTIVE'),
    [safeBaselines],
  );

  const blockersByNodeId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof PlanningContractAdapter.computeGateBlockersForNode>>();
    safeNodes.forEach((node) => {
      map.set(node.id, PlanningContractAdapter.computeGateBlockersForNode(projectId, node));
    });
    return map;
  }, [projectId, safeNodes]);

  const filteredNodes = useMemo(() => {
    return safeNodes.filter((n) => {
      if (filterMode === 'CRITICAL' && !n.isCriticalPath) return false;
      if (filterMode === 'DELAYED' && n.status !== 'DELAYED') return false;
      if (filterMode === 'BLOCKED' && !blockersByNodeId.get(n.id)?.hasBlocker) return false;
      if (filterMode === 'REPLANNED' && !n.replanRevisionCount) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const hay = `${String(n.code || '')} ${String(n.title || '')} ${String(n.disciplineTitle || '')} ${String(n.milestoneCondition || '')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [safeNodes, filterMode, searchTerm, blockersByNodeId]);

  const summaryStats = useMemo(() => {
    const leaves = safeNodes.filter((n) => !n.isSummaryTask);
    const totalWeight = leaves.reduce((s, n) => s + Number(n.weightPercent || 0), 0);
    const criticalCount = leaves.filter((n) => n.isCriticalPath).length;
    const delayedCount = leaves.filter((n) => n.status === 'DELAYED').length;
    const blockedCount = leaves.filter((n) => blockersByNodeId.get(n.id)?.hasBlocker).length;
    const qcCappedCount =
      contractSummary.contractType === 'LUMP_SUM'
        ? leaves.filter((n) => n.actualProgress >= 95 && n.actualProgress < 100 && !n.qcGatePassed).length
        : 0;
    return {
      leafCount: leaves.length,
      totalWeight: Math.round(totalWeight * 10) / 10,
      criticalCount,
      delayedCount,
      blockedCount,
      qcCappedCount,
    };
  }, [safeNodes, blockersByNodeId, contractSummary.contractType]);

  const asPlannedRows = useMemo(
    () => CpmAndTiaEngine.computeAsPlannedVsAsBuilt(filteredNodes, todayShamsi),
    [filteredNodes, todayShamsi],
  );

  const lookaheadNodes = useMemo(() => {
    return safeNodes.filter((n) => {
      if (n.isSummaryTask || n.actualProgress >= 100) return false;
      const startsBeforeWindowEnd = compareShamsiDates(n.baselineStartDate, lookaheadEndShamsi) <= 0;
      const endsAfterToday = compareShamsiDates(n.baselineEndDate, todayShamsi) >= 0;
      return startsBeforeWindowEnd && endsAfterToday;
    });
  }, [safeNodes, todayShamsi, lookaheadEndShamsi]);

  // Handlers (Contract-derived WBS is read-only — editing/deletion is disallowed)
  const handleGenerateFromContract = () => {
    const updated = PlanningV2Store.initializeWbsFromContract(projectId, project, true);
    onWorkspaceChange(updated);
    if (updated.activeNodes.length === 0) {
      onShowToast('هیچ ردیف برآورد یا ساختار شکست و زمان‌بندی مصوبی در قرارداد یافت نشد.');
    } else {
      onShowToast(`ساختار شکست و گانت قرارداد با ${updated.activeNodes.length} گره همگام‌سازی و CPM محاسبه شد.`);
    }
  };

  const handleNormalizeWeights = () => {
    const leaves = safeNodes.filter((n) => !n.isSummaryTask);
    const total = leaves.reduce((s, n) => s + Number(n.weightPercent || 0), 0);
    if (total <= 0) {
      onShowToast('مجموع وزن ردیف‌ها صفر است و قابل نرمال‌سازی نیست.');
      return;
    }
    const nextNodes = safeNodes.map((n) => {
      if (n.isSummaryTask) return n;
      const w = Math.round(((Number(n.weightPercent || 0) / total) * 100) * 100) / 100;
      return { ...n, weightPercent: w, financialWeightPercent: w };
    });
    const saved = PlanningV2Store.updateActiveNodes(projectId, nextNodes, project, todayShamsi);
    onWorkspaceChange(saved);
    onShowToast('اوزان فیزیکی فعالیت‌ها به مجموع ۱۰۰٪ نرمال‌سازی شد.');
  };

  const handleLockBaseline = (e: React.FormEvent) => {
    e.preventDefault();
    const res = PlanningV2Store.lockNewBaseline(
      projectId,
      {
        title:
          blTitle.trim() ||
          (safeBaselines.length === 0 ? 'خط مبنای مصوب اولیه پیمان' : 'خط مبنای بازنگری‌شده'),
        legalTrigger: blTrigger,
        legalReferenceNumber: blRefNumber.trim() || undefined,
        description: blDescription.trim() || undefined,
        canSupervisorUnlock: canUnlockReplan,
      },
      project,
    );

    if (!res.success) {
      onShowToast(res.legality.reason || 'ثبت خط مبنا مجاز نیست.');
      return;
    }

    if (res.workspace) {
      onWorkspaceChange(res.workspace);
    }
    setIsBaselineModalOpen(false);
    setBlTitle('');
    setBlRefNumber('');
    setBlDescription('');
    onShowToast(`خط مبنای نسخه ${res.baseline?.version} با موفقیت قفل و ثبت شد.`);
  };

  const isSupervisorUnlocked =
    localStorage.getItem(`hamyar_replan_unlocked_${projectId}`) === 'true';

  const handleToggleSupervisorUnlock = () => {
    const next = !isSupervisorUnlocked;
    localStorage.setItem(`hamyar_replan_unlocked_${projectId}`, String(next));
    onShowToast(
      next
        ? 'مجوز بازنگری خط مبنا (Re-baseline) توسط نظارت برای این پروژه فعال شد.'
        : 'قفل خط مبنای پروژه مجدداً فعال گردید.',
    );
    onWorkspaceChange({ ...workspace });
  };

  // Gantt Timeline Range Math
  const ganttBounds = useMemo(() => {
    const startP = parseShamsiDate(contractSummary.initialStartDate);
    const endP = parseShamsiDate(contractSummary.effectiveEndDate);
    const minFallback = startP ? jalaliToDayNumber(startP.year, startP.month, startP.day) : jalaliToDayNumber(1404, 1, 1);
    const maxFallback = endP ? jalaliToDayNumber(endP.year, endP.month, endP.day) : minFallback + 365;

    let minDay = Number.isFinite(minFallback) ? minFallback : 0;
    let maxDay = Number.isFinite(maxFallback) ? maxFallback : minDay + 365;
    safeNodes.forEach((n) => {
      const sP = parseShamsiDate(n.baselineStartDate);
      const eP = parseShamsiDate(n.earlyFinishDate || n.baselineEndDate);
      if (sP) {
        const d = jalaliToDayNumber(sP.year, sP.month, sP.day);
        if (Number.isFinite(d)) minDay = Math.min(minDay, d);
      }
      if (eP) {
        const d = jalaliToDayNumber(eP.year, eP.month, eP.day);
        if (Number.isFinite(d)) maxDay = Math.max(maxDay, d);
      }
    });
    return { minDay, spanDays: Math.max(1, maxDay - minDay) };
  }, [contractSummary.initialStartDate, contractSummary.effectiveEndDate, safeNodes]);

  return (
    <div className="space-y-6">
      {/* Contract Strategy Context Strip */}
      <div className="bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 rounded-[2rem] p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-slate-400">
            <span className="font-black text-stone-900 dark:text-slate-100">
              {contractSummary.contractTypeLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span>مبنای سنجش: {contractSummary.rulesOfCreditLabel}</span>
            <span aria-hidden="true">·</span>
            <span>
              خط مبنای فعال: {activeBaseline ? `${activeBaseline.version} (${activeBaseline.approvalDate})` : 'هنوز قفل نشده'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 text-[11px] font-bold">
              <Lock size={11} />
              تامین خودکار از قرارداد و برآورد (غیرقابل ویرایش/حذف)
            </span>
          </div>
          <p className="text-xs text-stone-600 dark:text-slate-300 leading-relaxed max-w-4xl">
            {contractSummary.methodologySummary}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onSyncAll}
            className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 hover:bg-stone-100 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-100 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw size={14} />
            همگام‌سازی کارگاه و قرارداد
          </button>

          {canEditWbs && (
            <button
              type="button"
              onClick={handleGenerateFromContract}
              className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              بروزرسانی از برآورد و زمان‌بندی قرارداد
            </button>
          )}

          {canUnlockReplan && (
            <button
              type="button"
              onClick={handleToggleSupervisorUnlock}
              className="px-3.5 py-2 rounded-xl border border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isSupervisorUnlocked ? <Unlock size={14} /> : <Lock size={14} />}
              {isSupervisorUnlocked ? 'قفل‌کردن بازنگری' : 'بازگشایی مجوز بازنگری'}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setBlTrigger(
                safeBaselines.length === 0
                  ? 'INITIAL_CONTRACT'
                  : contractSummary.approvedEotDays > 0
                  ? 'ARTICLE_30_EOT'
                  : 'MANUAL_SUPERVISOR_UNLOCK',
              );
              setIsBaselineModalOpen(true);
            }}
            className="px-4 py-2 rounded-xl bg-stone-900 dark:bg-amber-600 hover:bg-stone-800 dark:hover:bg-amber-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
          >
            <Lock size={14} />
            {safeBaselines.length === 0 ? 'قفل خط مبنای اولیه' : 'ثبت خط مبنای جدید'}
          </button>
        </div>
      </div>

      {/* Summary KPI Bar */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 tabular-nums">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">فعالیت‌های اجرایی</span>
          <span className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1 block">
            {summaryStats.leafCount} گره
          </span>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">مجموع وزن فیزیکی</span>
            {Math.abs(summaryStats.totalWeight - 100) > 1 && canEditWbs && (
              <button
                type="button"
                onClick={handleNormalizeWeights}
                className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                تراز به ۱۰۰٪
              </button>
            )}
          </div>
          <span
            className={`text-xl font-bold mt-1 block ${
              Math.abs(summaryStats.totalWeight - 100) <= 1
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {summaryStats.totalWeight}٪
          </span>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">فعالیت‌های مسیر بحرانی</span>
          <span className="text-xl font-bold text-rose-600 dark:text-rose-400 mt-1 block">
            {summaryStats.criticalCount} مورد
          </span>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">انحراف / مانع گیت QC-HSE</span>
          <span className="text-xl font-bold text-amber-600 dark:text-amber-400 mt-1 block">
            {summaryStats.delayedCount} تاخیر · {summaryStats.blockedCount} مانع
          </span>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">تاریخ پایان مجاز پیمان</span>
          <span className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100 mt-1 block">
            {contractSummary.effectiveEndDate}
          </span>
          {contractSummary.approvedEotDays > 0 && (
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
              شامل +{contractSummary.approvedEotDays} روز تمدید مصوب
            </span>
          )}
        </div>
      </div>

      {/* View Mode & Filters Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 rounded-[2rem] p-4 shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-stone-100/80 dark:bg-slate-800 rounded-2xl border border-stone-200/50 dark:border-slate-700">
          {(
            [
              { id: 'TABLE_CPM', label: 'جدول WBS و مسیر بحرانی' },
              { id: 'GANTT', label: 'نمودار زمانی (Gantt)' },
              { id: 'LOOKAHEAD_30D', label: `نگاه پیش‌رو ۳۰ روزه (${lookaheadNodes.length})` },
              { id: 'AS_PLANNED_VS_BUILT', label: 'مقایسه برنامه‌ای با واقعی' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setViewMode(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === tab.id
                  ? 'bg-stone-900 text-white shadow-md dark:bg-amber-600'
                  : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 sm:flex-initial">
            <Search size={14} className="absolute right-3 top-2.5 text-stone-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="جستجوی کد یا شرح فعالیت..."
              className="w-full pr-9 pl-3 py-1.5 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs text-stone-900 dark:text-slate-100 outline-none focus:border-amber-500"
            />
          </div>

          <select
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value as ScheduleFilterMode)}
            className="px-3 py-1.5 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-xs font-bold text-stone-700 dark:text-slate-200 outline-none"
          >
            <option value="ALL">همه فعالیت‌ها</option>
            <option value="CRITICAL">فقط مسیر بحرانی (TF ≤ ۰)</option>
            <option value="DELAYED">فقط فعالیت‌های دارای تاخیر</option>
            <option value="BLOCKED">فقط گره‌های دارای مانع QC / HSE / مصالح</option>
            <option value="REPLANNED">فقط بازنگری‌شده‌ها</option>
          </select>

          <button
            type="button"
            onClick={() =>
              onOpenPrintModal(
                viewMode === 'AS_PLANNED_VS_BUILT'
                  ? 'AS_PLANNED_VS_BUILT'
                  : viewMode === 'TABLE_CPM'
                  ? 'CRITICAL_PATH_FLOAT'
                  : 'OVERALL_STATUS',
              )
            }
            className="px-3 py-2 bg-stone-900 dark:bg-amber-600 text-white hover:bg-stone-800 dark:hover:bg-amber-500 rounded-xl text-[10px] font-bold transition-all flex items-center gap-1.5 shadow-sm hover:shadow-md cursor-pointer whitespace-nowrap shrink-0"
            title={
              viewMode === 'AS_PLANNED_VS_BUILT'
                ? 'چاپ مقایسه مبنا و واقعی'
                : viewMode === 'TABLE_CPM'
                ? 'چاپ مسیر بحرانی و شناوری'
                : 'چاپ رسمی'
            }
          >
            <Printer size={15} />
            <span>
              {viewMode === 'AS_PLANNED_VS_BUILT'
                ? 'چاپ رسمی مقایسه'
                : viewMode === 'TABLE_CPM'
                ? 'چاپ رسمی CPM'
                : 'چاپ رسمی'}
            </span>
          </button>
        </div>
      </div>

      {/* Empty State */}
      {safeNodes.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 rounded-[2rem] p-12 text-center space-y-4">
          <Calendar size={36} className="mx-auto text-stone-300 dark:text-slate-600" />
          <div className="space-y-1">
            <h3 className="text-base font-black text-stone-900 dark:text-slate-100">
              برآورد یا برنامه زمان‌بندی مصوبی در قرارداد یافت نشد
            </h3>
            <p className="text-xs text-stone-500 dark:text-slate-400 max-w-xl mx-auto leading-relaxed">
              ساختار شکست (WBS) و نمودار گانت این بخش به صورت خودکار و قفل‌شده از برنامه زمان‌بندی و برآورد ثبت‌شده در «مدیریت قرارداد» و «دفتر فنی» خوانده می‌شود و قابل ایجاد یا حذف دستی در این صفحه نیست.
            </p>
          </div>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleGenerateFromContract}
              className="px-4 py-2 rounded-xl bg-stone-900 dark:bg-amber-600 text-white text-xs font-black cursor-pointer flex items-center gap-1.5"
            >
              <RefreshCw size={14} />
              فراخوانی مجدد از قرارداد و دفتر فنی
            </button>
          </div>
        </div>
      ) : viewMode === 'TABLE_CPM' ? (
        /* High-Density CPM WBS Table */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs tabular-nums">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="py-3 px-4 font-semibold">کد</th>
                  <th className="py-3 px-4 font-semibold">عنوان فعالیت / بسته کاری</th>
                  <th className="py-3 px-3 font-semibold text-center">وزن</th>
                  <th className="py-3 px-3 font-semibold text-center">شروع / پایان مبنا</th>
                  <th className="py-3 px-3 font-semibold text-center">مدت</th>
                  <th className="py-3 px-3 font-semibold text-center">پیش‌نیاز</th>
                  <th className="py-3 px-3 font-semibold text-center">شناوری (TF)</th>
                  <th className="py-3 px-3 font-semibold text-center">برنامه</th>
                  <th className="py-3 px-3 font-semibold text-center">واقعی</th>
                  <th className="py-3 px-3 font-semibold">وضعیت و گیت‌ها</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredNodes.map((node) => {
                  const blocker = blockersByNodeId.get(node.id);
                  const isLumpCapped =
                    contractSummary.contractType === 'LUMP_SUM' &&
                    node.actualProgress >= 95 &&
                    node.actualProgress < 100 &&
                    !node.qcGatePassed;
                  return (
                    <tr
                      key={node.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {node.code}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {node.title}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {node.disciplineTitle || (node.isSummaryTask ? 'خلاصه سطح بالا' : 'گره اجرایی')}
                          {node.milestoneCondition ? ` · شرط مایلستون: ${node.milestoneCondition}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center font-mono">
                        {node.weightPercent}٪
                      </td>
                      <td className="py-3 px-3 text-center font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {node.baselineStartDate} تا {node.baselineEndDate}
                      </td>
                      <td className="py-3 px-3 text-center font-mono whitespace-nowrap">
                        {node.durationDays} روز
                      </td>
                      <td className="py-3 px-3 text-center font-mono text-slate-500 dark:text-slate-400">
                        {node.predecessorCodes || '—'}
                      </td>
                      <td className="py-3 px-3 text-center font-mono whitespace-nowrap">
                        <span
                          className={
                            node.isCriticalPath
                              ? 'font-bold text-rose-600 dark:text-rose-400'
                              : node.isNearCritical
                              ? 'font-semibold text-amber-600 dark:text-amber-400'
                              : 'text-slate-600 dark:text-slate-400'
                          }
                        >
                          {node.totalFloatDays ?? 0} روز{node.isCriticalPath ? ' (بحرانی)' : ''}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center font-mono text-blue-600 dark:text-blue-400">
                        {node.plannedProgress}٪
                      </td>
                      <td className="py-3 px-3 text-center font-mono">
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {node.actualProgress}٪
                        </span>
                        {isLumpCapped && (
                          <span className="block text-[10px] text-amber-600 dark:text-amber-400">
                            سقف ۹۵٪ در انتظار QC
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="space-y-0.5">
                          <span
                            className={`text-[11px] font-semibold ${
                              node.status === 'COMPLETED'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : node.status === 'DELAYED'
                                ? 'text-rose-600 dark:text-rose-400'
                                : node.status === 'IN_PROGRESS'
                                ? 'text-blue-600 dark:text-blue-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {node.status === 'COMPLETED'
                              ? 'تکمیل‌شده'
                              : node.status === 'DELAYED'
                              ? 'دارای تاخیر'
                              : node.status === 'IN_PROGRESS'
                              ? 'در حال اجرا'
                              : 'شروع‌نشده'}
                          </span>
                          {blocker?.hasBlocker && (
                            <div className="text-[10px] text-rose-600 dark:text-rose-400 flex items-center gap-1">
                              <AlertTriangle size={11} />
                              <span>{(Array.isArray(blocker.blockerReasons) && blocker.blockerReasons[0]) || 'دارای مانع اجرایی'}</span>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : viewMode === 'GANTT' ? (
        /* Interactive Gantt Bar & Critical Path View */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3 text-xs">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              نمودار گانت مسیر بحرانی ({contractSummary.initialStartDate} تا {contractSummary.effectiveEndDate})
            </span>
            <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-2 rounded-sm bg-rose-500 inline-block" /> مسیر بحرانی (TF ≤ ۰)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-2 rounded-sm bg-blue-500 inline-block" /> برنامه غیربحرانی
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-2 rounded-sm bg-emerald-500 inline-block" /> پیشرفت واقعی
              </span>
            </div>
          </div>

          <div className="space-y-3 tabular-nums">
            {filteredNodes.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">
                فعالیتی مطابق فیلتر انتخاب‌شده یافت نشد.
              </p>
            ) : (
              filteredNodes.map((node) => {
                const sP = parseShamsiDate(node.earlyStartDate || node.baselineStartDate);
                const eP = parseShamsiDate(node.earlyFinishDate || node.baselineEndDate);
                const sDayRaw = sP ? jalaliToDayNumber(sP.year, sP.month, sP.day) : ganttBounds.minDay;
                const sDay = Number.isFinite(sDayRaw) ? sDayRaw : ganttBounds.minDay;
                const dur = Math.max(1, Number(node.durationDays || 1));
                const eDayRaw = eP ? jalaliToDayNumber(eP.year, eP.month, eP.day) : sDay + dur;
                const eDay = Number.isFinite(eDayRaw) ? eDayRaw : sDay + dur;
                const rawOffset = ((sDay - ganttBounds.minDay) / ganttBounds.spanDays) * 100;
                const offsetPct = Number.isFinite(rawOffset) ? Math.max(0, Math.min(96, rawOffset)) : 0;
                const rawWidth = (Math.max(1, eDay - sDay) / ganttBounds.spanDays) * 100;
                const widthPct = Number.isFinite(rawWidth) ? Math.max(2, Math.min(100 - offsetPct, rawWidth)) : 2;
                const actualPct = Number.isFinite(Number(node.actualProgress))
                  ? Math.min(100, Math.max(0, Number(node.actualProgress)))
                  : 0;
                const plannedPct = Number.isFinite(Number(node.plannedProgress))
                  ? Math.min(100, Math.max(0, Number(node.plannedProgress)))
                  : 0;

                return (
                  <div key={node.id} className="grid grid-cols-12 items-center gap-3 text-xs">
                    <div className="col-span-12 md:col-span-4 truncate">
                      <span className="font-mono text-slate-500 dark:text-slate-400 ml-1.5">{node.code}</span>
                      <span className="font-medium text-slate-800 dark:text-slate-100">{node.title}</span>
                    </div>
                    <div className="col-span-9 md:col-span-6 h-6 bg-slate-100 dark:bg-slate-800 rounded-lg relative overflow-hidden">
                      <div
                        style={{ right: `${offsetPct}%`, width: `${widthPct}%` }}
                        className={`absolute top-1 bottom-1 rounded-md overflow-hidden ${
                          node.isCriticalPath ? 'bg-rose-500/25 border border-rose-500/60' : 'bg-blue-500/25 border border-blue-500/50'
                        }`}
                      >
                        <div
                          style={{ width: `${actualPct}%` }}
                          className="h-full bg-emerald-500/80"
                        />
                      </div>
                    </div>
                    <div className="col-span-3 md:col-span-2 text-left font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {actualPct}٪ / {plannedPct}٪
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : viewMode === 'LOOKAHEAD_30D' ? (
        /* 30-Day Execution Readiness Lookahead */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                برنامه عملیاتی ۳۰ روز آینده (Lookahead: {todayShamsi} تا {lookaheadEndShamsi})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                بررسی آمادگی اجرایی، مجوز کار، آزمایش‌های کنترل کیفیت و تامین مصالح پیش از شروع عملیات
              </p>
            </div>
          </div>

          {lookaheadNodes.length === 0 ? (
            <p className="p-10 text-center text-xs text-slate-400">
              فعالیت ناتمامی در بازه ۳۰ روزه پیش‌رو قرار ندارد.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs tabular-nums">
              {lookaheadNodes.map((node) => {
                const blocker = blockersByNodeId.get(node.id);
                return (
                  <div key={node.id} className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        <span className="font-mono text-slate-500 ml-2">{node.code}</span>
                        {node.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        بازه: {node.baselineStartDate} تا {node.baselineEndDate} · مجوزهای کار فعال: {blocker?.activePermits || 0} · پیشرفت فعلی: {node.actualProgress}٪
                      </div>
                    </div>
                    <div className="shrink-0">
                      {blocker?.hasBlocker ? (
                        <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-semibold">
                          <AlertTriangle size={14} />
                          مسدود: {(Array.isArray(blocker.blockerReasons) ? blocker.blockerReasons : []).join(' · ')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                          <CheckCircle2 size={14} />
                          آماده اجرا (بدون مانع باز)
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* As-Planned vs As-Built Standard Variance Report */
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs tabular-nums">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="py-3 px-4 font-semibold">کد</th>
                  <th className="py-3 px-4 font-semibold">عنوان فعالیت</th>
                  <th className="py-3 px-3 font-semibold text-center">برنامه مبنا (As-Planned)</th>
                  <th className="py-3 px-3 font-semibold text-center">عملکرد / پیش‌بینی (As-Built)</th>
                  <th className="py-3 px-3 font-semibold text-center">مدت مبنا / واقعی</th>
                  <th className="py-3 px-3 font-semibold text-center">انحراف زمانی (روز)</th>
                  <th className="py-3 px-3 font-semibold text-center">پیشرفت واقعی</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {asPlannedRows.map((row) => (
                  <tr key={row.nodeId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono">{row.code}</td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                      {row.title}
                      {row.isCriticalPath && (
                        <span className="mr-2 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                          مسیر بحرانی
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center font-mono text-[11px] text-slate-500">
                      {row.baselineStart} تا {row.baselineEnd}
                    </td>
                    <td className="py-3 px-3 text-center font-mono text-[11px] text-slate-800 dark:text-slate-200">
                      {row.actualOrForecastStart} تا {row.actualOrForecastEnd}
                    </td>
                    <td className="py-3 px-3 text-center font-mono">
                      {row.baselineDurationDays} / {row.actualDurationDays} روز
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-bold">
                      <span
                        className={
                          row.varianceDays > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : row.varianceDays < 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-500'
                        }
                      >
                        {row.varianceDays > 0 ? `+${row.varianceDays} روز تاخیر` : `${row.varianceDays} روز`}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-center font-mono font-semibold">
                      {row.actualProgress}٪
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Baseline Governance Lock Modal */}
      {isBaselineModalOpen && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm">
          <form
            onSubmit={handleLockBaseline}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-[2rem] shadow-2xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-stone-200 dark:border-slate-800 pb-3">
              <h3 className="text-base font-black text-stone-900 dark:text-slate-100">
                ثبت و قفل خط مبنا (Baseline Governance)
              </h3>
              <button
                type="button"
                onClick={() => setIsBaselineModalOpen(false)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-600 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div>
              <label className="block font-bold text-stone-700 dark:text-slate-300 mb-1">مبنای قانونی صدور / بازنگری خط مبنا</label>
              <select
                value={blTrigger}
                onChange={(e) => setBlTrigger(e.target.value as BaselineLegalTrigger)}
                className="w-full px-3 py-2.5 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-stone-900 dark:text-slate-100 outline-none"
              >
                <option value="INITIAL_CONTRACT">برنامه زمان‌بندی مبنای اولیه قرارداد</option>
                <option value="ARTICLE_30_EOT">ماده ۳۰ (تمدید مدت پیمان از لایحه تاخیرات مصوب)</option>
                <option value="ARTICLE_29_VARIATION">ماده ۲۹ (تغییر مقادیر و ابلاغیه کار جدید)</option>
                <option value="MANUAL_SUPERVISOR_UNLOCK">مجوز بازگشایی نظارت / پس از خاتمه مدت اولیه</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-stone-700 dark:text-slate-300 mb-1">عنوان نسخه</label>
                <input
                  type="text"
                  value={blTitle}
                  onChange={(e) => setBlTitle(e.target.value)}
                  placeholder="مثال: خط مبنای مصوب دوره اول"
                  className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-stone-900 dark:text-slate-100 outline-none"
                />
              </div>
              <div>
                <label className="block font-bold text-stone-700 dark:text-slate-300 mb-1">شماره ابلاغیه / نامه مرجع</label>
                <input
                  type="text"
                  value={blRefNumber}
                  onChange={(e) => setBlRefNumber(e.target.value)}
                  placeholder="شماره مصوبه ماده ۲۹ یا ۳۰"
                  className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-stone-900 dark:text-slate-100 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-stone-700 dark:text-slate-300 mb-1">توضیحات</label>
              <textarea
                rows={2}
                value={blDescription}
                onChange={(e) => setBlDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-stone-900 dark:text-slate-100 outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsBaselineModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-300 font-bold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-stone-900 dark:bg-amber-600 text-white font-black cursor-pointer"
              >
                قفل و ثبت خط مبنا
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
