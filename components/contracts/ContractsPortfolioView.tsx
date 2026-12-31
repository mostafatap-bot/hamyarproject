import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowUpDown,
  BookOpen,
  Building2,
  CheckCircle2,
  Database,
  DollarSign,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  FolderKanban,
  Lock,
  MapPin,
  MoreHorizontal,
  Plus,
  Printer,
  RotateCcw,
  Scale,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { ContractWarranty, Project } from '../../types';
import { ContractDependencyInfo } from './ContractSafeDeleteModal';
import { ContractGuaranteeRetentionStatus } from '../../services/contractLegalMetricsService';

export type PortfolioCurrency = 'ریال' | 'تومان';
export type RiskFilterType = 'ALL' | 'WARRANTIES' | 'ARTICLE29' | 'WBS';
export type ContractSortType = 'NEWEST' | 'BUDGET_DESC' | 'RISK_DESC' | 'SPI_ASC';
export type ArchiveScopeType = 'ACTIVE' | 'ARCHIVED';

export interface ProjectFinancialMetrics {
  canonicalType?: 'UNIT_PRICE' | 'CBS' | 'LUMP_SUM' | 'COST_PLUS';
  legalFrameworkLabel?: string;
  legalShortBadge?: string;
  maxVariationCeilingPct?: number;
  showClauseC10?: boolean;
  isAdjustmentAllowed?: boolean;
  initialBudget: number;
  baseBudget: number;
  revisionsDelta: number;
  approvedRevisionsCount?: number;
  pendingRevisionsCount?: number;
  pendingRevisionsDelta?: number;
  positiveRevs: number;
  negativeRevs: number;
  newWorkDelta: number;
  adjustmentDelta: number;
  currentCeiling: number;
  positivePct: number;
  negativePct: number;
  newWorkPct: number;
  netPct: number;
  maxCeiling25: number;
  minFloor25: number;
  gmpCeiling?: number;
  gmpUtilizationPct?: number;
  revolvingFundAmount?: number;
  managementFeePercent?: number;
  fixedMonthlyFeeAmount?: number;
  deductionsOnFeeOnly?: boolean;
  isNewWorkOver10: boolean;
  isOver25: boolean;
  isNear25: boolean;
  ceilingUsagePct?: number;
  ceilingSummaryText?: string;
  certifiedWork: number;
  inProgressWork?: number;
  remainingBacklog: number;
  performanceBondPct?: number;
  retentionPct?: number;
  vatPct?: number;
}

export interface ProjectTimeEvmMetrics {
  startDate: string;
  initialEndDate: string;
  currentEndDate: string;
  initialDuration: number;
  extensionDays: number;
  totalDuration: number;
  elapsedDays: number;
  remainingDays: number;
  elapsedPct: number;
  wbsRowCount: number;
  wbsTotalWeight: number;
  isWbsBalanced: boolean;
  plannedProgress: number;
  actualProgress: number;
  spi: number;
}

export interface WarrantyStatusInfo {
  daysLeft: number;
  label: string;
  tone: 'valid' | 'warning' | 'expired' | 'released';
}

export interface ProjectRowMetrics {
  fin: ProjectFinancialMetrics;
  tm: ProjectTimeEvmMetrics;
  expiringWarrantyCount: number;
  depSummary: ContractDependencyInfo;
}

export interface PortfolioMetricsSummary {
  totalInitial: number;
  totalRevisions: number;
  totalCeiling: number;
  totalCertified: number;
  totalInProgressWork?: number;
  totalBacklog: number;
  totalRetentionHeld?: number;
  activeCount: number;
  nonArchivedCount: number;
  archivedCount: number;
  totalWarranties: number;
  totalWarrantyValue: number;
  hasMixedCurrencies: boolean;
  expiringWarranties: { project: Project; warranty: ContractWarranty; info: WarrantyStatusInfo }[];
  highVariationProjects: { project: Project; fin: ProjectFinancialMetrics }[];
  unbalancedWbsProjects: { project: Project; tm: ProjectTimeEvmMetrics }[];
  guaranteeTrackingItems?: { project: Project; guarantee: ContractGuaranteeRetentionStatus }[];
  typeDistribution: { key: string; label: string; count: number; ceiling: number }[];
  avgPlanned: number;
  avgActual: number;
  portfolioSpi: number;
  portfolioCpi?: number | null;
}

interface ContractsPortfolioViewProps {
  displayedProjects: Project[];
  filteredProjects: Project[];
  projectMetricsMap: Map<string, ProjectRowMetrics>;
  portfolioMetrics: PortfolioMetricsSummary;
  mainViewTab: 'registry' | 'dashboard' | 'governance' | 'my_requests';
  setMainViewTab: (tab: 'registry' | 'dashboard' | 'governance' | 'my_requests') => void;
  archiveScope: ArchiveScopeType;
  setArchiveScope: (scope: ArchiveScopeType) => void;
  portfolioCurrency: PortfolioCurrency;
  setPortfolioCurrency: (cur: PortfolioCurrency) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  filterContractType: string;
  setFilterContractType: (t: string) => void;
  filterStatus: string;
  setFilterStatus: (s: string) => void;
  riskFilter: RiskFilterType;
  setRiskFilter: (r: RiskFilterType) => void;
  sortBy: ContractSortType;
  setSortBy: (s: ContractSortType) => void;
  canCreate: boolean;
  canAssignProjectOrgs: boolean;
  isSystemAdmin: boolean;
  pendingApprovalCount?: number;
  pendingChangeRequestCount?: number;
  pendingRequestByProjectId?: Map<string, { type: string; diffCount: number }>;
  governanceViewContent?: React.ReactNode;
  showMyRequestsTab?: boolean;
  myRequestsCount?: number;
  myRequestsViewContent?: React.ReactNode;
  onQuickApproveContract?: (p: Project) => void;
  onOpenContract360?: (p: Project) => void;
  normalizeCurrencyUnit: (raw?: string) => PortfolioCurrency;
  getContractTypeLabel: (type?: string) => string;
  getContractStatusMeta: (status?: string) => { label: string; dotClass: string; textClass: string };
  getWarrantyStatusInfo: (w: ContractWarranty) => WarrantyStatusInfo;
  resolveParticipatingOrgs: (p: Project) => {
    employerOrg?: { name: string } | null;
    contractorOrg?: { name: string } | null;
    consultantOrg?: { name: string } | null;
  };
  onCreateNew: () => void;
  onEditProject: (p: Project) => void;
  onPrintProject: (p: Project) => void;
  onAssignOrgs: (p: Project) => void;
  onRequestArchiveToggle: (p: Project) => void;
  onRequestDelete: (p: Project) => void;
  onExportExcel: () => void;
  onExportSingleContractBackup: (p: Project) => void;
  onExportAllContractsBackup: () => void;
  onOpenImportBackupModal: () => void;
}

interface PortalMenuState {
  project: Project;
  top: number;
  left: number;
}

interface BackupMenuPos {
  top: number;
  left: number;
}

const getWarrantyTypeLabel = (type?: string): string => {
  switch (type) {
    case 'PERFORMANCE_BOND':
      return 'ضمانت‌نامه حسن انجام تعهدات';
    case 'ADVANCE_PAYMENT':
      return 'ضمانت‌نامه پیش‌پرداخت';
    case 'INSURANCE_CAR':
      return 'بیمه تمام‌خطر پیمانکاران (CAR)';
    case 'THIRD_PARTY_INSURANCE':
      return 'بیمه مسئولیت مدنی و اشخاص ثالث';
    case 'BID_BOND':
      return 'ضمانت‌نامه شرکت در مناقصه';
    default:
      return 'ضمانت‌نامه استرداد کسورات';
  }
};

export const ContractsPortfolioView: React.FC<ContractsPortfolioViewProps> = ({
  displayedProjects,
  filteredProjects,
  projectMetricsMap,
  portfolioMetrics,
  mainViewTab,
  setMainViewTab,
  archiveScope,
  setArchiveScope,
  portfolioCurrency,
  setPortfolioCurrency,
  searchQuery,
  setSearchQuery,
  filterContractType,
  setFilterContractType,
  filterStatus,
  setFilterStatus,
  riskFilter,
  setRiskFilter,
  sortBy,
  setSortBy,
  canCreate,
  canAssignProjectOrgs,
  isSystemAdmin,
  pendingApprovalCount = 0,
  pendingChangeRequestCount = 0,
  pendingRequestByProjectId,
  governanceViewContent,
  showMyRequestsTab = false,
  myRequestsCount = 0,
  myRequestsViewContent,
  onQuickApproveContract,
  onOpenContract360,
  normalizeCurrencyUnit,
  getContractTypeLabel,
  getContractStatusMeta,
  getWarrantyStatusInfo,
  resolveParticipatingOrgs,
  onCreateNew,
  onEditProject,
  onPrintProject,
  onAssignOrgs,
  onRequestArchiveToggle,
  onRequestDelete,
  onExportExcel,
  onExportSingleContractBackup,
  onExportAllContractsBackup,
  onOpenImportBackupModal,
}) => {
  const [rowMenu, setRowMenu] = useState<PortalMenuState | null>(null);
  const [backupMenuPos, setBackupMenuPos] = useState<BackupMenuPos | null>(null);

  // Close portal menus on outside click, Escape, scroll, or resize
  useEffect(() => {
    if (!rowMenu && !backupMenuPos) return;
    const closeAll = () => {
      setRowMenu(null);
      setBackupMenuPos(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAll();
    };
    window.addEventListener('click', closeAll);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', closeAll);
    window.addEventListener('scroll', closeAll, true);
    return () => {
      window.removeEventListener('click', closeAll);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', closeAll);
      window.removeEventListener('scroll', closeAll, true);
    };
  }, [rowMenu, backupMenuPos]);

  const handleOpenRowMenu = (e: React.MouseEvent<HTMLButtonElement>, project: Project) => {
    e.stopPropagation();
    setBackupMenuPos(null);
    if (rowMenu?.project.id === project.id) {
      setRowMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 224;
    const estimatedMenuHeight = isSystemAdmin ? 245 : 195;
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow >= estimatedMenuHeight + 12
        ? rect.bottom + 6
        : Math.max(12, rect.top - estimatedMenuHeight - 6);
    const left = Math.min(
      Math.max(12, rect.left),
      Math.max(12, window.innerWidth - menuWidth - 12)
    );
    setRowMenu({ project, top, left });
  };

  const handleOpenBackupMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setRowMenu(null);
    if (backupMenuPos) {
      setBackupMenuPos(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 240;
    const top = rect.bottom + 6;
    const left = Math.min(
      Math.max(12, rect.left),
      Math.max(12, window.innerWidth - menuWidth - 12)
    );
    setBackupMenuPos({ top, left });
  };

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    filterContractType !== 'ALL' ||
    filterStatus !== 'ALL' ||
    riskFilter !== 'ALL' ||
    sortBy !== 'NEWEST';

  const handleClearFilters = () => {
    setSearchQuery('');
    setFilterContractType('ALL');
    setFilterStatus('ALL');
    setRiskFilter('ALL');
    setSortBy('NEWEST');
  };

  const toggleRisk = (target: RiskFilterType) => {
    setRiskFilter(riskFilter === target ? 'ALL' : target);
  };

  const hasAnyRisk =
    portfolioMetrics.expiringWarranties.length > 0 ||
    portfolioMetrics.highVariationProjects.length > 0 ||
    portfolioMetrics.unbalancedWbsProjects.length > 0;

  const filteredWarranties = filteredProjects.flatMap((p) =>
    (p.warranties || []).map((w) => ({
      p,
      w,
      info: getWarrantyStatusInfo(w),
    }))
  );

  filteredWarranties.sort((a, b) => {
    const rank = (tone: WarrantyStatusInfo['tone']) =>
      tone === 'expired' ? 0 : tone === 'warning' ? 1 : tone === 'valid' ? 2 : 3;
    const diff = rank(a.info.tone) - rank(b.info.tone);
    if (diff !== 0) return diff;
    return a.info.daysLeft - b.info.daysLeft;
  });

  const activeRowMetrics = rowMenu ? projectMetricsMap.get(rowMenu.project.id) : undefined;

  return (
    <div className="space-y-3.5">
      {/* 1. COMPACT COMMAND HEADER + KPI STRIP (Currency switcher merged into header to save vertical height) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-stone-100 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 bg-amber-500 text-stone-950 rounded-xl flex items-center justify-center shrink-0">
              <Building2 size={18} strokeWidth={2.4} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-black text-stone-900 dark:text-white tracking-tight truncate">
                مدیریت قراردادها و پیمان‌ها
              </h2>
              <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap tabular-nums">
                <span>{portfolioMetrics.nonArchivedCount.toLocaleString('fa-IR')} پیمان جاری</span>
                {portfolioMetrics.archivedCount > 0 && (
                  <>
                    <span className="text-stone-300 dark:text-slate-600">·</span>
                    <span>{portfolioMetrics.archivedCount.toLocaleString('fa-IR')} بایگانی‌شده</span>
                  </>
                )}
                {portfolioMetrics.hasMixedCurrencies && (
                  <>
                    <span className="text-stone-300 dark:text-slate-600">·</span>
                    <span className="text-amber-700 dark:text-amber-400">
                      هم‌تراز با {portfolioCurrency}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Compact Portfolio Currency Toggle */}
            <div
              className="inline-flex bg-stone-100 dark:bg-slate-800 p-0.5 rounded-lg border border-stone-200/70 dark:border-slate-700"
              title="واحد نمایش شاخص‌های تجمیعی پرتفوی"
            >
              {(['ریال', 'تومان'] as PortfolioCurrency[]).map((unit) => (
                <button
                  key={unit}
                  type="button"
                  onClick={() => setPortfolioCurrency(unit)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-black transition-colors cursor-pointer whitespace-nowrap ${
                    portfolioCurrency === unit
                      ? 'bg-white dark:bg-slate-700 text-stone-900 dark:text-white shadow-xs'
                      : 'text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
                  }`}
                >
                  {unit}
                </button>
              ))}
            </div>

            {/* Segmented View Mode Switcher */}
            <div className="flex bg-stone-100 dark:bg-slate-800 p-0.5 rounded-xl border border-stone-200/70 dark:border-slate-700/80">
              <button
                type="button"
                onClick={() => setMainViewTab('registry')}
                className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  mainViewTab === 'registry'
                    ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950'
                    : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                <BookOpen size={13} />
                <span>فهرست قراردادها</span>
              </button>
              <button
                type="button"
                onClick={() => setMainViewTab('dashboard')}
                className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  mainViewTab === 'dashboard'
                    ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950'
                    : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                <TrendingUp size={13} />
                <span>داشبورد و رادار</span>
              </button>
              {isSystemAdmin && (
                <button
                  type="button"
                  onClick={() => setMainViewTab('governance')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    mainViewTab === 'governance'
                      ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                  }`}
                >
                  <ShieldCheck size={13} />
                  <span>تأیید و گزارش تغییرات</span>
                  {pendingApprovalCount + pendingChangeRequestCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-mono tabular-nums">
                      {(pendingApprovalCount + pendingChangeRequestCount).toLocaleString('fa-IR')}
                    </span>
                  )}
                </button>
              )}
              {!isSystemAdmin && showMyRequestsTab && (
                <button
                  type="button"
                  onClick={() => setMainViewTab('my_requests')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    mainViewTab === 'my_requests'
                      ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950'
                      : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                  }`}
                >
                  <Send size={13} />
                  <span>درخواست‌های من</span>
                  {myRequestsCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md bg-amber-600 text-white text-[10px] font-mono tabular-nums">
                      {myRequestsCount.toLocaleString('fa-IR')}
                    </span>
                  )}
                </button>
              )}
            </div>

            {canCreate && (
              <button
                type="button"
                onClick={onCreateNew}
                className="flex items-center justify-center gap-1.5 bg-amber-500 hover:bg-amber-600 text-stone-950 px-3.5 py-2 rounded-xl transition-colors font-black text-xs cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus size={15} strokeWidth={2.8} />
                <span>ثبت قرارداد جدید</span>
              </button>
            )}
          </div>
        </div>

        {/* Compact 4-Column Flat KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-100 dark:divide-slate-800">
          <div className="px-4 py-3 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between text-[11px] font-bold text-stone-500 dark:text-slate-400">
              <span>سقف جاری پیمان‌ها</span>
              <DollarSign size={14} className="text-amber-600 dark:text-amber-400" />
            </div>
            <div className="text-sm font-black font-mono text-stone-900 dark:text-white tabular-nums">
              {portfolioMetrics.totalCeiling.toLocaleString('fa-IR')}{' '}
              <span className="text-[10px] font-sans font-bold text-stone-500 dark:text-slate-400">
                {portfolioCurrency}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-stone-500 dark:text-slate-400 tabular-nums">
              <span className="truncate">اولیه: {portfolioMetrics.totalInitial.toLocaleString('fa-IR')}</span>
              {portfolioMetrics.totalRevisions !== 0 && (
                <span
                  className={`font-mono font-black shrink-0 ${
                    portfolioMetrics.totalRevisions > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {portfolioMetrics.totalRevisions > 0 ? '+' : ''}
                  {portfolioMetrics.totalRevisions.toLocaleString('fa-IR')}
                </span>
              )}
            </div>
          </div>

          <div className="px-4 py-3 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between text-[11px] font-bold text-stone-500 dark:text-slate-400">
              <span>کارکرد تأییدشده، WIP و مانده</span>
              <Scale size={14} className="text-sky-600 dark:text-sky-400" />
            </div>
            <div className="text-sm font-black font-mono text-sky-700 dark:text-sky-400 tabular-nums">
              {portfolioMetrics.totalCertified.toLocaleString('fa-IR')}{' '}
              <span className="text-[10px] font-sans font-bold text-stone-500 dark:text-slate-400">
                {portfolioCurrency}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-stone-500 dark:text-slate-400 tabular-nums">
              <span className="truncate">مانده: {portfolioMetrics.totalBacklog.toLocaleString('fa-IR')}</span>
              {(portfolioMetrics.totalInProgressWork || 0) > 0 && (
                <span className="text-amber-700 dark:text-amber-400 font-black shrink-0" title="کارکرد در جریان رسیدگی (تأیید نهایی نشده)">
                  WIP: {Number(portfolioMetrics.totalInProgressWork).toLocaleString('fa-IR')}
                </span>
              )}
            </div>
          </div>

          <div className="px-4 py-3 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between text-[11px] font-bold text-stone-500 dark:text-slate-400">
              <span>پیشرفت و شاخص EVM پرتفوی</span>
              <Activity size={14} className="text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <div className="text-sm font-black font-mono text-stone-900 dark:text-white tabular-nums">
                {portfolioMetrics.avgActual}٪{' '}
                <span className="text-[10px] font-sans font-bold text-stone-400 dark:text-slate-500">
                  از {portfolioMetrics.avgPlanned}٪
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-mono font-black tabular-nums">
                <span
                  className={
                    portfolioMetrics.portfolioSpi >= 0.95
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : portfolioMetrics.portfolioSpi >= 0.8
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400'
                  }
                >
                  SPI {portfolioMetrics.portfolioSpi}
                </span>
                {portfolioMetrics.portfolioCpi !== undefined && portfolioMetrics.portfolioCpi !== null && (
                  <>
                    <span className="text-stone-300 dark:text-slate-600">·</span>
                    <span
                      className={
                        portfolioMetrics.portfolioCpi >= 0.95
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : portfolioMetrics.portfolioCpi >= 0.85
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }
                      title="شاخص عملکرد هزینه پرتفوی (EV ÷ AC)"
                    >
                      CPI {portfolioMetrics.portfolioCpi}
                    </span>
                  </>
                )}
              </div>
            </div>
            <div className="w-full bg-stone-200 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
              <div
                className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, portfolioMetrics.avgActual)}%` }}
              />
            </div>
          </div>

          <div className="px-4 py-3 flex flex-col justify-between gap-1">
            <div className="flex items-center justify-between text-[11px] font-bold text-stone-500 dark:text-slate-400">
              <span>تضامین و بیمه‌نامه‌ها</span>
              <ShieldCheck size={14} className="text-violet-600 dark:text-violet-400" />
            </div>
            <div className="text-sm font-black font-mono text-stone-900 dark:text-white tabular-nums">
              {portfolioMetrics.totalWarranties.toLocaleString('fa-IR')}{' '}
              <span className="text-[10px] font-sans font-bold text-stone-500 dark:text-slate-400">
                سند فعال
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] font-bold tabular-nums">
              <span className="text-stone-500 dark:text-slate-400 truncate">
                ارزش: {portfolioMetrics.totalWarrantyValue.toLocaleString('fa-IR')}
              </span>
              {portfolioMetrics.expiringWarranties.length > 0 ? (
                <button
                  type="button"
                  onClick={() => toggleRisk('WARRANTIES')}
                  className="text-rose-600 dark:text-rose-400 font-black hover:underline shrink-0 cursor-pointer"
                >
                  {portfolioMetrics.expiringWarranties.length.toLocaleString('fa-IR')} هشدار
                </button>
              ) : (
                <span className="text-emerald-600 dark:text-emerald-400 font-black shrink-0">بدون ریسک</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 1B. SYSTEM_ADMIN LIVE GOVERNANCE ALERT BANNER */}
      {isSystemAdmin &&
        mainViewTab !== 'governance' &&
        pendingApprovalCount + pendingChangeRequestCount > 0 && (
          <div className="bg-amber-50/95 dark:bg-amber-950/35 border border-amber-300/80 dark:border-amber-700/70 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs font-bold text-amber-950 dark:text-amber-100">
              <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                هشدار حاکمیتی مدیر کل سیستم:{' '}
                {pendingApprovalCount > 0 && (
                  <strong className="font-black">
                    {pendingApprovalCount.toLocaleString('fa-IR')} قرارداد جدید در انتظار تأیید شروع
                  </strong>
                )}
                {pendingApprovalCount > 0 && pendingChangeRequestCount > 0 && ' · '}
                {pendingChangeRequestCount > 0 && (
                  <strong className="font-black">
                    {pendingChangeRequestCount.toLocaleString('fa-IR')} درخواست ویرایش / بایگانی در انتظار بررسی تغییرات
                  </strong>
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMainViewTab('governance')}
              className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ShieldCheck size={14} />
              <span>بررسی و مشاهده جزئیات تغییرات</span>
            </button>
          </div>
        )}

      {/* 2. COMPACT INTERACTIVE RISK FILTER STRIP */}
      {mainViewTab !== 'governance' && mainViewTab !== 'my_requests' && hasAnyRisk && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 text-xs">
          <span className="text-[11px] font-black text-stone-500 dark:text-slate-400 flex items-center gap-1.5 ml-1">
            <AlertTriangle size={13} className="text-amber-600 dark:text-amber-400" />
            <span>فیلتر ریسک:</span>
          </span>

          {portfolioMetrics.expiringWarranties.length > 0 && (
            <button
              type="button"
              onClick={() => toggleRisk('WARRANTIES')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                riskFilter === 'WARRANTIES'
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-rose-50/80 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70 hover:bg-rose-100 dark:hover:bg-rose-950/50'
              }`}
            >
              <ShieldCheck size={12} />
              <span>تضامین در معرض انقضا ({portfolioMetrics.expiringWarranties.length.toLocaleString('fa-IR')})</span>
            </button>
          )}

          {portfolioMetrics.highVariationProjects.length > 0 && (
            <button
              type="button"
              onClick={() => toggleRisk('ARTICLE29')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                riskFilter === 'ARTICLE29'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-amber-50/80 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-950/50'
              }`}
            >
              <Scale size={12} />
              <span>هشدار ماده ۲۹ ({portfolioMetrics.highVariationProjects.length.toLocaleString('fa-IR')})</span>
            </button>
          )}

          {portfolioMetrics.unbalancedWbsProjects.length > 0 && (
            <button
              type="button"
              onClick={() => toggleRisk('WBS')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-black flex items-center gap-1.5 border transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                riskFilter === 'WBS'
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-sky-50/80 dark:bg-sky-950/30 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800/70 hover:bg-sky-100 dark:hover:bg-sky-950/50'
              }`}
            >
              <FolderKanban size={12} />
              <span>عدم تراز WBS ({portfolioMetrics.unbalancedWbsProjects.length.toLocaleString('fa-IR')})</span>
            </button>
          )}

          {riskFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => setRiskFilter('ALL')}
              className="mr-auto text-[11px] font-bold text-stone-500 hover:text-stone-900 dark:text-slate-400 dark:hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <X size={13} />
              <span>لغو فیلتر</span>
            </button>
          )}
        </div>
      )}

      {/* 3. UNIFIED TOOLBAR: ACTIVE/ARCHIVE SCOPE + SEARCH + FILTERS + SORT + EXCEL + SYSTEM_ADMIN BACKUP */}
      {mainViewTab !== 'governance' && mainViewTab !== 'my_requests' && (
      <div className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-stone-200/80 dark:border-slate-800 flex flex-col gap-2.5">
        <div className="flex flex-col xl:flex-row items-stretch xl:items-center gap-2">
          {/* Active vs Archived Scope Switcher */}
          <div className="flex bg-stone-100 dark:bg-slate-800 p-0.5 rounded-xl border border-stone-200/70 dark:border-slate-700/80 shrink-0 self-start xl:self-auto">
            <button
              type="button"
              onClick={() => {
                setArchiveScope('ACTIVE');
                if (filterStatus === 'ARCHIVED') setFilterStatus('ALL');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                archiveScope === 'ACTIVE'
                  ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                  : 'text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
              }`}
            >
              <span>پیمان‌های جاری</span>
              <span className="font-mono text-[11px] text-amber-700 dark:text-amber-400">
                ({portfolioMetrics.nonArchivedCount.toLocaleString('fa-IR')})
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setArchiveScope('ARCHIVED');
                setFilterStatus('ALL');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                archiveScope === 'ARCHIVED'
                  ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                  : 'text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
              }`}
            >
              <Archive size={13} />
              <span>بایگانی‌شده</span>
              <span className="font-mono text-[11px] text-stone-500 dark:text-slate-400">
                ({portfolioMetrics.archivedCount.toLocaleString('fa-IR')})
              </span>
            </button>
          </div>

          {/* Search Input */}
          <div className="relative flex-1 min-w-[200px]">
            <Search size={15} className="absolute right-3 top-2.5 text-stone-400" />
            <input
              type="text"
              placeholder="جستجوی شماره قرارداد، عنوان، کارفرما، پیمانکار، مشاور..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pr-9 pl-7 py-2 bg-stone-50 dark:bg-slate-800/80 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-2.5 top-2.5 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label="پاک کردن جستجو"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Filters, Sort, Excel, System Admin Backup */}
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1 bg-stone-50 dark:bg-slate-800/80 px-2.5 py-2 rounded-xl border border-stone-200 dark:border-slate-700">
              <Filter size={12} className="text-stone-400 shrink-0" />
              <select
                value={filterContractType}
                onChange={(e) => setFilterContractType(e.target.value)}
                className="bg-transparent text-xs font-bold text-stone-800 dark:text-slate-100 outline-none cursor-pointer"
                aria-label="فیلتر الگوی پیمان"
              >
                <option value="ALL">همه الگوها</option>
                <option value="فهرست بهایی">فهرست بهایی</option>
                <option value="CBS">ساختار شکست (CBS)</option>
                <option value="LUMP_SUM">سرجمع (مقطوع)</option>
                <option value="COST_PLUS">مدیریت پیمان</option>
              </select>
            </div>

            {archiveScope === 'ACTIVE' && (
              <div className="flex items-center bg-stone-50 dark:bg-slate-800/80 px-2.5 py-2 rounded-xl border border-stone-200 dark:border-slate-700">
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="bg-transparent text-xs font-bold text-stone-800 dark:text-slate-100 outline-none cursor-pointer"
                  aria-label="فیلتر وضعیت پیمان"
                >
                  <option value="ALL">همه وضعیت‌ها</option>
                  <option value="REGISTERED">ثبت اولیه</option>
                  <option value="ACTIVE">ابلاغ و فعال</option>
                  <option value="PENDING">تعلیق شده</option>
                  <option value="COMPLETED">تحویل / تکمیل</option>
                </select>
              </div>
            )}

            <div className="flex items-center gap-1 bg-stone-50 dark:bg-slate-800/80 px-2.5 py-2 rounded-xl border border-stone-200 dark:border-slate-700">
              <ArrowUpDown size={12} className="text-stone-400 shrink-0" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as ContractSortType)}
                className="bg-transparent text-xs font-bold text-stone-800 dark:text-slate-100 outline-none cursor-pointer"
                aria-label="مرتب‌سازی قراردادها"
              >
                <option value="NEWEST">جدیدترین</option>
                <option value="BUDGET_DESC">بیشترین سقف مالی</option>
                <option value="RISK_DESC">بیشترین ریسک ماده ۲۹</option>
                <option value="SPI_ASC">کمترین شاخص SPI</option>
              </select>
            </div>

            <button
              type="button"
              onClick={onExportExcel}
              className="px-2.5 py-2 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-stone-50 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="خروجی اکسل از فهرست فیلترشده فعلی"
            >
              <FileSpreadsheet size={14} className="text-emerald-600 dark:text-emerald-400" />
              <span>اکسل</span>
            </button>

            {isSystemAdmin && (
              <button
                type="button"
                onClick={handleOpenBackupMenu}
                className="px-2.5 py-2 rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50/80 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-950/50 text-amber-900 dark:text-amber-300 text-xs font-black flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="پشتیبان‌گیری و وارد کردن پشتیبان قراردادها (اختصاصی مدیر کل سیستم)"
              >
                <Database size={14} />
                <span>پشتیبان / بازیابی</span>
              </button>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="px-2.5 py-2 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <X size={13} />
                <span>پاک‌سازی</span>
              </button>
            )}
          </div>
        </div>
      </div>
      )}

      {/* 4A. CONTRACT REGISTRY VIEW (Full-Width Zero-Scroll Desktop Table + Mobile Cards) */}
      {mainViewTab === 'registry' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 text-right min-h-[300px] flex flex-col">
          {filteredProjects.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 md:p-14 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                {archiveScope === 'ARCHIVED' ? <Archive size={26} /> : <FileText size={26} />}
              </div>
              <div className="max-w-md mx-auto space-y-1.5">
                <h3 className="text-sm font-black text-stone-900 dark:text-white">
                  {archiveScope === 'ARCHIVED'
                    ? 'هیچ قرارداد بایگانی‌شده‌ای وجود ندارد'
                    : displayedProjects.length === 0
                      ? 'هنوز هیچ قراردادی در سامانه ثبت نشده است'
                      : 'قراردادی با فیلترهای انتخابی یافت نشد'}
                </h3>
                <p className="text-xs font-bold text-stone-500 dark:text-slate-400 leading-relaxed">
                  {archiveScope === 'ARCHIVED'
                    ? 'قراردادهایی که بایگانی شوند در این بخش نگهداری می‌شوند و در هر زمان بدون از دست رفتن سوابق قابل بازگردانی به سیستم هستند.'
                    : displayedProjects.length === 0
                      ? 'قراردادهای فهرست‌بهایی، ساختار شکست (CBS)، سرجمع و مدیریت پیمان را همراه با تضامین، الحاقیه‌ها و زمان‌بندی ثبت کنید.'
                      : 'برای مشاهده همه قراردادها، فیلترهای جستجو یا ریسک فعال را پاک کنید.'}
                </p>
              </div>
              {archiveScope === 'ARCHIVED' ? (
                <button
                  type="button"
                  onClick={() => setArchiveScope('ACTIVE')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-100 rounded-xl text-xs font-black transition-colors cursor-pointer"
                >
                  <span>بازگشت به پیمان‌های جاری</span>
                </button>
              ) : displayedProjects.length === 0 && canCreate ? (
                <button
                  type="button"
                  onClick={onCreateNew}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black transition-colors cursor-pointer"
                >
                  <Plus size={16} />
                  <span>ثبت اولین قرارداد</span>
                </button>
              ) : hasActiveFilters ? (
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-100 rounded-xl text-xs font-black transition-colors cursor-pointer"
                >
                  <X size={14} />
                  <span>پاک‌سازی فیلترها</span>
                </button>
              ) : null}
            </div>
          ) : (
            <>
              {/* Desktop 6-Column Fixed-Layout Table (ZERO overflow-x-auto, Portal overflow menu) */}
              <div className="hidden lg:block w-full">
                <table className="w-full table-fixed text-right border-collapse">
                  <thead>
                    <tr className="bg-stone-50/90 dark:bg-slate-800/70 border-b border-stone-200/80 dark:border-slate-800 text-[11px] font-black text-stone-500 dark:text-slate-400">
                      <th className="py-3 px-4 w-[25%]">قرارداد و الگو</th>
                      <th className="py-3 px-3 w-[19%]">ارکان پیمان</th>
                      <th className="py-3 px-3 w-[20%]">سقف مالی و ماده ۲۹</th>
                      <th className="py-3 px-3 w-[15%]">پیشرفت و زمان‌بندی</th>
                      <th className="py-3 px-3 w-[11%]">وضعیت و سلامت</th>
                      <th className="py-3 px-3 w-[10%] text-center">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800 text-xs">
                    {filteredProjects.map((p) => {
                      const rowMetrics = projectMetricsMap.get(p.id);
                      if (!rowMetrics) return null;
                      const { fin, tm, expiringWarrantyCount } = rowMetrics;
                      const statusMeta = getContractStatusMeta(p.status);
                      const unit = normalizeCurrencyUnit(p.currency);
                      const linked = resolveParticipatingOrgs(p);
                      const warrantiesCount = (p.warranties || []).length;
                      const isArchived = p.status === 'ARCHIVED';
                      const employerDisplay = p.employerName || linked.employerOrg?.name || '—';
                      const contractorDisplay = p.contractorName || linked.contractorOrg?.name || '—';
                      const consultantDisplay = p.consultantName || linked.consultantOrg?.name || '—';

                      return (
                        <tr
                          key={p.id}
                          className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          {/* Col 1: Contract & Pattern */}
                          <td className="py-4 px-4 align-top">
                            <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-bold">
                              <span className="font-mono font-black text-amber-700 dark:text-amber-400 tabular-nums">
                                {p.contractNumber || `PRJ-${p.id.toUpperCase().substring(0, 4)}`}
                              </span>
                              <span className="text-stone-300 dark:text-slate-600">·</span>
                              <span className="text-stone-600 dark:text-slate-300 truncate">
                                {getContractTypeLabel(p.contractType)}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => onOpenContract360?.(p)}
                              className="text-right text-xs font-black text-stone-900 dark:text-white hover:text-amber-700 dark:hover:text-amber-400 mt-1 leading-snug line-clamp-2 transition-colors cursor-pointer block w-full"
                              title={`مشاهده پرونده ۳۶۰ درجه: ${p.title}`}
                            >
                              {p.title}
                            </button>
                            {p.location && (
                              <div
                                className="text-[11px] text-stone-400 dark:text-slate-500 font-bold flex items-center gap-1 mt-1 min-w-0"
                                title={p.location}
                              >
                                <MapPin size={11} className="shrink-0" />
                                <span className="truncate">{p.location}</span>
                              </div>
                            )}
                            {isArchived && p.archiveReason && (
                              <div
                                className="text-[10px] text-amber-700 dark:text-amber-400 font-bold mt-1 truncate"
                                title={`علت بایگانی: ${p.archiveReason}`}
                              >
                                علت بایگانی: {p.archiveReason}
                              </div>
                            )}
                          </td>

                          {/* Col 2: Stakeholders */}
                          <td className="py-4 px-3 align-top space-y-1 text-[11px] font-bold">
                            <div className="text-stone-700 dark:text-slate-200 flex items-center gap-1 min-w-0" title={employerDisplay}>
                              <span className="text-stone-400 dark:text-slate-500 shrink-0">کارفرما:</span>
                              <span className="truncate">{employerDisplay}</span>
                              {linked.employerOrg && (
                                <CheckCircle2 size={11} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                              )}
                            </div>
                            <div className="text-stone-700 dark:text-slate-200 flex items-center gap-1 min-w-0" title={contractorDisplay}>
                              <span className="text-stone-400 dark:text-slate-500 shrink-0">پیمانکار:</span>
                              <span className="truncate">{contractorDisplay}</span>
                              {linked.contractorOrg && (
                                <CheckCircle2 size={11} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                              )}
                            </div>
                            <div className="text-stone-500 dark:text-slate-400 flex items-center gap-1 min-w-0" title={consultantDisplay}>
                              <span className="text-stone-400 dark:text-slate-500 shrink-0">مشاور:</span>
                              <span className="truncate">{consultantDisplay}</span>
                              {linked.consultantOrg && (
                                <CheckCircle2 size={11} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                              )}
                            </div>
                          </td>

                          {/* Col 3: Financial Ceiling & Article 29 */}
                          <td className="py-4 px-3 align-top space-y-1.5">
                            <div className="font-mono font-black text-stone-900 dark:text-white text-xs tabular-nums truncate">
                              {fin.currentCeiling.toLocaleString('fa-IR')}{' '}
                              <span className="text-[10px] font-sans font-bold text-stone-400 dark:text-slate-500">
                                {unit}
                              </span>
                            </div>
                            <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400 tabular-nums truncate">
                              اولیه: {fin.initialBudget.toLocaleString('fa-IR')}
                              {fin.netPct !== 0 && (
                                <span
                                  className={`mr-1 font-mono font-black ${
                                    fin.netPct > 0
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  ({fin.netPct > 0 ? '+' : ''}
                                  {fin.netPct}٪)
                                </span>
                              )}
                              {fin.pendingRevisionsCount && fin.pendingRevisionsCount > 0 ? (
                                <span
                                  className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                  title="الحاقیه‌های تأییدنشده در سقف قانونی پیمان اعمال نمی‌شوند"
                                >
                                  +{fin.pendingRevisionsCount.toLocaleString('fa-IR')} در بررسی
                                </span>
                              ) : null}
                            </div>
                            <div className="space-y-1 pt-0.5">
                              <div className="flex justify-between text-[10px] font-bold text-stone-400 dark:text-slate-500 tabular-nums">
                                <span>{fin.legalShortBadge || 'ماده ۲۹'}:</span>
                                <span
                                  className={
                                    fin.isOver25
                                      ? 'text-rose-600 dark:text-rose-400 font-black'
                                      : fin.isNear25
                                        ? 'text-amber-600 dark:text-amber-400 font-black'
                                        : 'text-emerald-600 dark:text-emerald-400 font-black'
                                  }
                                >
                                  {fin.ceilingSummaryText || `${fin.positivePct}٪ از ${fin.maxVariationCeilingPct ?? 25}٪`}
                                </span>
                              </div>
                              <div className="w-full bg-stone-200 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    fin.isOver25
                                      ? 'bg-rose-500'
                                      : fin.isNear25
                                        ? 'bg-amber-500'
                                        : 'bg-emerald-500'
                                  }`}
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      fin.ceilingUsagePct !== undefined
                                        ? fin.ceilingUsagePct
                                        : (fin.maxVariationCeilingPct ?? 25) > 0
                                          ? (fin.positivePct / (fin.maxVariationCeilingPct ?? 25)) * 100
                                          : fin.positivePct > 0
                                            ? 100
                                            : 0
                                    )}%`,
                                  }}
                                />
                              </div>
                              {fin.showClauseC10 !== false && fin.newWorkPct > 0 && (
                                <div
                                  className={`text-[10px] font-bold tabular-nums ${
                                    fin.isNewWorkOver10
                                      ? 'text-rose-600 dark:text-rose-400 font-black'
                                      : 'text-stone-400 dark:text-slate-500'
                                  }`}
                                >
                                  بند ج: {fin.newWorkPct}٪ از ۱۰٪
                                </div>
                              )}
                              {fin.canonicalType === 'COST_PLUS' && ((fin.revolvingFundAmount || 0) > 0 || fin.deductionsOnFeeOnly) && (
                                <div className="text-[10px] font-bold text-sky-600 dark:text-sky-400 tabular-nums">
                                  {(fin.revolvingFundAmount || 0) > 0
                                    ? `تنخواه: ${Number(fin.revolvingFundAmount).toLocaleString('fa-IR')}`
                                    : ''}
                                  {(fin.revolvingFundAmount || 0) > 0 && fin.deductionsOnFeeOnly ? ' · ' : ''}
                                  {fin.deductionsOnFeeOnly ? 'کسور بر کارمزد' : ''}
                                </div>
                              )}
                              {fin.canonicalType === 'LUMP_SUM' && (
                                <div className="text-[10px] font-bold text-stone-500 dark:text-slate-400 tabular-nums">
                                  {(p.cbsMapping || []).length.toLocaleString('fa-IR')} مرحله · {fin.isAdjustmentAllowed ? 'مشمول تعدیل' : 'مقطوع'}
                                </div>
                              )}
                              {(fin.inProgressWork || 0) > 0 && (
                                <div className="text-[9.5px] font-bold text-stone-400 dark:text-slate-500 tabular-nums">
                                  در جریان رسیدگی: {Number(fin.inProgressWork).toLocaleString('fa-IR')}
                                </div>
                              )}
                            </div>
                          </td>

                          {/* Col 4: Progress, SPI & Schedule */}
                          <td className="py-4 px-3 align-top space-y-1.5">
                            <div className="flex items-center justify-between gap-1 tabular-nums">
                              <span className="text-[11px] font-black text-stone-800 dark:text-slate-100 font-mono truncate">
                                {tm.actualProgress}٪{' '}
                                <span className="text-stone-400 dark:text-slate-500 font-normal">
                                  / {tm.plannedProgress}٪
                                </span>
                              </span>
                              <span
                                className={`text-[10px] font-mono font-black shrink-0 ${
                                  tm.spi >= 0.95
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : tm.spi >= 0.8
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                SPI {tm.spi}
                              </span>
                            </div>
                            <div className="w-full bg-stone-200 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                              <div
                                className="bg-amber-500 h-full rounded-full"
                                style={{ width: `${Math.min(100, tm.actualProgress)}%` }}
                              />
                            </div>
                            <div className="text-[10px] font-bold text-stone-400 dark:text-slate-500 font-mono tabular-nums truncate">
                              {tm.startDate || '—'} تا {tm.currentEndDate || '—'}
                              {tm.extensionDays > 0 && (
                                <span className="text-amber-600 dark:text-amber-400 mr-1">
                                  (+{tm.extensionDays})
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Col 5: Status & Health */}
                          <td className="py-4 px-3 align-top space-y-1 text-[11px]">
                            <div className={`font-black flex items-center gap-1.5 ${statusMeta.textClass}`}>
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusMeta.dotClass}`} />
                              <span className="truncate">{statusMeta.label}</span>
                            </div>
                            {p.approvalStatus === 'PENDING_APPROVAL' && (
                              <div className="text-[10px] font-black text-amber-700 dark:text-amber-400 leading-tight">
                                منتظر تأیید مدیر کل
                              </div>
                            )}
                            {p.approvalStatus === 'REJECTED' && (
                              <div
                                className="text-[10px] font-black text-rose-600 dark:text-rose-400 leading-tight truncate"
                                title={p.rejectionReason || 'برگشت‌خورده جهت اصلاح'}
                              >
                                برگشت جهت اصلاح
                              </div>
                            )}
                            {pendingRequestByProjectId?.has(p.id) && (
                              <div className="text-[10px] font-black text-sky-700 dark:text-sky-400 leading-tight">
                                درخواست تغییر باز
                              </div>
                            )}
                            <div className="font-bold text-stone-500 dark:text-slate-400 tabular-nums truncate">
                              {warrantiesCount.toLocaleString('fa-IR')} تضمین
                              {expiringWarrantyCount > 0 && (
                                <span className="text-rose-600 dark:text-rose-400 font-black mr-1">
                                  · {expiringWarrantyCount.toLocaleString('fa-IR')}!
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] font-bold tabular-nums truncate">
                              {tm.wbsRowCount > 0 ? (
                                <span
                                  className={
                                    tm.isWbsBalanced
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }
                                >
                                  WBS {tm.isWbsBalanced ? 'تراز' : `${tm.wbsTotalWeight}٪`}
                                </span>
                              ) : (
                                <span className="text-stone-400 dark:text-slate-500">بدون WBS</span>
                              )}
                            </div>
                          </td>

                          {/* Col 6: Actions (Direct Restore for Archived, Manage/Request Edit for Active + Portal Overflow) */}
                          <td className="py-4 px-3 align-top">
                            <div className="flex items-center justify-center gap-1">
                              {isArchived && (canCreate || isSystemAdmin) ? (
                                <button
                                  type="button"
                                  onClick={() => onRequestArchiveToggle(p)}
                                  className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors text-[11px] font-black flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                  title={
                                    isSystemAdmin
                                      ? 'بازگردانی قرارداد از بایگانی به پیمان‌های جاری'
                                      : 'ارسال درخواست بازگردانی قرارداد به مدیر کل سیستم'
                                  }
                                >
                                  <RotateCcw size={12} />
                                  <span>{isSystemAdmin ? 'بازگردانی' : 'درخواست بازگشت'}</span>
                                </button>
                              ) : p.approvalStatus === 'PENDING_APPROVAL' && isSystemAdmin && onQuickApproveContract ? (
                                <button
                                  type="button"
                                  onClick={() => onQuickApproveContract(p)}
                                  className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition-colors text-[11px] font-black flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                  title="تأیید نهایی و ابلاغ شروع قرارداد"
                                >
                                  <CheckCircle2 size={12} />
                                  <span>تأیید شروع</span>
                                </button>
                              ) : canCreate ? (
                                <button
                                  type="button"
                                  onClick={() => onEditProject(p)}
                                  className="px-2.5 py-1.5 bg-stone-900 dark:bg-amber-500 hover:bg-amber-600 text-white dark:text-stone-950 rounded-lg transition-colors text-[11px] font-black flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                  title={
                                    !isSystemAdmin && p.approvalStatus !== 'PENDING_APPROVAL' && p.approvalStatus !== 'REJECTED'
                                      ? 'ویرایش این قرارداد پس از ثبت جهت تأیید به مدیر کل سیستم ارسال می‌شود'
                                      : 'مدیریت و ویرایش پرونده پیمان'
                                  }
                                >
                                  <Edit3 size={12} />
                                  <span>
                                    {!isSystemAdmin && p.approvalStatus !== 'PENDING_APPROVAL' && p.approvalStatus !== 'REJECTED'
                                      ? 'درخواست ویرایش'
                                      : 'مدیریت'}
                                  </span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onPrintProject(p)}
                                  className="px-2.5 py-1.5 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 rounded-lg transition-colors text-[11px] font-black flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <Printer size={12} />
                                  <span>چاپ</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={(e) => handleOpenRowMenu(e, p)}
                                className={`p-1.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                                  rowMenu?.project.id === p.id
                                    ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400'
                                    : 'border-stone-200 dark:border-slate-700 text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-slate-800'
                                }`}
                                aria-label="گزینه‌های بیشتر"
                                title="گزینه‌های بیشتر"
                              >
                                <MoreHorizontal size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile & Tablet Card List */}
              <div className="lg:hidden divide-y divide-stone-100 dark:divide-slate-800">
                {filteredProjects.map((p) => {
                  const rowMetrics = projectMetricsMap.get(p.id);
                  if (!rowMetrics) return null;
                  const { fin, tm, expiringWarrantyCount } = rowMetrics;
                  const statusMeta = getContractStatusMeta(p.status);
                  const unit = normalizeCurrencyUnit(p.currency);
                  const isArchived = p.status === 'ARCHIVED';

                  return (
                    <div key={p.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-bold">
                            <span className="font-mono font-black text-amber-700 dark:text-amber-400">
                              {p.contractNumber || `PRJ-${p.id.toUpperCase().substring(0, 4)}`}
                            </span>
                            <span className="text-stone-300 dark:text-slate-600">·</span>
                            <span className="text-stone-500 dark:text-slate-400">
                              {getContractTypeLabel(p.contractType)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenContract360?.(p)}
                            className="text-right text-sm font-black text-stone-900 dark:text-white hover:text-amber-700 dark:hover:text-amber-400 mt-0.5 leading-snug cursor-pointer block w-full"
                          >
                            {p.title}
                          </button>
                        </div>
                        <div className={`text-[11px] font-black flex items-center gap-1.5 shrink-0 ${statusMeta.textClass}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                          <span>{statusMeta.label}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-stone-100 dark:border-slate-800">
                        <div>
                          <span className="text-[10px] font-bold text-stone-400 block">سقف جاری پیمان</span>
                          <span className="font-mono font-black text-stone-900 dark:text-white tabular-nums">
                            {fin.currentCeiling.toLocaleString('fa-IR')} {unit}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] font-bold text-stone-400 block">پیشرفت و SPI</span>
                          <span className="font-mono font-black text-stone-900 dark:text-white tabular-nums">
                            {tm.actualProgress}٪ / {tm.plannedProgress}٪ · SPI {tm.spi}
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>کارفرما: {p.employerName || '—'}</span>
                        <span>پیمانکار: {p.contractorName || '—'}</span>
                        {expiringWarrantyCount > 0 && (
                          <span className="text-rose-600 dark:text-rose-400 font-black">
                            {expiringWarrantyCount.toLocaleString('fa-IR')} تضمین در معرض انقضا
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-100 dark:border-slate-800">
                        {isArchived && (canCreate || isSystemAdmin) ? (
                          <button
                            type="button"
                            onClick={() => onRequestArchiveToggle(p)}
                            className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw size={13} />
                            <span>بازگردانی به سیستم</span>
                          </button>
                        ) : canCreate ? (
                          <button
                            type="button"
                            onClick={() => onEditProject(p)}
                            className="px-3.5 py-1.5 bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer"
                          >
                            <Edit3 size={13} />
                            <span>مدیریت پیمان</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onPrintProject(p)}
                          className="px-3 py-1.5 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold text-stone-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
                        >
                          <Printer size={13} />
                          <span>چاپ</span>
                        </button>
                        {isSystemAdmin && (
                          <button
                            type="button"
                            onClick={() => onExportSingleContractBackup(p)}
                            className="px-3 py-1.5 border border-amber-300 dark:border-amber-700 rounded-lg text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1 cursor-pointer"
                          >
                            <Download size={13} />
                            <span>پشتیبان</span>
                          </button>
                        )}
                        {!isArchived && (canCreate || isSystemAdmin) && (
                          <button
                            type="button"
                            onClick={() => onRequestArchiveToggle(p)}
                            className="px-3 py-1.5 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold text-stone-600 dark:text-slate-300 flex items-center gap-1 cursor-pointer"
                          >
                            <Archive size={13} />
                            <span>بایگانی</span>
                          </button>
                        )}
                        {(canCreate || isSystemAdmin) && (
                          <button
                            type="button"
                            onClick={() => onRequestDelete(p)}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-1 cursor-pointer mr-auto"
                          >
                            <Trash2 size={13} />
                            <span>حذف</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* 4B. ANALYTICAL DASHBOARD & RADAR VIEW */}
      {mainViewTab === 'dashboard' && (
        <div className="space-y-4">
          {portfolioMetrics.typeDistribution.length > 0 && (
            <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200/80 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-black text-stone-900 dark:text-white">
                  توزیع پرتفوی بر اساس الگوی پیمان
                </h3>
                <span className="text-[11px] font-bold text-stone-400 dark:text-slate-500 tabular-nums">
                  بر مبنای {portfolioCurrency}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {portfolioMetrics.typeDistribution.map((item) => {
                  const sharePct =
                    portfolioMetrics.totalCeiling > 0
                      ? Math.round((item.ceiling / portfolioMetrics.totalCeiling) * 100)
                      : 0;
                  return (
                    <div
                      key={item.key}
                      className="p-3.5 rounded-xl bg-stone-50/80 dark:bg-slate-800/50 border border-stone-200/70 dark:border-slate-800 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs font-black text-stone-800 dark:text-slate-100">
                        <span>{item.label}</span>
                        <span className="font-mono text-amber-700 dark:text-amber-400 tabular-nums">
                          {item.count.toLocaleString('fa-IR')} پیمان
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-stone-200 dark:bg-slate-700 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-amber-500 rounded-full"
                          style={{ width: `${Math.max(4, sharePct)}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-bold text-stone-500 dark:text-slate-400 tabular-nums">
                        <span className="font-mono">{item.ceiling.toLocaleString('fa-IR')}</span>
                        <span className="font-mono">{sharePct}٪ سهم مالی</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {filteredProjects.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 p-10 rounded-2xl border border-stone-200/80 dark:border-slate-800 text-center text-xs font-bold text-stone-500 dark:text-slate-400">
              قراردادی مطابق با فیلترهای انتخابی جهت نمایش در داشبورد یافت نشد.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredProjects.map((p) => {
                const rowMetrics = projectMetricsMap.get(p.id);
                if (!rowMetrics) return null;
                const { fin, tm } = rowMetrics;
                const cur = normalizeCurrencyUnit(p.currency);
                const statusMeta = getContractStatusMeta(p.status);
                const isArchived = p.status === 'ARCHIVED';

                return (
                  <div
                    key={p.id}
                    className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200/80 dark:border-slate-800 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-100 dark:border-slate-800">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-bold">
                          <span className="font-mono font-black text-amber-700 dark:text-amber-400">
                            {p.contractNumber || `PRJ-${p.id}`}
                          </span>
                          <span className="text-stone-300 dark:text-slate-600">·</span>
                          <span className="text-stone-600 dark:text-slate-300">
                            {getContractTypeLabel(p.contractType)}
                          </span>
                          <span className="text-stone-300 dark:text-slate-600">·</span>
                          <span className={`font-black ${statusMeta.textClass}`}>{statusMeta.label}</span>
                        </div>
                        <h4 className="text-sm font-black text-stone-900 dark:text-white mt-1 truncate">
                          {p.title}
                        </h4>
                        <p className="text-[11px] font-bold text-stone-400 dark:text-slate-500 mt-0.5 truncate">
                          کارفرما: {p.employerName || '—'} · پیمانکار: {p.contractorName || '—'}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {onOpenContract360 && (
                          <button
                            type="button"
                            onClick={() => onOpenContract360(p)}
                            className="p-2 rounded-lg border border-stone-200 dark:border-slate-700 text-stone-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-400 hover:bg-stone-50 dark:hover:bg-slate-800 cursor-pointer"
                            title="نمای ۳۶۰ درجه قرارداد"
                          >
                            <Eye size={14} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onPrintProject(p)}
                          className="p-2 rounded-lg border border-stone-200 dark:border-slate-700 text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-50 dark:hover:bg-slate-800 cursor-pointer"
                          title="چاپ شناسنامه (A4)"
                        >
                          <Printer size={14} />
                        </button>
                        {isArchived && (canCreate || isSystemAdmin) ? (
                          <button
                            type="button"
                            onClick={() => onRequestArchiveToggle(p)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black cursor-pointer whitespace-nowrap"
                          >
                            بازگردانی
                          </button>
                        ) : (
                          <>
                            {canAssignProjectOrgs && (
                              <button
                                type="button"
                                onClick={() => onAssignOrgs(p)}
                                className="px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 text-[11px] font-black flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <Building2 size={13} />
                                <span>سازمان‌ها</span>
                              </button>
                            )}
                            {canCreate && (
                              <button
                                type="button"
                                onClick={() => onEditProject(p)}
                                className="px-3 py-1.5 rounded-lg bg-stone-900 dark:bg-amber-500 hover:bg-amber-600 text-white dark:text-stone-950 text-[11px] font-black cursor-pointer whitespace-nowrap"
                              >
                                مدیریت پیمان
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                      <div>
                        <span className="text-[10px] text-stone-400 dark:text-slate-500 font-bold block">مبلغ اولیه</span>
                        <span className="font-mono font-black text-stone-800 dark:text-slate-100 mt-0.5 block">
                          {fin.initialBudget.toLocaleString('fa-IR')}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-stone-400 dark:text-slate-500 font-bold block">سقف جاری</span>
                        <span className="font-mono font-black text-amber-700 dark:text-amber-400 mt-0.5 block">
                          {fin.currentCeiling.toLocaleString('fa-IR')}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-stone-400 dark:text-slate-500 font-bold block">کارکرد تأییدشده نهایی</span>
                        <span className="font-mono font-black text-emerald-700 dark:text-emerald-400 mt-0.5 block">
                          {fin.certifiedWork.toLocaleString('fa-IR')}
                        </span>
                        {(fin.inProgressWork || 0) > 0 && (
                          <span className="text-[9.5px] font-bold text-amber-600 dark:text-amber-400 block">
                            +{Number(fin.inProgressWork).toLocaleString('fa-IR')} در بررسی
                          </span>
                        )}
                      </div>
                      <div>
                        <span className="text-[10px] text-stone-400 dark:text-slate-500 font-bold block">
                          مانده تعهدات ({cur})
                        </span>
                        <span className="font-mono font-black text-sky-700 dark:text-sky-400 mt-0.5 block">
                          {fin.remainingBacklog.toLocaleString('fa-IR')}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-stone-100 dark:border-slate-800">
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-[11px] font-bold tabular-nums">
                          <span className="text-stone-500 dark:text-slate-400">
                            {fin.legalShortBadge || 'ماده ۲۹ (±۲۵٪)'}
                          </span>
                          <span
                            className={
                              fin.isOver25
                                ? 'text-rose-600 dark:text-rose-400 font-black'
                                : 'text-emerald-600 dark:text-emerald-400 font-black'
                            }
                          >
                            {fin.canonicalType === 'COST_PLUS'
                              ? fin.ceilingSummaryText
                              : `+${fin.positivePct}٪ · -${fin.negativePct}٪`}
                          </span>
                        </div>
                        <div className="w-full bg-stone-200 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              fin.isOver25 ? 'bg-rose-500' : fin.isNear25 ? 'bg-amber-500' : 'bg-emerald-500'
                            }`}
                            style={{
                              width: `${Math.min(
                                100,
                                fin.ceilingUsagePct !== undefined
                                  ? fin.ceilingUsagePct
                                  : (fin.maxVariationCeilingPct ?? 25) > 0
                                    ? (fin.positivePct / (fin.maxVariationCeilingPct ?? 25)) * 100
                                    : fin.positivePct > 0
                                      ? 100
                                      : 0
                              )}%`,
                            }}
                          />
                        </div>
                        <div className="text-[10px] font-bold text-stone-400 dark:text-slate-500 flex justify-between tabular-nums">
                          <span>
                            {fin.canonicalType === 'COST_PLUS' && (fin.gmpCeiling || 0) > 0
                              ? `سقف GMP: ${Number(fin.gmpCeiling).toLocaleString('fa-IR')}`
                              : `سقف مجاز: ${fin.maxCeiling25.toLocaleString('fa-IR')}`}
                          </span>
                          {fin.showClauseC10 !== false && fin.newWorkPct > 0 && (
                            <span className={fin.isNewWorkOver10 ? 'text-rose-600 font-black' : ''}>
                              بند ج: {fin.newWorkPct}٪
                            </span>
                          )}
                          {fin.canonicalType === 'COST_PLUS' && fin.deductionsOnFeeOnly && (
                            <span className="text-sky-600 dark:text-sky-400 font-black">کسور بر کارمزد</span>
                          )}
                          {fin.canonicalType === 'LUMP_SUM' && (
                            <span>{(p.cbsMapping || []).length.toLocaleString('fa-IR')} مرحله</span>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex justify-between text-[11px] font-bold tabular-nums">
                          <span className="text-stone-500 dark:text-slate-400">پیشرفت (SPI {tm.spi})</span>
                          <span className="text-amber-600 dark:text-amber-400 font-mono font-black">
                            {tm.actualProgress}٪ / {tm.plannedProgress}٪
                          </span>
                        </div>
                        <div className="w-full bg-stone-200 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                          <div
                            className="bg-amber-500 h-full rounded-full"
                            style={{ width: `${Math.min(100, tm.actualProgress)}%` }}
                          />
                        </div>
                        <div className="text-[10px] font-bold text-stone-400 dark:text-slate-500 flex justify-between tabular-nums">
                          <span>زمان سپری‌شده: {tm.elapsedPct}٪</span>
                          <span>پایان: {tm.currentEndDate}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Article 35 Guarantee Period & Retention Release Radar */}
          {portfolioMetrics.guaranteeTrackingItems && portfolioMetrics.guaranteeTrackingItems.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-stone-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Scale size={17} className="text-emerald-600 dark:text-emerald-400" />
                  <h3 className="text-sm font-black text-stone-900 dark:text-white">
                    پایش دوره تضمین و آزادسازی حسن انجام کار (ماده ۳۵)
                  </h3>
                </div>
                <span className="text-xs font-bold text-stone-500 dark:text-slate-400 tabular-nums">
                  مانده سپرده نزد کارفرما: {(portfolioMetrics.totalRetentionHeld || 0).toLocaleString('fa-IR')} {portfolioCurrency}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs border-collapse">
                  <thead>
                    <tr className="bg-stone-50/90 dark:bg-slate-800/70 text-stone-500 dark:text-slate-400 font-black border-b border-stone-200/80 dark:border-slate-800 text-[11px]">
                      <th className="py-3 px-4">قرارداد</th>
                      <th className="py-3 px-3 text-center">تحویل موقت</th>
                      <th className="py-3 px-3 text-center">پایان دوره تضمین</th>
                      <th className="py-3 px-3">آزادسازی ۵۰٪ اول</th>
                      <th className="py-3 px-3">مانده سپرده</th>
                      <th className="py-3 px-4 text-left">وضعیت ماده ۳۵</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-bold tabular-nums">
                    {portfolioMetrics.guaranteeTrackingItems.map(({ project: gp, guarantee }) => {
                      const gCur = normalizeCurrencyUnit(gp.currency);
                      return (
                        <tr
                          key={gp.id}
                          className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => onOpenContract360?.(gp)}
                              className="font-black text-stone-900 dark:text-white hover:text-amber-700 dark:hover:text-amber-400 cursor-pointer text-right"
                            >
                              {gp.title}
                            </button>
                          </td>
                          <td className="py-3 px-3 text-center font-mono text-stone-700 dark:text-slate-300">
                            {guarantee.tempDeliveryDate || '—'}
                          </td>
                          <td className="py-3 px-3 text-center font-mono text-stone-700 dark:text-slate-300">
                            {guarantee.finalDeliveryDate || guarantee.expectedFinalDeliveryDate || `${guarantee.guaranteeMonths.toLocaleString('fa-IR')} ماه`}
                          </td>
                          <td className="py-3 px-3 font-mono text-stone-800 dark:text-slate-200">
                            {guarantee.firstHalfReleasable.toLocaleString('fa-IR')} {gCur}
                          </td>
                          <td className="py-3 px-3 font-mono font-black text-amber-700 dark:text-amber-400">
                            {guarantee.currentlyHeldRetention.toLocaleString('fa-IR')} {gCur}
                          </td>
                          <td
                            className={`py-3 px-4 text-left text-[11px] font-black ${
                              guarantee.phaseTone === 'success'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : guarantee.phaseTone === 'danger'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : guarantee.phaseTone === 'warning'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : guarantee.phaseTone === 'info'
                                      ? 'text-sky-700 dark:text-sky-400'
                                      : 'text-stone-500 dark:text-slate-400'
                            }`}
                          >
                            {guarantee.phaseLabel}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Filter-Synced Warranties & Insurances Radar Table */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-stone-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck size={17} className="text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-black text-stone-900 dark:text-white">
                  رادار تضامین بانکی و بیمه‌نامه‌های کارگاهی
                </h3>
              </div>
              <span className="text-xs font-bold text-stone-500 dark:text-slate-400 tabular-nums">
                {filteredWarranties.length.toLocaleString('fa-IR')} سند در قراردادهای فیلترشده
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="bg-stone-50/90 dark:bg-slate-800/70 text-stone-500 dark:text-slate-400 font-black border-b border-stone-200/80 dark:border-slate-800 text-[11px]">
                    <th className="py-3 px-4">قرارداد</th>
                    <th className="py-3 px-3">نوع تضمین / بیمه‌نامه</th>
                    <th className="py-3 px-3">شماره سند و صادرکننده</th>
                    <th className="py-3 px-3">مبلغ</th>
                    <th className="py-3 px-3 text-center">انقضا</th>
                    <th className="py-3 px-3 text-center">وضعیت اعتبار</th>
                    {canCreate && <th className="py-3 px-4 text-center">اقدام</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-bold">
                  {filteredWarranties.length === 0 ? (
                    <tr>
                      <td colSpan={canCreate ? 7 : 6} className="p-8 text-center text-stone-400 dark:text-slate-500">
                        تضمین یا بیمه‌نامه‌ای برای قراردادهای فیلترشده ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    filteredWarranties.map(({ p, w, info }) => (
                      <tr
                        key={`${p.id}_${w.id}`}
                        className="hover:bg-stone-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 px-4 font-black text-stone-900 dark:text-white">{p.title}</td>
                        <td className="py-3 px-3 text-stone-700 dark:text-slate-300">
                          {getWarrantyTypeLabel(w.type)}
                        </td>
                        <td className="py-3 px-3 text-stone-600 dark:text-slate-400">
                          <span className="font-mono text-stone-800 dark:text-slate-200">
                            {w.referenceNumber || '—'}
                          </span>
                          {w.issuerBank && <span className="text-stone-400 mr-1.5">· {w.issuerBank}</span>}
                        </td>
                        <td className="py-3 px-3 font-mono font-black text-amber-700 dark:text-amber-400 tabular-nums">
                          {Number(w.amount || 0).toLocaleString('fa-IR')} {normalizeCurrencyUnit(p.currency)}
                        </td>
                        <td className="py-3 px-3 text-center font-mono tabular-nums text-stone-700 dark:text-slate-300">
                          {w.expiryDate || '—'}
                        </td>
                        <td className="py-3 px-3 text-center">
                          <span
                            className={`text-[11px] font-black tabular-nums ${
                              info.tone === 'valid'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : info.tone === 'warning'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : info.tone === 'expired'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-stone-400 dark:text-slate-500'
                            }`}
                          >
                            {info.label}
                          </span>
                        </td>
                        {canCreate && (
                          <td className="py-3 px-4 text-center">
                            <button
                              type="button"
                              onClick={() => onEditProject(p)}
                              className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-slate-700 hover:bg-stone-100 dark:hover:bg-slate-800 text-[11px] font-black text-stone-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                            >
                              تمدید / مدیریت
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4C. SYSTEM_ADMIN GOVERNANCE & CHANGE AUDIT REPORTS VIEW */}
      {isSystemAdmin && mainViewTab === 'governance' && governanceViewContent}

      {/* 4D. NON-ADMIN REQUESTER TRACKING VIEW (MY REQUESTS) */}
      {!isSystemAdmin && mainViewTab === 'my_requests' && myRequestsViewContent}

      {/* PORTAL 1: Row Overflow Menu (rendered on document.body -> NEVER clipped, NEVER causes table scrollbars) */}
      {rowMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            dir="rtl"
            onClick={(e) => e.stopPropagation()}
            style={{ position: 'fixed', top: rowMenu.top, left: rowMenu.left }}
            className="z-[100] w-60 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 shadow-2xl py-1.5 text-right animate-fadeIn"
          >
            {onOpenContract360 && (
              <button
                type="button"
                onClick={() => {
                  const p = rowMenu.project;
                  setRowMenu(null);
                  onOpenContract360(p);
                }}
                className="w-full px-3.5 py-2 text-xs font-black text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 flex items-center gap-2 cursor-pointer"
              >
                <Eye size={14} />
                <span>نمای ۳۶۰ درجه (فقط خواندنی)</span>
              </button>
            )}

            {isSystemAdmin && rowMenu.project.approvalStatus === 'PENDING_APPROVAL' && onQuickApproveContract && (
              <button
                type="button"
                onClick={() => {
                  const p = rowMenu.project;
                  setRowMenu(null);
                  onQuickApproveContract(p);
                }}
                className="w-full px-3.5 py-2 text-xs font-black text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 flex items-center gap-2 cursor-pointer"
              >
                <CheckCircle2 size={14} />
                <span>تأیید نهایی و ابلاغ شروع پیمان</span>
              </button>
            )}

            {(rowMenu.project.status === 'ARCHIVED' ||
              (isSystemAdmin && rowMenu.project.approvalStatus === 'PENDING_APPROVAL')) &&
              canCreate && (
                <button
                  type="button"
                  onClick={() => {
                    const p = rowMenu.project;
                    setRowMenu(null);
                    onEditProject(p);
                  }}
                  className="w-full px-3.5 py-2 text-xs font-bold text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                >
                  <Edit3 size={14} className="text-stone-400" />
                  <span>مشاهده / ویرایش پرونده</span>
                </button>
              )}

            <button
              type="button"
              onClick={() => {
                const p = rowMenu.project;
                setRowMenu(null);
                onPrintProject(p);
              }}
              className="w-full px-3.5 py-2 text-xs font-bold text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
            >
              <Printer size={14} className="text-stone-400" />
              <span>چاپ شناسنامه (A4)</span>
            </button>

            {canAssignProjectOrgs && (
              <button
                type="button"
                onClick={() => {
                  const p = rowMenu.project;
                  setRowMenu(null);
                  onAssignOrgs(p);
                }}
                className="w-full px-3.5 py-2 text-xs font-bold text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
              >
                <Building2 size={14} className="text-amber-600 dark:text-amber-400" />
                <span>تخصیص سازمان‌ها</span>
              </button>
            )}

            {isSystemAdmin && (
              <button
                type="button"
                onClick={() => {
                  const p = rowMenu.project;
                  setRowMenu(null);
                  onExportSingleContractBackup(p);
                }}
                className="w-full px-3.5 py-2 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 flex items-center gap-2 cursor-pointer"
              >
                <Download size={14} className="text-amber-600 dark:text-amber-400" />
                <span>پشتیبان‌گیری کامل این قرارداد</span>
              </button>
            )}

            {(canCreate || isSystemAdmin) && (
              <button
                type="button"
                onClick={() => {
                  const p = rowMenu.project;
                  setRowMenu(null);
                  onRequestArchiveToggle(p);
                }}
                className="w-full px-3.5 py-2 text-xs font-bold text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
              >
                {rowMenu.project.status === 'ARCHIVED' ? (
                  <>
                    <RotateCcw size={14} className="text-emerald-600 dark:text-emerald-400" />
                    <span>{isSystemAdmin ? 'بازگردانی از بایگانی' : 'درخواست بازگردانی از بایگانی'}</span>
                  </>
                ) : (
                  <>
                    <Archive size={14} className="text-stone-500 dark:text-slate-400" />
                    <span>{isSystemAdmin ? 'بایگانی امن پیمان' : 'درخواست بایگانی پیمان'}</span>
                  </>
                )}
              </button>
            )}

            {(canCreate || isSystemAdmin) && (
              <>
                <div className="my-1 border-t border-stone-100 dark:border-slate-800" />
                {(() => {
                  const dep = activeRowMetrics?.depSummary;
                  const locked = !isSystemAdmin;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        const p = rowMenu.project;
                        setRowMenu(null);
                        onRequestDelete(p);
                      }}
                      className={`w-full px-3.5 py-2 text-xs font-bold flex items-center justify-between gap-2 cursor-pointer ${
                        locked
                          ? 'text-stone-400 dark:text-slate-500 hover:bg-stone-50 dark:hover:bg-slate-800'
                          : 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        {locked ? <Lock size={14} /> : <Trash2 size={14} />}
                        <span>حذف قطعی پیمان</span>
                      </span>
                      {dep?.hasExecutionRecords && (
                        <span className="text-[10px] font-mono tabular-nums">
                          {dep.totalRecords.toLocaleString('fa-IR')} سند
                        </span>
                      )}
                    </button>
                  );
                })()}
              </>
            )}
          </div>,
          document.body
        )}

      {/* PORTAL 2: System Admin Backup / Restore Toolbar Menu */}
      {isSystemAdmin &&
        backupMenuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            dir="rtl"
            onClick={(e) => e.stopPropagation()}
            style={{ position: 'fixed', top: backupMenuPos.top, left: backupMenuPos.left }}
            className="z-[100] w-60 rounded-xl bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 shadow-2xl py-1.5 text-right animate-fadeIn"
          >
            <div className="px-3.5 py-1.5 text-[10px] font-black text-stone-400 dark:text-slate-500 border-b border-stone-100 dark:border-slate-800">
              ابزار پشتیبان‌گیری (مدیر کل سیستم)
            </div>
            <button
              type="button"
              onClick={() => {
                setBackupMenuPos(null);
                onExportAllContractsBackup();
              }}
              className="w-full px-3.5 py-2.5 text-xs font-bold text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
            >
              <Download size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
              <span>پشتیبان‌گیری از همه قراردادها</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setBackupMenuPos(null);
                onOpenImportBackupModal();
              }}
              className="w-full px-3.5 py-2.5 text-xs font-bold text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
            >
              <Upload size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>وارد کردن پشتیبان قرارداد</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
};
