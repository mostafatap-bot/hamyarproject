import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { toGregorian, toJalaali } from 'jalaali-js';
import {
  Landmark,
  Receipt,
  ShieldCheck,
  Scale,
  Plus,
  Search,
  Download,
  Trash2,
  Edit3,
  X,
  CheckCircle2,
  AlertTriangle,
  Clock,
  CreditCard,
  Lock,
  FileText,
  ChevronLeft,
  BookOpen,
  Wallet,
  TrendingUp,
} from 'lucide-react';
import {
  AdjustmentRecord,
  FinanceBankBond,
  FinanceBondStatus,
  FinanceBondType,
  FinanceTaxClearanceRecord,
  FinanceTaxRecordKind,
  FinanceTaxRecordStatus,
  Project,
  Statement,
  StatementPaymentMethod,
  StatementPaymentRecord,
  StatementPaymentStatus,
} from '../types';
import { ModuleId, OrganizationType } from '../systemAdminTypes';
import { SystemAdminService } from '../services/systemAdminService';
import { DatabaseBackupService } from '../services/databaseBackupService';
import {
  computeAdjustmentChapterValue,
  computeAdjustmentStatutoryEstimate,
  computeCbsStatementPeriodBreakdown,
  computeStatementPaymentSummary,
  computeStatementStatutoryBreakdown,
  isAdjustmentRecordApproved,
  isStatementEmployerApproved,
  normalizeCbsCodeClean,
  resolveAdjustmentNetAmount,
  resolveCbsAdjustmentConfig,
  resolveCbsRootEffectiveAmountFromBreakdown,
  resolveProjectAdvancePaymentCap,
} from '../services/financialCalculationEngine';
import { appToast } from '../components/ui';
import FinanceAccountingPhase3 from '../components/FinanceAccountingPhase3';

type FinanceSubTab =
  | 'finance-treasury'
  | 'finance-bonds'
  | 'finance-tax'
  | 'finance-ledger'
  | 'finance-costing'
  | 'finance-reports';
type TreasuryDocKind = 'UNIT_PRICE_STATEMENT' | 'CBS_STATEMENT' | 'ADJUSTMENT';
type TreasuryTypeFilter = 'ALL' | TreasuryDocKind;
type TreasuryStatusFilter = 'ALL' | 'OPEN' | 'OVERDUE_5090' | 'PAID';

interface FinanceAccountingProps {
  activeSubTab?: string;
  onSubTabChange?: (tab: string) => void;
}

interface CbsStatementLike {
  id: string;
  projectId: string;
  number: string;
  statementType?: string;
  date?: string;
  startDate?: string;
  endDate?: string;
  description?: string;
  status?: string;
  isFinalFrozen?: boolean;
  isArchived?: boolean;
  isSuperseded?: boolean;
  grossAmount?: number;
  cumulativeAmount?: number;
  totalDeductions?: number;
  vatAmount?: number;
  netAmount?: number;
  netPayableAmount?: number;
  applyStatutoryDeductions?: boolean;
  applyVat?: boolean;
  workflowHistory?: any[];
  paymentRecords?: StatementPaymentRecord[];
  paidAmount?: number;
  paymentStatus?: StatementPaymentStatus;
  paymentDueDate?: string;
  lastPaymentDate?: string;
}

interface UnifiedTreasuryItem {
  key: string;
  id: string;
  projectId: string;
  projectTitle: string;
  currency: string;
  kind: TreasuryDocKind;
  docLabel?: string;
  storageKey: 'hamyar_statements' | 'hamyar_cbs_statements' | 'hamyar_adjustments';
  number: string;
  title: string;
  date: string;
  periodLabel: string;
  netPayable: number;
  paidAmount: number;
  remainingPayable: number;
  paymentStatus: StatementPaymentStatus;
  paymentProgressPct: number;
  paymentRecords: StatementPaymentRecord[];
  lastPaymentDate?: string;
  overdueDays: number;
  elapsedDaysSinceApproval: number;
  isOverdue5090: boolean;
  isProjectLocked: boolean;
  rawRecord: any;
}

const BONDS_STORAGE_KEY = 'hamyar_finance_bonds';
const TAX_STORAGE_KEY = 'hamyar_finance_tax_records';

const PAYMENT_METHOD_LABELS: Record<StatementPaymentMethod, string> = {
  BANK_TRANSFER: 'حواله بانکی',
  TREASURY_BILL: 'اسناد خزانه اسلامی (اخزا)',
  CHEQUE: 'چک بانکی',
  OFFSET: 'تهاتر / پایاپای',
};

const BOND_TYPE_LABELS: Record<FinanceBondType, string> = {
  TENDER: 'شرکت در مناقصه',
  PERFORMANCE: 'انجام تعهدات (ماده ۳۴)',
  ADVANCE: 'پیش‌پرداخت (ماده ۳۶)',
  RETENTION_RELEASE: 'آزادسازی حسن انجام کار (ماده ۳۵)',
};

const BOND_STATUS_LABELS: Record<FinanceBondStatus, string> = {
  ACTIVE: 'فعال',
  EXTENDED: 'تمدیدشده',
  RELEASED: 'آزادشده',
  EXPIRED: 'منقضی‌شده',
};

const TAX_KIND_LABELS: Record<FinanceTaxRecordKind, string> = {
  SSO_INSURANCE: 'بیمه تامین اجتماعی (ماده ۳۸)',
  WITHHOLDING_TAX: 'مالیات تکلیفی پیمانکاری',
  VAT_RETURN: 'مالیات بر ارزش افزوده',
};

const TAX_STATUS_LABELS: Record<FinanceTaxRecordStatus, string> = {
  PENDING: 'در انتظار واریز',
  PAID: 'واریز شده',
  CLEARED: 'مفاصاحساب نهایی',
};

const DOC_KIND_LABELS: Record<TreasuryDocKind, string> = {
  UNIT_PRICE_STATEMENT: 'صورت‌وضعیت فهرست‌بهایی',
  CBS_STATEMENT: 'صورت‌وضعیت CBS',
  ADJUSTMENT: 'تعدیل آحاد بها',
};

const normalizeDigits = (val?: string | number | null): string => {
  if (val === undefined || val === null) return '';
  return String(val)
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
};

const getTodayShamsi = (): string => {
  const now = new Date();
  const j = toJalaali(now.getFullYear(), now.getMonth() + 1, now.getDate());
  return `${j.jy}/${String(j.jm).padStart(2, '0')}/${String(j.jd).padStart(2, '0')}`;
};

const parseShamsiToMs = (shamsi?: string | null): number | null => {
  const clean = normalizeDigits(shamsi).trim();
  if (!clean) return null;
  const parts = clean.split(/[\/\-]/).map((p) => parseInt(p.trim(), 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const [y, m, d] = parts;
  if (y < 1300 || y > 1500 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  try {
    const g = toGregorian(y, m, d);
    return new Date(g.gy, g.gm - 1, g.gd).getTime();
  } catch {
    return null;
  }
};

const computeDaysUntilShamsi = (expiryDate?: string): number | null => {
  const ms = parseShamsiToMs(expiryDate);
  if (ms === null) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.ceil((ms - today.getTime()) / 86400000);
};

const formatMoney = (amount: number): string => {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return safe.toLocaleString('fa-IR');
};

const parseMoneyInput = (raw: string): number => {
  const clean = normalizeDigits(raw).replace(/[^0-9.]/g, '');
  const n = Number(clean);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
};

const sanitizeCsvCell = (value: unknown): string => {
  let str = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
};

const downloadCsvFile = (filename: string, headers: string[], rows: unknown[][]) => {
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map((row) => row.map(sanitizeCsvCell).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

const readArrayFromStorage = <T,>(key: string): T[] => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const persistArrayToStorage = (
  key: string,
  value: any[],
  events: string[] = ['finance-records-updated']
) => {
  localStorage.setItem(key, JSON.stringify(value));
  try {
    events.forEach((ev) => window.dispatchEvent(new Event(ev)));
    window.dispatchEvent(new Event('hamyar_request_immediate_sync'));
  } catch {
    // Ignore window event errors in restricted contexts
  }
  void DatabaseBackupService.flushPendingSync([key]).catch(() => {});
};

const isProjectLockedStatus = (p?: Project | null): boolean => {
  if (!p) return false;
  return (
    p.status === 'ARCHIVED' ||
    p.approvalStatus === 'PENDING_APPROVAL' ||
    p.approvalStatus === 'REJECTED'
  );
};

const estimateAdjustmentPayableFallback = (
  adj: AdjustmentRecord,
  linkedStmt?: Statement | CbsStatementLike | null,
  project?: Project | null,
  cbsNodes: any[] = []
): number => {
  const hasStoredAmount =
    Boolean(
      adj.isFinalFrozen &&
        adj.financialSnapshot?.isFrozenSnapshot &&
        typeof adj.financialSnapshot.netPayableAdjustment === 'number' &&
        Number.isFinite(adj.financialSnapshot.netPayableAdjustment)
    ) ||
    (typeof adj.financialSnapshot?.netPayableAdjustment === 'number' &&
      Number.isFinite(adj.financialSnapshot.netPayableAdjustment)) ||
    (typeof adj.netPayableAmount === 'number' && Number.isFinite(adj.netPayableAmount)) ||
    typeof (adj as any).employerApprovedAmount === 'number' ||
    typeof (adj as any).netAdjustmentAmount === 'number' ||
    typeof (adj as any).totalAdjustmentAmount === 'number';
  if (hasStoredAmount) {
    return Math.round(resolveAdjustmentNetAmount(adj));
  }
  // Exact weighted CBS calculation when linked statement is CBS (no unweighted average!)
  const cbsStmt = linkedStmt as CbsStatementLike | undefined;
  if (cbsStmt && Array.isArray((cbsStmt as any).values) && Array.isArray(adj.periods) && adj.periods.length > 0) {
    const pid = String(adj.projectId || project?.id || '').trim();
    const cbsCfg = resolveCbsAdjustmentConfig(project, adj, { enforceContractTerms: true });
    const cbsBd = computeCbsStatementPeriodBreakdown({
      projectId: pid,
      statement: cbsStmt,
      cbsNodes,
      excludeForeignPortion: cbsCfg.excludeForeignPortion,
      foreignCurrencyPortionPercent: cbsCfg.foreignCurrencyPortionPercent,
      projectCurrency: project?.currency || 'ریال',
    });
    if (cbsBd.totalEligibleRialWork <= 0) return 0;
    const coeff =
      adj.coefficient !== undefined && Number.isFinite(Number(adj.coefficient))
        ? Number(adj.coefficient)
        : cbsCfg.suggestedDefaultCoeff;
    const totalDays = Math.max(1, Number(adj.totalDays || 1));
    const selectedCodes = Array.isArray(adj.selectedRootCodes)
      ? adj.selectedRootCodes.map((c) => normalizeCbsCodeClean(c))
      : [];
    let grossTotal = 0;
    for (const period of adj.periods) {
      const ratio = Number(period.days || 0) / totalDays;
      for (const idx of period.indices || []) {
        const normCode = normalizeCbsCodeClean(idx.chapterCode);
        if (!normCode) continue;
        const amount = resolveCbsRootEffectiveAmountFromBreakdown({
          rootCode: normCode,
          cbsNodes,
          projectId: pid,
          amountMap: cbsBd.chapterMap,
          selectedCodes: selectedCodes.length > 0 ? selectedCodes : undefined,
        });
        const voPortion = resolveCbsRootEffectiveAmountFromBreakdown({
          rootCode: normCode,
          cbsNodes,
          projectId: pid,
          amountMap: cbsBd.voChapterMap,
          selectedCodes: selectedCodes.length > 0 ? selectedCodes : undefined,
        });
        const effectiveVoBase =
          idx.starredBaseIndex && Number(idx.starredBaseIndex) > 0
            ? Number(idx.starredBaseIndex)
            : (cbsBd.voWeightedBaseIndexMap.get(normCode) ?? adj.starredBaseIndexOverride);
        grossTotal += computeAdjustmentChapterValue({
          amount,
          baseIdx: Number(idx.baseIndex || 0),
          perfIdx: Number(idx.performanceIndex || 0),
          ratio,
          coeff,
          delayType: adj.delayType,
          capIdx: idx.capIndex,
          starredPortionAmount: voPortion,
          starredBaseIndexOverride: effectiveVoBase,
          adjustableFactor: cbsCfg.adjustableFactor,
        }).val;
      }
    }
    const gross = Math.round(grossTotal);
    const deducted =
      adj.adjustmentType === 'FINAL' || adj.adjustmentType === 'DIFFERENTIAL'
        ? Math.round(Number(adj.deductedProvisionalAmount || 0))
        : 0;
    return gross - deducted;
  }
  // Never fabricate an inaccurate unweighted average when snapshot/breakdown is missing
  return 0;
};

export default function FinanceAccounting({
  activeSubTab,
  onSubTabChange,
}: FinanceAccountingProps) {
  const resolveTab = (t?: string): FinanceSubTab => {
    if (
      t === 'finance-bonds' ||
      t === 'finance-tax' ||
      t === 'finance-ledger' ||
      t === 'finance-costing' ||
      t === 'finance-reports'
    ) {
      return t;
    }
    return 'finance-treasury';
  };

  const [tab, setTab] = useState<FinanceSubTab>(() => resolveTab(activeSubTab));
  const [phase3CreateSignal, setPhase3CreateSignal] = useState(0);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    return localStorage.getItem('hamyar_selected_project_id') || 'ALL';
  });
  const [statements, setStatements] = useState<Statement[]>([]);
  const [cbsStatements, setCbsStatements] = useState<CbsStatementLike[]>([]);
  const [cbsNodes, setCbsNodes] = useState<any[]>([]);
  const [adjustments, setAdjustments] = useState<AdjustmentRecord[]>([]);
  const [bonds, setBonds] = useState<FinanceBankBond[]>([]);
  const [taxRecords, setTaxRecords] = useState<FinanceTaxClearanceRecord[]>([]);

  // Filters & search
  const [treasuryTypeFilter, setTreasuryTypeFilter] = useState<TreasuryTypeFilter>('ALL');
  const [treasuryStatusFilter, setTreasuryStatusFilter] = useState<TreasuryStatusFilter>('ALL');
  const [treasurySearch, setTreasurySearch] = useState('');

  const [bondTypeFilter, setBondTypeFilter] = useState<'ALL' | FinanceBondType>('ALL');
  const [bondStatusFilter, setBondStatusFilter] = useState<'ALL' | 'OPEN' | 'EXPIRING' | 'RELEASED'>('ALL');
  const [bondSearch, setBondSearch] = useState('');

  const [taxKindFilter, setTaxKindFilter] = useState<'ALL' | FinanceTaxRecordKind>('ALL');
  const [taxStatusFilter, setTaxStatusFilter] = useState<'ALL' | FinanceTaxRecordStatus>('ALL');
  const [taxSearch, setTaxSearch] = useState('');

  // Modals & forms
  const [selectedTreasuryKey, setSelectedTreasuryKey] = useState<string | null>(null);
  const [payDate, setPayDate] = useState<string>(getTodayShamsi);
  const [payAmountInput, setPayAmountInput] = useState<string>('');
  const [payMethod, setPayMethod] = useState<StatementPaymentMethod>('BANK_TRANSFER');
  const [payRefNo, setPayRefNo] = useState<string>('');
  const [payMaturityDate, setPayMaturityDate] = useState<string>('');
  const [payNote, setPayNote] = useState<string>('');
  const [confirmDeletePayId, setConfirmDeletePayId] = useState<string | null>(null);

  const [isBondModalOpen, setIsBondModalOpen] = useState(false);
  const [editingBondId, setEditingBondId] = useState<string | null>(null);
  const [bondForm, setBondForm] = useState<{
    projectId: string;
    bondType: FinanceBondType;
    bondNumber: string;
    issuingBank: string;
    amount: string;
    issueDate: string;
    expiryDate: string;
    status: FinanceBondStatus;
    beneficiary: string;
    note: string;
  }>({
    projectId: '',
    bondType: 'PERFORMANCE',
    bondNumber: '',
    issuingBank: '',
    amount: '',
    issueDate: getTodayShamsi(),
    expiryDate: '',
    status: 'ACTIVE',
    beneficiary: '',
    note: '',
  });
  const [confirmDeleteBondId, setConfirmDeleteBondId] = useState<string | null>(null);

  const [isTaxModalOpen, setIsTaxModalOpen] = useState(false);
  const [editingTaxId, setEditingTaxId] = useState<string | null>(null);
  const [taxForm, setTaxForm] = useState<{
    projectId: string;
    kind: FinanceTaxRecordKind;
    statementId: string;
    statementNumber: string;
    workshopRowCode: string;
    periodTitle: string;
    amount: string;
    paymentDate: string;
    receiptNo: string;
    status: FinanceTaxRecordStatus;
    note: string;
  }>({
    projectId: '',
    kind: 'SSO_INSURANCE',
    statementId: '',
    statementNumber: '',
    workshopRowCode: '',
    periodTitle: '',
    amount: '',
    paymentDate: getTodayShamsi(),
    receiptNo: '',
    status: 'PAID',
    note: '',
  });
  const [confirmDeleteTaxId, setConfirmDeleteTaxId] = useState<string | null>(null);

  // Sync tab prop from Sidebar
  useEffect(() => {
    if (activeSubTab && activeSubTab !== 'finance-accounting') {
      setTab(resolveTab(activeSubTab));
    }
  }, [activeSubTab]);

  const handleSwitchTab = (next: FinanceSubTab) => {
    setTab(next);
    if (onSubTabChange) onSubTabChange(next);
  };

  // Current user & RBAC capabilities
  const currentUser = SystemAdminService.getCurrentUser();
  const currentOrg = currentUser ? SystemAdminService.getOrganization(currentUser.orgId) : null;
  const isSystemAdmin = currentUser?.role === 'SYSTEM_ADMIN';
  const isEmployer = currentOrg?.type === OrganizationType.EMPLOYER;
  const isContractor = currentOrg?.type === OrganizationType.CONTRACTOR;
  const isConsultant = currentOrg?.type === OrganizationType.CONSULTANT;

  const hasFinanceWritePerm = useMemo(() => {
    if (!currentUser) return false;
    if (isSystemAdmin || currentUser.role === 'ORG_ADMIN') return true;
    return (
      SystemAdminService.checkPermission(currentUser.id, ModuleId.FINANCE_ACCOUNTING, 'create') ||
      SystemAdminService.checkPermission(currentUser.id, ModuleId.FINANCE_ACCOUNTING, 'edit')
    );
  }, [currentUser, isSystemAdmin]);

  const canRecordDisbursement = (isSystemAdmin || isEmployer) && hasFinanceWritePerm;
  const canManageBondsAndTax = (isSystemAdmin || isEmployer || isContractor) && !isConsultant && hasFinanceWritePerm;
  const canSealOrDeleteLedger = (isSystemAdmin || isEmployer) && hasFinanceWritePerm;

  const actorDisplayName = useMemo(() => {
    if (!currentUser) return 'کاربر سیستم';
    return (currentUser.fullName || '').trim() || currentUser.username || 'کاربر سیستم';
  }, [currentUser]);

  // Load all finance datasets & subscribe to real-time updates
  const loadAllData = useCallback(() => {
    const allProjs = readArrayFromStorage<Project>('hamyar_projects');
    const accessibleIds = currentUser
      ? SystemAdminService.getUserAccessibleProjectIds(currentUser)
      : [];
    const filteredProjs = isSystemAdmin
      ? allProjs
      : allProjs.filter((p) => accessibleIds.includes(p.id));
    setProjects(filteredProjs);

    setStatements(readArrayFromStorage<Statement>('hamyar_statements'));
    setCbsStatements(readArrayFromStorage<CbsStatementLike>('hamyar_cbs_statements'));
    setCbsNodes(readArrayFromStorage<any>('hamyar_cbs_nodes'));
    setAdjustments(readArrayFromStorage<AdjustmentRecord>('hamyar_adjustments'));
    setBonds(readArrayFromStorage<FinanceBankBond>(BONDS_STORAGE_KEY));
    setTaxRecords(readArrayFromStorage<FinanceTaxClearanceRecord>(TAX_STORAGE_KEY));

    const storedPid = localStorage.getItem('hamyar_selected_project_id');
    setSelectedProjectId((prev) => {
      if (prev === 'ALL') return 'ALL';
      if (prev && filteredProjs.some((p) => p.id === prev)) return prev;
      if (storedPid && filteredProjs.some((p) => p.id === storedPid)) return storedPid;
      return filteredProjs[0]?.id || 'ALL';
    });
  }, [currentUser?.id, isSystemAdmin]);

  useEffect(() => {
    loadAllData();
    const handleProjectChanged = () => {
      const pid = localStorage.getItem('hamyar_selected_project_id');
      if (pid) setSelectedProjectId(pid);
      loadAllData();
    };
    const events = [
      'projects-updated',
      'statements-updated',
      'cbs-statements-updated',
      'cbs-nodes-updated',
      'adjustments-updated',
      'finance-records-updated',
      'storage',
    ];
    events.forEach((ev) => window.addEventListener(ev, loadAllData));
    window.addEventListener('project-changed', handleProjectChanged);
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, loadAllData));
      window.removeEventListener('project-changed', handleProjectChanged);
    };
  }, [loadAllData]);

  // Escape key closes open modals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedTreasuryKey(null);
        setIsBondModalOpen(false);
        setIsTaxModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const projectsById = useMemo(() => {
    const map = new Map<string, Project>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  const activeProject = useMemo(
    () => (selectedProjectId !== 'ALL' ? projectsById.get(selectedProjectId) || null : null),
    [selectedProjectId, projectsById]
  );

  const activeCurrency = activeProject?.currency || 'ریال';
  const isScopeLocked = activeProject ? isProjectLockedStatus(activeProject) : false;

  const isInSelectedScope = useCallback(
    (pid?: string) => {
      if (!pid || !projectsById.has(pid)) return false;
      if (selectedProjectId === 'ALL') return true;
      return pid === selectedProjectId;
    },
    [projectsById, selectedProjectId]
  );

  // =========================================================================
  // TAB 1: Unified Treasury Queue (Unit-Price + CBS + Adjustments)
  // =========================================================================
  const treasuryItems = useMemo<UnifiedTreasuryItem[]>(() => {
    const items: UnifiedTreasuryItem[] = [];
    const nowMs = Date.now();
    const stmtLookup = new Map<string, Statement | CbsStatementLike>();
    statements.forEach((s) => stmtLookup.set(s.id, s));
    cbsStatements.forEach((s) => stmtLookup.set(s.id, s));

    const normStmtNum = (raw?: string) =>
      String(raw || '')
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[^\d]/g, '')
        .replace(/^0+/, '') || String(raw || '').trim();

    const approvedCbsIds = new Set<string>();
    const approvedCbsProjNumKeys = new Set<string>();
    cbsStatements.forEach((cbs) => {
      if (!isInSelectedScope(cbs.projectId) || !isStatementEmployerApproved(cbs)) return;
      if (cbs.id) approvedCbsIds.add(String(cbs.id));
      const nKey = normStmtNum(cbs.number);
      if (nKey) approvedCbsProjNumKeys.add(`${cbs.projectId}::${nKey}`);
    });

    const seenTreasuryStmtIds = new Set<string>();

    // 1. Approved Unit-Price Statements (skip breakdown statements already present in hamyar_cbs_statements to avoid double-counting)
    for (const stmt of statements) {
      if (!isInSelectedScope(stmt.projectId)) continue;
      if (!isStatementEmployerApproved(stmt)) continue;
      const proj = projectsById.get(stmt.projectId);
      const isBreakdownProj =
        proj?.contractType === 'CBS' ||
        proj?.contractType === 'LUMP_SUM' ||
        proj?.contractType === 'COST_PLUS';
      const stmtNumKey = normStmtNum(stmt.number);
      if (
        isBreakdownProj &&
        (approvedCbsIds.has(String(stmt.id)) ||
          (stmtNumKey && approvedCbsProjNumKeys.has(`${stmt.projectId}::${stmtNumKey}`)))
      ) {
        continue;
      }
      if (seenTreasuryStmtIds.has(String(stmt.id))) continue;
      seenTreasuryStmtIds.add(String(stmt.id));

      const netPayable = Math.max(
        0,
        Math.round(
          Number(
            stmt.financialSnapshot?.periodNetPayable ??
              stmt.netPayableAmount ??
              stmt.periodAmount ??
              0
          )
        )
      );
      const pay = computeStatementPaymentSummary(stmt, netPayable, nowMs, 20);
      const revTag = stmt.revisionNumber && stmt.revisionNumber > 0 ? ` (Rev.${stmt.revisionNumber})` : '';
      items.push({
        key: `UP:${stmt.id}`,
        id: stmt.id,
        projectId: stmt.projectId,
        projectTitle: proj?.title || 'پروژه',
        currency: proj?.currency || 'ریال',
        kind: 'UNIT_PRICE_STATEMENT',
        storageKey: 'hamyar_statements',
        number: `${stmt.number}${revTag}`,
        title: stmt.description || `صورت‌وضعیت موقت شماره ${stmt.number}`,
        date: stmt.date || stmt.endDate || '—',
        periodLabel: stmt.startDate && stmt.endDate ? `${stmt.startDate} تا ${stmt.endDate}` : stmt.date || '—',
        netPayable,
        paidAmount: pay.paidAmount,
        remainingPayable: pay.remainingPayable,
        paymentStatus: pay.paymentStatus,
        paymentProgressPct: pay.paymentProgressPct,
        paymentRecords: Array.isArray(stmt.paymentRecords) ? stmt.paymentRecords : [],
        lastPaymentDate: pay.lastPaymentDate,
        overdueDays: pay.overdueDays,
        elapsedDaysSinceApproval: pay.elapsedDaysSinceApproval,
        isOverdue5090: pay.isOverdue5090,
        isProjectLocked: isProjectLockedStatus(proj),
        rawRecord: stmt,
      });
    }

    // 2. Approved CBS Statements
    for (const cbs of cbsStatements) {
      if (!isInSelectedScope(cbs.projectId)) continue;
      if (!isStatementEmployerApproved(cbs)) continue;
      if (seenTreasuryStmtIds.has(String(cbs.id))) continue;
      seenTreasuryStmtIds.add(String(cbs.id));
      const proj = projectsById.get(cbs.projectId);
      const netPayable = Math.max(
        0,
        Math.round(
          Number(
            (cbs as any).financialSnapshot?.periodNetPayable ??
              cbs.netAmount ??
              cbs.netPayableAmount ??
              cbs.grossAmount ??
              0
          )
        )
      );
      const pay = computeStatementPaymentSummary(cbs as any, netPayable, nowMs, 20);
      items.push({
        key: `CBS:${cbs.id}`,
        id: cbs.id,
        projectId: cbs.projectId,
        projectTitle: proj?.title || 'پروژه',
        currency: proj?.currency || 'ریال',
        kind: 'CBS_STATEMENT',
        storageKey: 'hamyar_cbs_statements',
        number: cbs.number || '—',
        title: cbs.description || `صورت‌وضعیت CBS شماره ${cbs.number}`,
        date: cbs.date || cbs.endDate || '—',
        periodLabel: cbs.startDate && cbs.endDate ? `${cbs.startDate} تا ${cbs.endDate}` : cbs.date || '—',
        netPayable,
        paidAmount: pay.paidAmount,
        remainingPayable: pay.remainingPayable,
        paymentStatus: pay.paymentStatus,
        paymentProgressPct: pay.paymentProgressPct,
        paymentRecords: Array.isArray(cbs.paymentRecords) ? cbs.paymentRecords : [],
        lastPaymentDate: pay.lastPaymentDate,
        overdueDays: pay.overdueDays,
        elapsedDaysSinceApproval: pay.elapsedDaysSinceApproval,
        isOverdue5090: pay.isOverdue5090,
        isProjectLocked: isProjectLockedStatus(proj),
        rawRecord: cbs,
      });
    }

    // 3. Approved Adjustments
    for (const adj of adjustments) {
      if (!isInSelectedScope(adj.projectId)) continue;
      if (!isAdjustmentRecordApproved(adj)) continue;
      const proj = projectsById.get(adj.projectId);
      const linkedStmt = stmtLookup.get(adj.statementId);
      const netPayable = estimateAdjustmentPayableFallback(adj, linkedStmt, proj, cbsNodes);
      const pay = computeStatementPaymentSummary(adj as any, Math.max(0, netPayable), nowMs, 20);
      const cTypeUpper = String(proj?.contractType || '').trim().toUpperCase();
      const adjDocLabel =
        cTypeUpper === 'LUMP_SUM'
          ? 'تعدیل قرارداد سرجمع'
          : cTypeUpper === 'CBS'
            ? 'تعدیل قرارداد EPC/CBS'
            : 'تعدیل آحاد بها';
      items.push({
        key: `ADJ:${adj.id}`,
        id: adj.id,
        projectId: adj.projectId,
        projectTitle: proj?.title || 'پروژه',
        currency: proj?.currency || 'ریال',
        kind: 'ADJUSTMENT',
        docLabel: adjDocLabel,
        storageKey: 'hamyar_adjustments',
        number: adj.number || '—',
        title:
          adj.description ||
          `${adjDocLabel} ${linkedStmt ? `مرتبط با صورت‌وضعیت ${linkedStmt.number}` : ''}`,
        date: adj.date || '—',
        periodLabel: adj.baseIndexPeriod ? `مبنا: ${adj.baseIndexPeriod}` : adj.date || '—',
        netPayable,
        paidAmount: pay.paidAmount,
        remainingPayable: netPayable < 0 ? netPayable : pay.remainingPayable,
        paymentStatus: pay.paymentStatus,
        paymentProgressPct: pay.paymentProgressPct,
        paymentRecords: Array.isArray(adj.paymentRecords) ? adj.paymentRecords : [],
        lastPaymentDate: pay.lastPaymentDate,
        overdueDays: pay.overdueDays,
        elapsedDaysSinceApproval: pay.elapsedDaysSinceApproval,
        isOverdue5090: pay.isOverdue5090,
        isProjectLocked: isProjectLockedStatus(proj),
        rawRecord: adj,
      });
    }

    return items.sort((a, b) => {
      if (a.isOverdue5090 !== b.isOverdue5090) return a.isOverdue5090 ? -1 : 1;
      if (b.overdueDays !== a.overdueDays) return b.overdueDays - a.overdueDays;
      return String(b.date).localeCompare(String(a.date));
    });
  }, [statements, cbsStatements, cbsNodes, adjustments, isInSelectedScope, projectsById]);

  const filteredTreasuryItems = useMemo(() => {
    const q = normalizeDigits(treasurySearch).trim().toLowerCase();
    return treasuryItems.filter((item) => {
      if (treasuryTypeFilter !== 'ALL' && item.kind !== treasuryTypeFilter) return false;
      if (treasuryStatusFilter === 'OPEN' && item.paymentStatus === 'PAID') return false;
      if (treasuryStatusFilter === 'OVERDUE_5090' && !item.isOverdue5090) return false;
      if (treasuryStatusFilter === 'PAID' && item.paymentStatus !== 'PAID') return false;
      if (!q) return true;
      const haystack = normalizeDigits(
        `${item.number} ${item.title} ${item.projectTitle} ${item.date} ${item.paymentRecords
          .map((r) => r.referenceNo || '')
          .join(' ')}`
      ).toLowerCase();
      return haystack.includes(q);
    });
  }, [treasuryItems, treasuryTypeFilter, treasuryStatusFilter, treasurySearch]);

  const treasuryKpis = useMemo(() => {
    let totalApproved = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    let overdueCount = 0;
    let overdueAmount = 0;
    for (const item of treasuryItems) {
      totalApproved += item.netPayable;
      totalPaid += item.paidAmount;
      totalRemaining += item.remainingPayable;
      if (item.isOverdue5090) {
        overdueCount += 1;
        overdueAmount += item.remainingPayable;
      }
    }
    const settledPct = totalApproved > 0 ? Math.min(100, (totalPaid / totalApproved) * 100) : 0;
    return {
      totalApproved,
      totalPaid,
      totalRemaining,
      overdueCount,
      overdueAmount,
      settledPct,
    };
  }, [treasuryItems]);

  const selectedTreasuryItem = useMemo(
    () => treasuryItems.find((i) => i.key === selectedTreasuryKey) || null,
    [treasuryItems, selectedTreasuryKey]
  );

  const openDisbursementDrawer = (item: UnifiedTreasuryItem) => {
    setSelectedTreasuryKey(item.key);
    setPayDate(getTodayShamsi());
    setPayAmountInput(item.remainingPayable > 0 ? String(item.remainingPayable) : '');
    setPayMethod('BANK_TRANSFER');
    setPayRefNo('');
    setPayMaturityDate('');
    setPayNote('');
    setConfirmDeletePayId(null);
  };

  const persistDisbursementRecords = (
    item: UnifiedTreasuryItem,
    nextRecords: StatementPaymentRecord[],
    auditSummary: string
  ) => {
    const paidAmount = nextRecords.reduce(
      (sum, r) => sum + Math.max(0, Math.round(Number(r.amount || 0))),
      0
    );
    const paymentStatus: StatementPaymentStatus =
      item.netPayable > 0 && paidAmount >= item.netPayable
        ? 'PAID'
        : paidAmount > 0
          ? 'PARTIAL'
          : 'UNPAID';
    const lastPaymentDate =
      nextRecords.length > 0 ? nextRecords[nextRecords.length - 1].date : undefined;

    const existingAll = readArrayFromStorage<any>(item.storageKey);
    const updatedAll = existingAll.map((doc) => {
      if (doc.id !== item.id) return doc;
      return {
        ...doc,
        paymentRecords: nextRecords,
        paidAmount,
        paymentStatus,
        lastPaymentDate,
      };
    });

    const events =
      item.storageKey === 'hamyar_adjustments'
        ? ['adjustments-updated', 'finance-records-updated']
        : ['statements-updated', 'cbs-statements-updated', 'finance-records-updated'];

    persistArrayToStorage(item.storageKey, updatedAll, events);

    SystemAdminService.addAuditLog({
      action: 'FINANCE_DISBURSEMENT',
      details: auditSummary,
      source: 'امور مالی و حسابداری',
      sourceType: 'FINANCE',
    });

    loadAllData();
  };

  const handleAddDisbursement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTreasuryItem) return;
    if (!canRecordDisbursement || selectedTreasuryItem.isProjectLocked) {
      appToast.error('تنها کارفرما یا مدیر سیستم روی پروژه‌های فعال مجاز به ثبت پرداخت هستند.');
      return;
    }
    const amount = parseMoneyInput(payAmountInput);
    if (amount <= 0) {
      appToast.error('مبلغ پرداخت باید عددی معتبر و بزرگ‌تر از صفر باشد.');
      return;
    }
    const dateClean = normalizeDigits(payDate).trim() || getTodayShamsi();
    const newRec: StatementPaymentRecord = {
      id: `pay_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      date: dateClean,
      amount,
      method: payMethod,
      referenceNo: payRefNo.trim().slice(0, 160) || undefined,
      maturityDate:
        (payMethod === 'TREASURY_BILL' || payMethod === 'CHEQUE') && payMaturityDate.trim()
          ? normalizeDigits(payMaturityDate).trim().slice(0, 32)
          : undefined,
      note: payNote.trim().slice(0, 500) || undefined,
      recordedBy: actorDisplayName,
      recordedAt: new Date().toISOString(),
    };

    const nextRecords = [...selectedTreasuryItem.paymentRecords, newRec];
    persistDisbursementRecords(
      selectedTreasuryItem,
      nextRecords,
      `ثبت پرداخت به مبلغ ${formatMoney(amount)} ${selectedTreasuryItem.currency} (${PAYMENT_METHOD_LABELS[payMethod]}) بابت ${selectedTreasuryItem.docLabel || DOC_KIND_LABELS[selectedTreasuryItem.kind]} شماره ${selectedTreasuryItem.number} — پروژه ${selectedTreasuryItem.projectTitle}`
    );

    setPayAmountInput('');
    setPayRefNo('');
    setPayMaturityDate('');
    setPayNote('');
    appToast.success('سند پرداخت با موفقیت در خزانه‌داری ثبت و با دفتر فنی همگام‌سازی شد.');
  };

  const handleDeleteDisbursement = (payId: string) => {
    if (!selectedTreasuryItem || !canRecordDisbursement || selectedTreasuryItem.isProjectLocked) {
      return;
    }
    const target = selectedTreasuryItem.paymentRecords.find((r) => r.id === payId);
    const nextRecords = selectedTreasuryItem.paymentRecords.filter((r) => r.id !== payId);
    persistDisbursementRecords(
      selectedTreasuryItem,
      nextRecords,
      `حذف ردیف پرداخت به مبلغ ${formatMoney(target?.amount || 0)} ${selectedTreasuryItem.currency} از ${selectedTreasuryItem.docLabel || DOC_KIND_LABELS[selectedTreasuryItem.kind]} شماره ${selectedTreasuryItem.number}`
    );
    setConfirmDeletePayId(null);
    appToast.success('ردیف پرداخت با موفقیت حذف شد.');
  };

  const handleExportTreasuryCsv = () => {
    const headers = [
      'پروژه',
      'نوع سند',
      'شماره سند',
      'شرح / دوره',
      'تاریخ سند',
      `خالص قابل پرداخت (${activeCurrency})`,
      `پرداخت‌شده (${activeCurrency})`,
      `مانده قابل پرداخت (${activeCurrency})`,
      'درصد تسویه',
      'وضعیت پرداخت',
      'روزهای تاخیر ماده ۳۷ / ۵۰۹۰',
      'آخرین تاریخ پرداخت',
    ];
    const rows = filteredTreasuryItems.map((i) => [
      i.projectTitle,
      i.docLabel || DOC_KIND_LABELS[i.kind],
      i.number,
      i.title,
      i.date,
      i.netPayable,
      i.paidAmount,
      i.remainingPayable,
      `${i.paymentProgressPct.toFixed(1)}%`,
      i.paymentStatus === 'PAID'
        ? 'تسویه‌شده'
        : i.paymentStatus === 'PARTIAL'
          ? 'پرداخت جزئی'
          : 'پرداخت‌نشده',
      i.overdueDays,
      i.lastPaymentDate || '—',
    ]);
    downloadCsvFile(`treasury_disbursements_${getTodayShamsi().replace(/\//g, '-')}.csv`, headers, rows);
    appToast.success('فایل اکسل خزانه‌داری آماده و دانلود شد.');
  };

  // =========================================================================
  // TAB 2 & TAB 3: Statutory Breakdowns (Advance, Retention, SSO, Tax, VAT)
  // =========================================================================
  const statutoryStatementRows = useMemo(() => {
    const rows: Array<{
      id: string;
      projectId: string;
      projectTitle: string;
      currency: string;
      number: string;
      date: string;
      periodLabel: string;
      periodGross: number;
      periodAdvance: number;
      periodRetention: number;
      periodInsurance: number;
      periodTax: number;
      periodVat: number;
      periodNetPayable: number;
      applyStatutory: boolean;
    }> = [];

    for (const stmt of statements) {
      if (!isInSelectedScope(stmt.projectId)) continue;
      if (!isStatementEmployerApproved(stmt)) continue;
      const proj = projectsById.get(stmt.projectId);
      const snap = stmt.financialSnapshot;

      let periodGross = 0;
      let periodAdvance = 0;
      let periodRetention = 0;
      let periodInsurance = 0;
      let periodTax = 0;
      let periodVat = 0;
      let periodNetPayable = 0;

      if (snap) {
        periodGross = Math.round(Number(snap.periodGross || 0));
        periodAdvance = Math.round(Number(snap.periodAdvance || 0));
        periodRetention = Math.round(Number(snap.periodPerformance || 0));
        periodInsurance = Math.round(Number(snap.periodInsurance || 0));
        periodTax = Math.round(Number(snap.periodTax || 0));
        periodVat = Math.round(Number(snap.periodVat || 0));
        periodNetPayable = Math.round(Number(snap.periodNetPayable || 0));
      } else {
        const cumGross = Math.round(Number(stmt.cumulativeAmount || 0));
        const perGross = Math.round(Number(stmt.periodAmount || 0));
        const prevGross = Math.max(0, cumGross - perGross);
        const bd = computeStatementStatutoryBreakdown({
          project: proj,
          previousGross: prevGross,
          cumulativeGross: cumGross,
          statementType: stmt.statementType,
          applyStatutoryDeductions: stmt.applyStatutoryDeductions,
          applyVat: stmt.applyVat,
        });
        periodGross = perGross;
        periodAdvance = bd.periodAdvance;
        periodRetention = bd.periodPerformance;
        periodInsurance = bd.periodInsurance;
        periodTax = bd.periodTax;
        periodVat = bd.periodVat;
        periodNetPayable = bd.periodNetPayable;
      }

      rows.push({
        id: stmt.id,
        projectId: stmt.projectId,
        projectTitle: proj?.title || 'پروژه',
        currency: proj?.currency || 'ریال',
        number: stmt.number,
        date: stmt.date || stmt.endDate || '—',
        periodLabel: stmt.startDate && stmt.endDate ? `${stmt.startDate} تا ${stmt.endDate}` : stmt.date || '—',
        periodGross,
        periodAdvance,
        periodRetention,
        periodInsurance,
        periodTax,
        periodVat,
        periodNetPayable,
        applyStatutory: stmt.applyStatutoryDeductions !== false,
      });
    }

    return rows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }, [statements, isInSelectedScope, projectsById]);

  const advanceAndRetentionKardex = useMemo(() => {
    const scopedProjects =
      selectedProjectId === 'ALL'
        ? projects
        : activeProject
          ? [activeProject]
          : [];
    const totalAdvanceCap = scopedProjects.reduce(
      (sum, p) => sum + Math.round(resolveProjectAdvancePaymentCap(p)),
      0
    );
    const totalRecoveredAdvance = statutoryStatementRows.reduce(
      (sum, r) => sum + Math.max(0, r.periodAdvance),
      0
    );
    const remainingAdvance = Math.max(0, totalAdvanceCap - totalRecoveredAdvance);
    const advanceRecoveryPct =
      totalAdvanceCap > 0 ? Math.min(100, (totalRecoveredAdvance / totalAdvanceCap) * 100) : 0;

    const totalHeldRetention = statutoryStatementRows.reduce(
      (sum, r) => sum + Math.max(0, r.periodRetention),
      0
    );
    const provisionalReleaseHalf = Math.round(totalHeldRetention * 0.5);
    const finalReleaseHalf = totalHeldRetention - provisionalReleaseHalf;

    return {
      totalAdvanceCap,
      totalRecoveredAdvance,
      remainingAdvance,
      advanceRecoveryPct,
      totalHeldRetention,
      provisionalReleaseHalf,
      finalReleaseHalf,
    };
  }, [projects, activeProject, selectedProjectId, statutoryStatementRows]);

  // =========================================================================
  // TAB 2: Bank Guarantees / Bonds Register
  // =========================================================================
  const scopedBonds = useMemo(() => {
    return bonds
      .filter((b) => isInSelectedScope(b.projectId))
      .map((b) => {
        const daysLeft = computeDaysUntilShamsi(b.expiryDate);
        const derivedExpired =
          b.status !== 'RELEASED' && daysLeft !== null && daysLeft < 0;
        const isExpiringSoon =
          b.status !== 'RELEASED' &&
          daysLeft !== null &&
          daysLeft >= 0 &&
          daysLeft <= 30;
        return {
          ...b,
          projectTitle: projectsById.get(b.projectId)?.title || 'پروژه',
          currency: projectsById.get(b.projectId)?.currency || 'ریال',
          daysLeft,
          derivedExpired,
          isExpiringSoon,
        };
      })
      .sort((a, b) => {
        if (a.status === 'RELEASED' && b.status !== 'RELEASED') return 1;
        if (b.status === 'RELEASED' && a.status !== 'RELEASED') return -1;
        return (a.daysLeft ?? 99999) - (b.daysLeft ?? 99999);
      });
  }, [bonds, isInSelectedScope, projectsById]);

  const filteredBonds = useMemo(() => {
    const q = normalizeDigits(bondSearch).trim().toLowerCase();
    return scopedBonds.filter((b) => {
      if (bondTypeFilter !== 'ALL' && b.bondType !== bondTypeFilter) return false;
      if (bondStatusFilter === 'OPEN' && (b.status === 'RELEASED' || b.derivedExpired)) return false;
      if (bondStatusFilter === 'EXPIRING' && !b.isExpiringSoon && !b.derivedExpired) return false;
      if (bondStatusFilter === 'RELEASED' && b.status !== 'RELEASED') return false;
      if (!q) return true;
      return normalizeDigits(
        `${b.bondNumber} ${b.issuingBank} ${b.projectTitle} ${b.beneficiary || ''} ${b.note || ''}`
      )
        .toLowerCase()
        .includes(q);
    });
  }, [scopedBonds, bondTypeFilter, bondStatusFilter, bondSearch]);

  const bondKpis = useMemo(() => {
    let activeTotalAmount = 0;
    let activeCount = 0;
    let expiringSoonCount = 0;
    let expiredCount = 0;
    let releasedTotalAmount = 0;

    for (const b of scopedBonds) {
      if (b.status === 'RELEASED') {
        releasedTotalAmount += b.amount;
      } else {
        activeTotalAmount += b.amount;
        activeCount += 1;
        if (b.derivedExpired || b.status === 'EXPIRED') expiredCount += 1;
        else if (b.isExpiringSoon) expiringSoonCount += 1;
      }
    }
    return {
      activeTotalAmount,
      activeCount,
      expiringSoonCount,
      expiredCount,
      releasedTotalAmount,
    };
  }, [scopedBonds]);

  const openCreateBondModal = () => {
    const defaultPid =
      selectedProjectId !== 'ALL'
        ? selectedProjectId
        : projects.find((p) => !isProjectLockedStatus(p))?.id || projects[0]?.id || '';
    const defaultProj = projectsById.get(defaultPid);
    setEditingBondId(null);
    setBondForm({
      projectId: defaultPid,
      bondType: 'PERFORMANCE',
      bondNumber: '',
      issuingBank: '',
      amount: '',
      issueDate: getTodayShamsi(),
      expiryDate: '',
      status: 'ACTIVE',
      beneficiary: defaultProj?.employerName || '',
      note: '',
    });
    setIsBondModalOpen(true);
  };

  const openEditBondModal = (bond: FinanceBankBond) => {
    setEditingBondId(bond.id);
    setBondForm({
      projectId: bond.projectId,
      bondType: bond.bondType,
      bondNumber: bond.bondNumber,
      issuingBank: bond.issuingBank,
      amount: String(bond.amount),
      issueDate: bond.issueDate,
      expiryDate: bond.expiryDate,
      status: bond.status,
      beneficiary: bond.beneficiary || '',
      note: bond.note || '',
    });
    setIsBondModalOpen(true);
  };

  const handleSaveBond = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageBondsAndTax) {
      appToast.error('شما مجوز ثبت یا ویرایش ضمانت‌نامه را ندارید.');
      return;
    }
    const targetProj = projectsById.get(bondForm.projectId);
    if (!targetProj || isProjectLockedStatus(targetProj)) {
      appToast.error('لطفاً یک پروژه فعال و باز انتخاب کنید.');
      return;
    }
    const amount = parseMoneyInput(bondForm.amount);
    if (!bondForm.bondNumber.trim() || !bondForm.issuingBank.trim() || amount <= 0) {
      appToast.error('شماره ضمانت‌نامه، بانک صادرکننده و مبلغ معتبر الزامی هستند.');
      return;
    }
    const safeStatus: FinanceBondStatus =
      !canSealOrDeleteLedger && bondForm.status === 'RELEASED' ? 'ACTIVE' : bondForm.status;

    const nowIso = new Date().toISOString();
    const allExisting = readArrayFromStorage<FinanceBankBond>(BONDS_STORAGE_KEY);
    let nextAll: FinanceBankBond[];

    if (editingBondId) {
      nextAll = allExisting.map((b) =>
        b.id === editingBondId
          ? {
              ...b,
              projectId: bondForm.projectId,
              bondType: bondForm.bondType,
              bondNumber: bondForm.bondNumber.trim().slice(0, 120),
              issuingBank: bondForm.issuingBank.trim().slice(0, 180),
              amount,
              issueDate: normalizeDigits(bondForm.issueDate).trim().slice(0, 32),
              expiryDate: normalizeDigits(bondForm.expiryDate).trim().slice(0, 32),
              status: safeStatus,
              beneficiary: bondForm.beneficiary.trim().slice(0, 180) || undefined,
              note: bondForm.note.trim().slice(0, 800) || undefined,
              updatedAt: nowIso,
            }
          : b
      );
    } else {
      const created: FinanceBankBond = {
        id: `bond_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        projectId: bondForm.projectId,
        bondType: bondForm.bondType,
        bondNumber: bondForm.bondNumber.trim().slice(0, 120),
        issuingBank: bondForm.issuingBank.trim().slice(0, 180),
        amount,
        issueDate: normalizeDigits(bondForm.issueDate).trim().slice(0, 32) || getTodayShamsi(),
        expiryDate: normalizeDigits(bondForm.expiryDate).trim().slice(0, 32),
        status: safeStatus,
        beneficiary: bondForm.beneficiary.trim().slice(0, 180) || undefined,
        note: bondForm.note.trim().slice(0, 800) || undefined,
        createdBy: actorDisplayName,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextAll = [created, ...allExisting];
    }

    persistArrayToStorage(BONDS_STORAGE_KEY, nextAll, ['finance-records-updated']);
    SystemAdminService.addAuditLog({
      action: editingBondId ? 'UPDATE_FINANCE_BOND' : 'CREATE_FINANCE_BOND',
      details: `${editingBondId ? 'ویرایش' : 'ثبت'} ضمانت‌نامه ${BOND_TYPE_LABELS[bondForm.bondType]} به شماره ${bondForm.bondNumber.trim()} (${formatMoney(amount)} ${targetProj.currency || 'ریال'})`,
      source: 'امور مالی و حسابداری',
      sourceType: 'FINANCE',
    });

    setIsBondModalOpen(false);
    loadAllData();
    appToast.success(editingBondId ? 'ضمانت‌نامه بروزرسانی شد.' : 'ضمانت‌نامه جدید با موفقیت ثبت شد.');
  };

  const handleDeleteBond = (id: string) => {
    if (!canSealOrDeleteLedger) return;
    const allExisting = readArrayFromStorage<FinanceBankBond>(BONDS_STORAGE_KEY);
    const target = allExisting.find((b) => b.id === id);
    const nextAll = allExisting.filter((b) => b.id !== id);
    persistArrayToStorage(BONDS_STORAGE_KEY, nextAll, ['finance-records-updated']);
    if (target) {
      SystemAdminService.addAuditLog({
        action: 'DELETE_FINANCE_BOND',
        details: `حذف ضمانت‌نامه شماره ${target.bondNumber}`,
        source: 'امور مالی و حسابداری',
        sourceType: 'FINANCE',
      });
    }
    setConfirmDeleteBondId(null);
    loadAllData();
    appToast.success('ضمانت‌نامه حذف شد.');
  };

  const handleExportBondsCsv = () => {
    const headers = [
      'پروژه',
      'نوع ضمانت‌نامه',
      'شماره ضمانت‌نامه',
      'بانک صادرکننده',
      `مبلغ (${activeCurrency})`,
      'تاریخ صدور',
      'تاریخ سررسید',
      'روز تا سررسید',
      'وضعیت',
      'ذینفع',
      'توضیحات',
    ];
    const rows = filteredBonds.map((b) => [
      b.projectTitle,
      BOND_TYPE_LABELS[b.bondType],
      b.bondNumber,
      b.issuingBank,
      b.amount,
      b.issueDate,
      b.expiryDate,
      b.daysLeft !== null ? b.daysLeft : '—',
      BOND_STATUS_LABELS[b.derivedExpired ? 'EXPIRED' : b.status],
      b.beneficiary || '—',
      b.note || '',
    ]);
    downloadCsvFile(`bank_bonds_${getTodayShamsi().replace(/\//g, '-')}.csv`, headers, rows);
    appToast.success('فایل اکسل ضمانت‌نامه‌ها دانلود شد.');
  };

  // =========================================================================
  // TAB 3: SSO (Art. 38), Withholding Tax & VAT Remittance Ledger
  // =========================================================================
  const scopedTaxRecords = useMemo(() => {
    return taxRecords
      .filter((r) => isInSelectedScope(r.projectId))
      .map((r) => ({
        ...r,
        projectTitle: projectsById.get(r.projectId)?.title || 'پروژه',
        currency: projectsById.get(r.projectId)?.currency || 'ریال',
      }))
      .sort((a, b) => String(b.paymentDate || '').localeCompare(String(a.paymentDate || '')));
  }, [taxRecords, isInSelectedScope, projectsById]);

  const filteredTaxRecords = useMemo(() => {
    const q = normalizeDigits(taxSearch).trim().toLowerCase();
    return scopedTaxRecords.filter((r) => {
      if (taxKindFilter !== 'ALL' && r.kind !== taxKindFilter) return false;
      if (taxStatusFilter !== 'ALL' && r.status !== taxStatusFilter) return false;
      if (!q) return true;
      return normalizeDigits(
        `${r.periodTitle} ${r.workshopRowCode || ''} ${r.receiptNo || ''} ${r.statementNumber || ''} ${r.projectTitle}`
      )
        .toLowerCase()
        .includes(q);
    });
  }, [scopedTaxRecords, taxKindFilter, taxStatusFilter, taxSearch]);

  const taxKpis = useMemo(() => {
    const withheldSso = statutoryStatementRows.reduce((s, r) => s + Math.max(0, r.periodInsurance), 0);
    const withheldTax = statutoryStatementRows.reduce((s, r) => s + Math.max(0, r.periodTax), 0);
    const totalVat = statutoryStatementRows.reduce((s, r) => s + Math.max(0, r.periodVat), 0);

    let remittedSso = 0;
    let remittedTax = 0;
    let remittedVat = 0;
    for (const rec of scopedTaxRecords) {
      if (rec.status === 'PENDING') continue;
      if (rec.kind === 'SSO_INSURANCE') remittedSso += rec.amount;
      else if (rec.kind === 'WITHHOLDING_TAX') remittedTax += rec.amount;
      else if (rec.kind === 'VAT_RETURN') remittedVat += rec.amount;
    }

    const totalLiability = withheldSso + withheldTax + totalVat;
    const totalRemitted = remittedSso + remittedTax + remittedVat;
    const remainingObligation = Math.max(0, totalLiability - totalRemitted);

    return {
      withheldSso,
      remittedSso,
      withheldTax,
      remittedTax,
      totalVat,
      remittedVat,
      remainingObligation,
    };
  }, [statutoryStatementRows, scopedTaxRecords]);

  const openCreateTaxModal = (prefill?: {
    projectId?: string;
    kind?: FinanceTaxRecordKind;
    statementId?: string;
    statementNumber?: string;
    periodTitle?: string;
    amount?: number;
  }) => {
    const defaultPid =
      prefill?.projectId ||
      (selectedProjectId !== 'ALL'
        ? selectedProjectId
        : projects.find((p) => !isProjectLockedStatus(p))?.id || projects[0]?.id || '');
    setEditingTaxId(null);
    setTaxForm({
      projectId: defaultPid,
      kind: prefill?.kind || 'SSO_INSURANCE',
      statementId: prefill?.statementId || '',
      statementNumber: prefill?.statementNumber || '',
      workshopRowCode: '',
      periodTitle: prefill?.periodTitle || '',
      amount: prefill?.amount && prefill.amount > 0 ? String(prefill.amount) : '',
      paymentDate: getTodayShamsi(),
      receiptNo: '',
      status: 'PAID',
      note: '',
    });
    setIsTaxModalOpen(true);
  };

  const openEditTaxModal = (rec: FinanceTaxClearanceRecord) => {
    setEditingTaxId(rec.id);
    setTaxForm({
      projectId: rec.projectId,
      kind: rec.kind,
      statementId: rec.statementId || '',
      statementNumber: rec.statementNumber || '',
      workshopRowCode: rec.workshopRowCode || '',
      periodTitle: rec.periodTitle,
      amount: String(rec.amount),
      paymentDate: rec.paymentDate,
      receiptNo: rec.receiptNo || '',
      status: rec.status,
      note: rec.note || '',
    });
    setIsTaxModalOpen(true);
  };

  const handleSaveTaxRecord = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageBondsAndTax) {
      appToast.error('شما مجوز ثبت یا ویرایش سوابق بیمه و مالیات را ندارید.');
      return;
    }
    const targetProj = projectsById.get(taxForm.projectId);
    if (!targetProj || isProjectLockedStatus(targetProj)) {
      appToast.error('لطفاً یک پروژه فعال و باز انتخاب کنید.');
      return;
    }
    const amount = parseMoneyInput(taxForm.amount);
    if (!taxForm.periodTitle.trim() || amount <= 0) {
      appToast.error('عنوان دوره و مبلغ واریزی معتبر الزامی هستند.');
      return;
    }
    const safeStatus: FinanceTaxRecordStatus =
      !canSealOrDeleteLedger && taxForm.status === 'CLEARED' ? 'PAID' : taxForm.status;

    const nowIso = new Date().toISOString();
    const allExisting = readArrayFromStorage<FinanceTaxClearanceRecord>(TAX_STORAGE_KEY);
    let nextAll: FinanceTaxClearanceRecord[];

    if (editingTaxId) {
      nextAll = allExisting.map((r) =>
        r.id === editingTaxId
          ? {
              ...r,
              projectId: taxForm.projectId,
              kind: taxForm.kind,
              statementId: taxForm.statementId || undefined,
              statementNumber: taxForm.statementNumber.trim().slice(0, 80) || undefined,
              workshopRowCode: taxForm.workshopRowCode.trim().slice(0, 80) || undefined,
              periodTitle: taxForm.periodTitle.trim().slice(0, 180),
              amount,
              paymentDate: normalizeDigits(taxForm.paymentDate).trim().slice(0, 32),
              receiptNo: taxForm.receiptNo.trim().slice(0, 160) || undefined,
              status: safeStatus,
              note: taxForm.note.trim().slice(0, 800) || undefined,
              updatedAt: nowIso,
            }
          : r
      );
    } else {
      const created: FinanceTaxClearanceRecord = {
        id: `tax_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        projectId: taxForm.projectId,
        kind: taxForm.kind,
        statementId: taxForm.statementId || undefined,
        statementNumber: taxForm.statementNumber.trim().slice(0, 80) || undefined,
        workshopRowCode: taxForm.workshopRowCode.trim().slice(0, 80) || undefined,
        periodTitle: taxForm.periodTitle.trim().slice(0, 180),
        amount,
        paymentDate: normalizeDigits(taxForm.paymentDate).trim().slice(0, 32) || getTodayShamsi(),
        receiptNo: taxForm.receiptNo.trim().slice(0, 160) || undefined,
        status: safeStatus,
        note: taxForm.note.trim().slice(0, 800) || undefined,
        createdBy: actorDisplayName,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextAll = [created, ...allExisting];
    }

    persistArrayToStorage(TAX_STORAGE_KEY, nextAll, ['finance-records-updated']);
    SystemAdminService.addAuditLog({
      action: editingTaxId ? 'UPDATE_FINANCE_TAX' : 'CREATE_FINANCE_TAX',
      details: `${editingTaxId ? 'ویرایش' : 'ثبت'} سابقه ${TAX_KIND_LABELS[taxForm.kind]} — ${taxForm.periodTitle.trim()} (${formatMoney(amount)} ${targetProj.currency || 'ریال'})`,
      source: 'امور مالی و حسابداری',
      sourceType: 'FINANCE',
    });

    setIsTaxModalOpen(false);
    loadAllData();
    appToast.success(editingTaxId ? 'سابقه بیمه/مالیات بروزرسانی شد.' : 'فیش / مفاصاحساب با موفقیت ثبت شد.');
  };

  const handleDeleteTaxRecord = (id: string) => {
    if (!canSealOrDeleteLedger) return;
    const allExisting = readArrayFromStorage<FinanceTaxClearanceRecord>(TAX_STORAGE_KEY);
    const target = allExisting.find((r) => r.id === id);
    const nextAll = allExisting.filter((r) => r.id !== id);
    persistArrayToStorage(TAX_STORAGE_KEY, nextAll, ['finance-records-updated']);
    if (target) {
      SystemAdminService.addAuditLog({
        action: 'DELETE_FINANCE_TAX',
        details: `حذف سابقه ${TAX_KIND_LABELS[target.kind]} (${target.periodTitle})`,
        source: 'امور مالی و حسابداری',
        sourceType: 'FINANCE',
      });
    }
    setConfirmDeleteTaxId(null);
    loadAllData();
    appToast.success('سابقه حذف شد.');
  };

  const handleExportTaxCsv = () => {
    const headers = [
      'پروژه',
      'نوع سابقه',
      'دوره / شرح',
      'شماره صورت‌وضعیت',
      'کد کارگاه / ردیف پیمان',
      `مبلغ (${activeCurrency})`,
      'تاریخ واریز / صدور',
      'شماره فیش / مفاصاحساب',
      'وضعیت',
      'توضیحات',
    ];
    const rows = filteredTaxRecords.map((r) => [
      r.projectTitle,
      TAX_KIND_LABELS[r.kind],
      r.periodTitle,
      r.statementNumber || '—',
      r.workshopRowCode || '—',
      r.amount,
      r.paymentDate,
      r.receiptNo || '—',
      TAX_STATUS_LABELS[r.status],
      r.note || '',
    ]);
    downloadCsvFile(`sso_tax_vat_ledger_${getTodayShamsi().replace(/\//g, '-')}.csv`, headers, rows);
    appToast.success('فایل اکسل کاردکس بیمه و مالیات دانلود شد.');
  };

  const handleProjectChange = (pid: string) => {
    setSelectedProjectId(pid);
    if (pid !== 'ALL') {
      localStorage.setItem('hamyar_selected_project_id', pid);
      try {
        window.dispatchEvent(new Event('project-changed'));
      } catch {}
    }
  };

  return (
    <div dir="rtl" className="min-h-full bg-[#faf8f4] dark:bg-stone-950 text-stone-900 dark:text-stone-100 p-4 md:p-6 lg:p-8 space-y-6">
      {/* Top Workspace Header */}
      <header className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-5 border-b border-stone-200 dark:border-stone-800">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
            <span>مدیریت پیمان و خزانه‌داری</span>
            <span aria-hidden="true">/</span>
            <span>امور مالی و حسابداری</span>
            {activeProject && (
              <>
                <span aria-hidden="true">/</span>
                <span className="truncate max-w-xs text-stone-700 dark:text-stone-300 font-medium">
                  {activeProject.title}
                </span>
              </>
            )}
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-50">
            امور مالی، خزانه‌داری و حسابداری پیمانکاری
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            خزانه‌داری و پرداخت صورت‌وضعیت‌ها، ضمانت‌نامه‌ها، بیمه و مالیات، دفتر کل دوبل، بهای تمام‌شده و سود و زیان پیمان
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <label htmlFor="finance-project-select" className="text-xs font-medium text-stone-500 dark:text-stone-400 whitespace-nowrap">
              پروژه:
            </label>
            <select
              id="finance-project-select"
              value={selectedProjectId}
              onChange={(e) => handleProjectChange(e.target.value)}
              className="h-10 min-w-[210px] max-w-[300px] px-3 text-sm bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-stone-900/20 dark:focus:ring-amber-400/30"
            >
              <option value="ALL">همه پروژه‌های مجاز ({projects.length.toLocaleString('fa-IR')})</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} {isProjectLockedStatus(p) ? '(قفل / بایگانی)' : ''}
                </option>
              ))}
            </select>
          </div>

          {tab === 'finance-bonds' && canManageBondsAndTax && !isScopeLocked && (
            <button
              type="button"
              onClick={openCreateBondModal}
              className="h-10 px-4 inline-flex items-center gap-2 rounded-lg bg-stone-900 dark:bg-amber-400 text-white dark:text-stone-950 text-sm font-medium hover:bg-stone-800 dark:hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus size={16} />
              ثبت ضمانت‌نامه
            </button>
          )}

          {tab === 'finance-tax' && canManageBondsAndTax && !isScopeLocked && (
            <button
              type="button"
              onClick={() => openCreateTaxModal()}
              className="h-10 px-4 inline-flex items-center gap-2 rounded-lg bg-stone-900 dark:bg-amber-400 text-white dark:text-stone-950 text-sm font-medium hover:bg-stone-800 dark:hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus size={16} />
              ثبت فیش / مفاصاحساب
            </button>
          )}

          {tab === 'finance-ledger' && canManageBondsAndTax && !isScopeLocked && (
            <button
              type="button"
              onClick={() => setPhase3CreateSignal((s) => s + 1)}
              className="h-10 px-4 inline-flex items-center gap-2 rounded-lg bg-stone-900 dark:bg-amber-400 text-white dark:text-stone-950 text-sm font-medium hover:bg-stone-800 dark:hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus size={16} />
              ثبت سند حسابداری
            </button>
          )}

          {tab === 'finance-costing' && canManageBondsAndTax && !isScopeLocked && (
            <button
              type="button"
              onClick={() => setPhase3CreateSignal((s) => s + 1)}
              className="h-10 px-4 inline-flex items-center gap-2 rounded-lg bg-stone-900 dark:bg-amber-400 text-white dark:text-stone-950 text-sm font-medium hover:bg-stone-800 dark:hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus size={16} />
              ثبت هزینه / تنخواه
            </button>
          )}
        </div>
      </header>

      {/* Role Notice / Locked Scope Notice */}
      {(isScopeLocked || (!canRecordDisbursement && tab === 'finance-treasury')) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-stone-100 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-lg text-xs text-stone-700 dark:text-stone-300">
          <div className="flex items-center gap-2">
            <Lock size={15} className="text-stone-500 shrink-0" />
            {isScopeLocked ? (
              <span>این پروژه در وضعیت بایگانی یا در انتظار تایید است؛ تمامی اسناد مالی در حالت فقط‌خواندنی نمایش داده می‌شوند.</span>
            ) : (
              <span>حالت مشاهده شفاف مطالبات و پرداخت‌ها فعال است. ثبت یا حذف اسناد پرداخت صرفاً در اختیار کارفرما و مدیر سیستم می‌باشد.</span>
            )}
          </div>
          <span className="text-stone-500 font-mono tabular-nums">
            واحد پولی: {activeCurrency}
          </span>
        </div>
      )}

      {/* Primary Segmented 6-Tab Navigation */}
      <nav
        aria-label="بخش‌های امور مالی و حسابداری"
        className="flex flex-wrap items-center gap-1 p-1 bg-stone-200/70 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl w-fit max-w-full"
      >
        <button
          type="button"
          onClick={() => handleSwitchTab('finance-treasury')}
          className={`h-9 px-3.5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            tab === 'finance-treasury'
              ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-50 shadow-xs'
              : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
          }`}
        >
          <Receipt size={15} />
          خزانه‌داری و پرداخت‌ها
        </button>

        <button
          type="button"
          onClick={() => handleSwitchTab('finance-bonds')}
          className={`h-9 px-3.5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            tab === 'finance-bonds'
              ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-50 shadow-xs'
              : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
          }`}
        >
          <ShieldCheck size={15} />
          پیش‌پرداخت و ضمانت‌نامه‌ها
        </button>

        <button
          type="button"
          onClick={() => handleSwitchTab('finance-tax')}
          className={`h-9 px-3.5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            tab === 'finance-tax'
              ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-50 shadow-xs'
              : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
          }`}
        >
          <Scale size={15} />
          بیمه و مالیات
        </button>

        <button
          type="button"
          onClick={() => handleSwitchTab('finance-ledger')}
          className={`h-9 px-3.5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            tab === 'finance-ledger'
              ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-50 shadow-xs'
              : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
          }`}
        >
          <BookOpen size={15} />
          اسناد حسابداری و تراز
        </button>

        <button
          type="button"
          onClick={() => handleSwitchTab('finance-costing')}
          className={`h-9 px-3.5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            tab === 'finance-costing'
              ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-50 shadow-xs'
              : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
          }`}
        >
          <Wallet size={15} />
          بهای تمام‌شده و تنخواه
        </button>

        <button
          type="button"
          onClick={() => handleSwitchTab('finance-reports')}
          className={`h-9 px-3.5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
            tab === 'finance-reports'
              ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-50 shadow-xs'
              : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
          }`}
        >
          <TrendingUp size={15} />
          سود و زیان و نقدینگی
        </button>
      </nav>

      {/* =================================================================== */}
      {/* TAB 1: TREASURY & DISBURSEMENTS                                     */}
      {/* =================================================================== */}
      {tab === 'finance-treasury' && (
        <section className="space-y-6">
          {/* Flat 4-column KPI Strip */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-200 dark:divide-stone-800">
            <div className="p-5 space-y-1.5">
              <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                جمع مطالبات مصوب کارفرما
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-50">
                {formatMoney(treasuryKpis.totalApproved)}
                <span className="text-xs font-sans font-normal text-stone-500 mr-1.5">{activeCurrency}</span>
              </div>
              <div className="text-xs text-stone-500">
                {treasuryItems.length.toLocaleString('fa-IR')} سند مصوب در صف مالی
              </div>
            </div>

            <div className="p-5 space-y-1.5">
              <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                کل پرداخت‌شده / تسویه‌شده
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatMoney(treasuryKpis.totalPaid)}
                <span className="text-xs font-sans font-normal text-stone-500 mr-1.5">{activeCurrency}</span>
              </div>
              <div className="text-xs text-stone-500 font-mono tabular-nums">
                نرخ تسویه کل: {treasuryKpis.settledPct.toFixed(1)}٪
              </div>
            </div>

            <div className="p-5 space-y-1.5">
              <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                مانده قابل پرداخت
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {formatMoney(treasuryKpis.totalRemaining)}
                <span className="text-xs font-sans font-normal text-stone-500 mr-1.5">{activeCurrency}</span>
              </div>
              <div className="text-xs text-stone-500">
                مطالبات باز در انتظار حواله یا اخزا
              </div>
            </div>

            <div className="p-5 space-y-1.5">
              <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                اسناد معوق مشمول بخشنامه ۵۰۹۰
              </div>
              <div className={`text-xl font-bold font-mono tabular-nums ${treasuryKpis.overdueCount > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-stone-900 dark:text-stone-50'}`}>
                {formatMoney(treasuryKpis.overdueAmount)}
                <span className="text-xs font-sans font-normal text-stone-500 mr-1.5">{activeCurrency}</span>
              </div>
              <div className="text-xs text-stone-500">
                {treasuryKpis.overdueCount > 0
                  ? `${treasuryKpis.overdueCount.toLocaleString('fa-IR')} سند فراتر از مهلت ۲۰ روزه ماده ۳۷`
                  : 'بدون سند معوق خارج از مهلت قانونی'}
              </div>
            </div>
          </div>

          {/* Filter & Action Toolbar */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl">
            <div className="p-4 border-b border-stone-200 dark:border-stone-800 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {/* Document Type Segmented Filter */}
                <div className="flex items-center gap-1 p-1 bg-stone-100 dark:bg-stone-800/80 rounded-lg">
                  {(
                    [
                      ['ALL', 'همه اسناد'],
                      ['UNIT_PRICE_STATEMENT', 'فهرست‌بهایی'],
                      ['CBS_STATEMENT', 'CBS'],
                      ['ADJUSTMENT', 'تعدیل (آحاد بها / CBS)'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTreasuryTypeFilter(val)}
                      className={`h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        treasuryTypeFilter === val
                          ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Payment Status Segmented Filter */}
                <div className="flex items-center gap-1 p-1 bg-stone-100 dark:bg-stone-800/80 rounded-lg">
                  {(
                    [
                      ['ALL', 'همه وضعیت‌ها'],
                      ['OPEN', 'پرداخت‌نشده / جزئی'],
                      ['OVERDUE_5090', 'معوق ۵۰۹۰'],
                      ['PAID', 'تسویه‌شده'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTreasuryStatusFilter(val)}
                      className={`h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        treasuryStatusFilter === val
                          ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                  <input
                    type="text"
                    value={treasurySearch}
                    onChange={(e) => setTreasurySearch(e.target.value)}
                    placeholder="جستجو در شماره سند، پروژه یا حواله..."
                    className="w-full h-9 pr-9 pl-3 text-xs bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-stone-900/15"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleExportTreasuryCsv}
                  disabled={filteredTreasuryItems.length === 0}
                  className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Download size={14} />
                  خروجی اکسل
                </button>
              </div>
            </div>

            {/* Treasury Ledger Table */}
            {filteredTreasuryItems.length === 0 ? (
              <div className="py-16 px-6 text-center space-y-2">
                <Landmark size={32} className="mx-auto text-stone-300 dark:text-stone-700" />
                <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
                  سند مالی مصوب کارفرما در این فیلتر یافت نشد
                </p>
                <p className="text-xs text-stone-500 max-w-md mx-auto">
                  صورت‌وضعیت‌های فهرست‌بهایی، صورت‌وضعیت‌های CBS و اسناد تعدیل پس از تایید نهایی کارفرما به صورت خودکار وارد صف پرداخت خزانه‌داری می‌شوند.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/60 text-xs font-medium text-stone-500 dark:text-stone-400">
                      <th className="py-3 px-4 whitespace-nowrap">سند و پروژه</th>
                      <th className="py-3 px-3 whitespace-nowrap">تاریخ / دوره</th>
                      <th className="py-3 px-3 whitespace-nowrap">خالص قابل پرداخت</th>
                      <th className="py-3 px-3 whitespace-nowrap">پرداخت‌شده</th>
                      <th className="py-3 px-3 whitespace-nowrap">مانده</th>
                      <th className="py-3 px-3 whitespace-nowrap">وضعیت تسویه و ماده ۳۷</th>
                      <th className="py-3 px-4 whitespace-nowrap text-left">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80 text-sm">
                    {filteredTreasuryItems.map((item) => (
                      <tr
                        key={item.key}
                        className="hover:bg-stone-50/90 dark:hover:bg-stone-800/40 transition-colors"
                      >
                        <td className="py-3.5 px-4 max-w-[300px]">
                          <div className="font-semibold text-stone-900 dark:text-stone-100 truncate">
                            شماره {item.number} — {item.title}
                          </div>
                          <div className="text-xs text-stone-500 flex items-center gap-1.5 mt-0.5 truncate">
                            <span>{item.docLabel || DOC_KIND_LABELS[item.kind]}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{item.projectTitle}</span>
                            {item.paymentRecords.length > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {item.paymentRecords.length.toLocaleString('fa-IR')} فقره پرداخت
                                </span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <div className="font-mono tabular-nums text-xs text-stone-800 dark:text-stone-200">
                            {item.date}
                          </div>
                          <div className="text-[11px] text-stone-500 truncate max-w-[160px]">
                            {item.periodLabel}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums font-semibold text-stone-900 dark:text-stone-100">
                          {formatMoney(item.netPayable)}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatMoney(item.paidAmount)}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums font-medium text-amber-700 dark:text-amber-400">
                          {formatMoney(item.remainingPayable)}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap min-w-[180px]">
                          <div className="flex items-center justify-between gap-2 text-xs mb-1">
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                item.paymentStatus === 'PAID'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : item.isOverdue5090
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : item.paymentStatus === 'PARTIAL'
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : 'text-stone-600 dark:text-stone-400'
                              }`}
                            >
                              {item.paymentStatus === 'PAID' ? (
                                <>
                                  <CheckCircle2 size={13} />
                                  تسویه‌شده
                                </>
                              ) : item.isOverdue5090 ? (
                                <>
                                  <AlertTriangle size={13} />
                                  معوق {item.overdueDays.toLocaleString('fa-IR')} روز (۵۰۹۰)
                                </>
                              ) : item.paymentStatus === 'PARTIAL' ? (
                                <>
                                  <Clock size={13} />
                                  پرداخت جزئی
                                </>
                              ) : (
                                <>
                                  <Clock size={13} />
                                  در انتظار پرداخت
                                </>
                              )}
                            </span>
                            <span className="font-mono tabular-nums text-[11px] text-stone-500">
                              {item.paymentProgressPct.toFixed(0)}٪
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                item.paymentStatus === 'PAID'
                                  ? 'bg-emerald-600'
                                  : item.isOverdue5090
                                    ? 'bg-rose-600'
                                    : 'bg-amber-500'
                              }`}
                              style={{ width: `${item.paymentProgressPct}%` }}
                            />
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap text-left">
                          <button
                            type="button"
                            onClick={() => openDisbursementDrawer(item)}
                            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs font-medium text-stone-800 dark:text-stone-200 hover:bg-stone-900 hover:text-white dark:hover:bg-amber-400 dark:hover:text-stone-950 transition-colors whitespace-nowrap"
                          >
                            <CreditCard size={13} />
                            {canRecordDisbursement && !item.isProjectLocked ? 'ثبت / دفتر پرداخت' : 'مشاهده پرداخت‌ها'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* TAB 2: ADVANCE PAYMENT, RETENTIONS & BANK BONDS                     */}
      {/* =================================================================== */}
      {tab === 'finance-bonds' && (
        <section className="space-y-6">
          {/* Live Contractual Advance & 10% Good Performance Retention Kardex */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-stone-200 dark:divide-stone-800">
            {/* Advance Payment Recovery */}
            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  کاردکس استهلاک پیش‌پرداخت (ماده ۳۶)
                </h2>
                <span className="text-xs font-mono tabular-nums text-stone-500">
                  استهلاک: {advanceAndRetentionKardex.advanceRecoveryPct.toFixed(1)}٪
                </span>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-1">
                <div>
                  <div className="text-xs text-stone-500">سقف پیش‌پرداخت پیمان</div>
                  <div className="text-base font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
                    {formatMoney(advanceAndRetentionKardex.totalAdvanceCap)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-stone-500">استهلاک‌شده تاکنون</div>
                  <div className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {formatMoney(advanceAndRetentionKardex.totalRecoveredAdvance)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-stone-500">مانده نزد پیمانکار</div>
                  <div className="text-base font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-0.5">
                    {formatMoney(advanceAndRetentionKardex.remainingAdvance)}
                  </div>
                </div>
              </div>

              <div className="h-2 w-full bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-stone-900 dark:bg-amber-400 rounded-full"
                  style={{ width: `${advanceAndRetentionKardex.advanceRecoveryPct}%` }}
                />
              </div>
              <p className="text-xs text-stone-500">
                محاسبه‌شده به صورت خودکار از تمامی صورت‌وضعیت‌های تایید نهایی‌شده کارفرما؛ مبنای کاهش مرحله‌ای مبلغ ضمانت‌نامه پیش‌پرداخت.
              </p>
            </div>

            {/* 10% Good Performance Retention */}
            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  کاردکس سپرده حسن انجام کار (ماده ۳۵)
                </h2>
                <span className="text-xs text-stone-500">واحد: {activeCurrency}</span>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-1">
                <div>
                  <div className="text-xs text-stone-500">مجموع سپرده مکسوره</div>
                  <div className="text-base font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
                    {formatMoney(advanceAndRetentionKardex.totalHeldRetention)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-stone-500">سهم تحویل موقت (۵۰٪)</div>
                  <div className="text-base font-bold font-mono tabular-nums text-stone-800 dark:text-stone-200 mt-0.5">
                    {formatMoney(advanceAndRetentionKardex.provisionalReleaseHalf)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-stone-500">سهم تحویل قطعی (۵۰٪)</div>
                  <div className="text-base font-bold font-mono tabular-nums text-stone-800 dark:text-stone-200 mt-0.5">
                    {formatMoney(advanceAndRetentionKardex.finalReleaseHalf)}
                  </div>
                </div>
              </div>

              <p className="text-xs text-stone-500 pt-2">
                نصف اول سپرده پس از تصویب صورت‌وضعیت قطعی و صورت‌جلسه تحویل موقت و نصف دوم پس از پایان دوره تضمین و تحویل قطعی آزاد می‌شود (قابل آزادسازی در قبال ضمانت‌نامه بانکی).
              </p>
            </div>
          </div>

          {/* Bank Guarantees KPI Strip */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-200 dark:divide-stone-800">
            <div className="p-4 space-y-1">
              <div className="text-xs text-stone-500">جمع ضمانت‌نامه‌های فعال</div>
              <div className="text-lg font-bold font-mono tabular-nums text-stone-900 dark:text-stone-50">
                {formatMoney(bondKpis.activeTotalAmount)}
              </div>
              <div className="text-xs text-stone-500">{bondKpis.activeCount.toLocaleString('fa-IR')} فقره فعال / تمدیدشده</div>
            </div>
            <div className="p-4 space-y-1">
              <div className="text-xs text-stone-500">نزدیک به سررسید (تا ۳۰ روز)</div>
              <div className={`text-lg font-bold font-mono tabular-nums ${bondKpis.expiringSoonCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-stone-900 dark:text-stone-50'}`}>
                {bondKpis.expiringSoonCount.toLocaleString('fa-IR')} فقره
              </div>
              <div className="text-xs text-stone-500">نیازمند پیگیری تمدید بانکی</div>
            </div>
            <div className="p-4 space-y-1">
              <div className="text-xs text-stone-500">ضمانت‌نامه‌های منقضی‌شده</div>
              <div className={`text-lg font-bold font-mono tabular-nums ${bondKpis.expiredCount > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-stone-900 dark:text-stone-50'}`}>
                {bondKpis.expiredCount.toLocaleString('fa-IR')} فقره
              </div>
              <div className="text-xs text-stone-500">خارج از اعتبار تاریخ سررسید</div>
            </div>
            <div className="p-4 space-y-1">
              <div className="text-xs text-stone-500">جمع ضمانت‌نامه‌های آزادشده</div>
              <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatMoney(bondKpis.releasedTotalAmount)}
              </div>
              <div className="text-xs text-stone-500">ابطال و عودت به پیمانکار</div>
            </div>
          </div>

          {/* Bank Guarantees Register Table */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl">
            <div className="p-4 border-b border-stone-200 dark:border-stone-800 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-stone-100 dark:bg-stone-800/80 rounded-lg">
                  {(
                    [
                      ['ALL', 'همه انواع'],
                      ['PERFORMANCE', 'انجام تعهدات'],
                      ['ADVANCE', 'پیش‌پرداخت'],
                      ['RETENTION_RELEASE', 'آزادسازی سپرده'],
                      ['TENDER', 'شرکت در مناقصه'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setBondTypeFilter(val)}
                      className={`h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        bondTypeFilter === val
                          ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 p-1 bg-stone-100 dark:bg-stone-800/80 rounded-lg">
                  {(
                    [
                      ['ALL', 'همه وضعیت‌ها'],
                      ['OPEN', 'فعال'],
                      ['EXPIRING', 'هشدار سررسید / منقضی'],
                      ['RELEASED', 'آزادشده'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setBondStatusFilter(val)}
                      className={`h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        bondStatusFilter === val
                          ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[190px]">
                  <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                  <input
                    type="text"
                    value={bondSearch}
                    onChange={(e) => setBondSearch(e.target.value)}
                    placeholder="جستجو در شماره، بانک یا پروژه..."
                    className="w-full h-9 pr-9 pl-3 text-xs bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-stone-900/15"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleExportBondsCsv}
                  disabled={filteredBonds.length === 0}
                  className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Download size={14} />
                  خروجی اکسل
                </button>
              </div>
            </div>

            {filteredBonds.length === 0 ? (
              <div className="py-14 px-6 text-center space-y-3">
                <ShieldCheck size={32} className="mx-auto text-stone-300 dark:text-stone-700" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
                    ضمانت‌نامه بانکی در این بخش ثبت نشده است
                  </p>
                  <p className="text-xs text-stone-500">
                    ضمانت‌نامه‌های انجام تعهدات، پیش‌پرداخت و آزادسازی سپرده حسن انجام کار را برای پایش خودکار سررسید ثبت کنید.
                  </p>
                </div>
                {canManageBondsAndTax && !isScopeLocked && (
                  <button
                    type="button"
                    onClick={openCreateBondModal}
                    className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg bg-stone-900 dark:bg-amber-400 text-white dark:text-stone-950 text-xs font-medium hover:bg-stone-800 transition-colors"
                  >
                    <Plus size={14} />
                    ثبت اولین ضمانت‌نامه
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/60 text-xs font-medium text-stone-500 dark:text-stone-400">
                      <th className="py-3 px-4 whitespace-nowrap">شماره و نوع ضمانت‌نامه</th>
                      <th className="py-3 px-3 whitespace-nowrap">بانک صادرکننده</th>
                      <th className="py-3 px-3 whitespace-nowrap">مبلغ</th>
                      <th className="py-3 px-3 whitespace-nowrap">صدور / سررسید</th>
                      <th className="py-3 px-3 whitespace-nowrap">وضعیت اعتبار</th>
                      <th className="py-3 px-4 whitespace-nowrap text-left">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80 text-sm">
                    {filteredBonds.map((b) => {
                      const rowLocked =
                        isProjectLockedStatus(projectsById.get(b.projectId)) ||
                        (b.status === 'RELEASED' && !canSealOrDeleteLedger);
                      return (
                        <tr key={b.id} className="hover:bg-stone-50/90 dark:hover:bg-stone-800/40 transition-colors">
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-stone-900 dark:text-stone-100 font-mono tabular-nums">
                              {b.bondNumber}
                            </div>
                            <div className="text-xs text-stone-500 flex items-center gap-1.5 mt-0.5">
                              <span>{BOND_TYPE_LABELS[b.bondType]}</span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[200px]">{b.projectTitle}</span>
                            </div>
                          </td>
                          <td className="py-3.5 px-3">
                            <div className="text-stone-800 dark:text-stone-200">{b.issuingBank}</div>
                            {b.beneficiary && (
                              <div className="text-xs text-stone-500 truncate max-w-[180px]">
                                ذینفع: {b.beneficiary}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums font-semibold text-stone-900 dark:text-stone-100">
                            {formatMoney(b.amount)}
                            <span className="text-[11px] font-sans font-normal text-stone-500 mr-1">{b.currency}</span>
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums text-xs">
                            <div className="text-stone-500">صدور: {b.issueDate || '—'}</div>
                            <div className="text-stone-900 dark:text-stone-100 font-medium">
                              سررسید: {b.expiryDate || '—'}
                            </div>
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap text-xs">
                            {b.status === 'RELEASED' ? (
                              <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 size={13} />
                                آزادشده
                              </span>
                            ) : b.derivedExpired || b.status === 'EXPIRED' ? (
                              <span className="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-400">
                                <AlertTriangle size={13} />
                                منقضی‌شده ({Math.abs(b.daysLeft || 0).toLocaleString('fa-IR')} روز گذشته)
                              </span>
                            ) : b.isExpiringSoon ? (
                              <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
                                <Clock size={13} />
                                هشدار تمدید ({(b.daysLeft || 0).toLocaleString('fa-IR')} روز مانده)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-medium text-stone-700 dark:text-stone-300">
                                <ShieldCheck size={13} />
                                {BOND_STATUS_LABELS[b.status]}
                                {b.daysLeft !== null && (
                                  <span className="text-stone-500 font-mono tabular-nums">
                                    · {b.daysLeft.toLocaleString('fa-IR')} روز
                                  </span>
                                )}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap text-left">
                            <div className="inline-flex items-center gap-1.5">
                              {canManageBondsAndTax && !rowLocked && (
                                <button
                                  type="button"
                                  onClick={() => openEditBondModal(b)}
                                  className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg border border-stone-200 dark:border-stone-700 text-xs text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
                                >
                                  <Edit3 size={13} />
                                  ویرایش
                                </button>
                              )}
                              {canSealOrDeleteLedger && !isProjectLockedStatus(projectsById.get(b.projectId)) && (
                                confirmDeleteBondId === b.id ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteBond(b.id)}
                                      className="h-8 px-2.5 rounded-lg bg-rose-600 text-white text-xs font-medium hover:bg-rose-700"
                                    >
                                      تایید حذف
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteBondId(null)}
                                      className="h-8 px-2 rounded-lg border border-stone-200 dark:border-stone-700 text-xs"
                                    >
                                      لغو
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteBondId(b.id)}
                                    aria-label="حذف ضمانت‌نامه"
                                    className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-rose-600 hover:border-rose-200"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )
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
        </section>
      )}

      {/* =================================================================== */}
      {/* TAB 3: SSO INSURANCE (ART. 38), WITHHOLDING TAX & VAT LEDGER        */}
      {/* =================================================================== */}
      {tab === 'finance-tax' && (
        <section className="space-y-6">
          {/* 4-column Statutory Obligations KPI Strip */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-200 dark:divide-stone-800">
            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">سپرده بیمه تامین اجتماعی (ماده ۳۸)</div>
              <div className="text-lg font-bold font-mono tabular-nums text-stone-900 dark:text-stone-50">
                {formatMoney(taxKpis.withheldSso)}
              </div>
              <div className="text-xs text-stone-500 font-mono tabular-nums">
                واریزی / مفاصا: {formatMoney(taxKpis.remittedSso)}
              </div>
            </div>

            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">مالیات تکلیفی پیمانکاری</div>
              <div className="text-lg font-bold font-mono tabular-nums text-stone-900 dark:text-stone-50">
                {formatMoney(taxKpis.withheldTax)}
              </div>
              <div className="text-xs text-stone-500 font-mono tabular-nums">
                واریزی به دارایی: {formatMoney(taxKpis.remittedTax)}
              </div>
            </div>

            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">مالیات بر ارزش افزوده (VAT)</div>
              <div className="text-lg font-bold font-mono tabular-nums text-stone-900 dark:text-stone-50">
                {formatMoney(taxKpis.totalVat)}
              </div>
              <div className="text-xs text-stone-500 font-mono tabular-nums">
                تسویه‌شده در اظهارنامه: {formatMoney(taxKpis.remittedVat)}
              </div>
            </div>

            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">مانده تعهدات قانونی در انتظار تسویه</div>
              <div className={`text-lg font-bold font-mono tabular-nums ${taxKpis.remainingObligation > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                {formatMoney(taxKpis.remainingObligation)}
              </div>
              <div className="text-xs text-stone-500">
                واحد: {activeCurrency}
              </div>
            </div>
          </div>

          {/* Section A: Auto-calculated Per-Statement Statutory Deductions Breakdown */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl">
            <div className="p-4 border-b border-stone-200 dark:border-stone-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  کاردکس تفکیکی کسورات قانونی صورت‌وضعیت‌های مصوب
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  استخراج خودکار بیمه ماده ۳۸، مالیات تکلیفی و ارزش افزوده از اسنپ‌شات مالی صورت‌وضعیت‌های تایید نهایی‌شده
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-stone-500">
                {statutoryStatementRows.length.toLocaleString('fa-IR')} صورت‌وضعیت مصوب
              </span>
            </div>

            {statutoryStatementRows.length === 0 ? (
              <div className="py-10 px-6 text-center text-xs text-stone-500">
                هنوز صورت‌وضعیت مصوب کارفرما برای محاسبه کاردکس کسورات قانونی ثبت نشده است.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/60 text-xs font-medium text-stone-500 dark:text-stone-400">
                      <th className="py-3 px-4 whitespace-nowrap">صورت‌وضعیت</th>
                      <th className="py-3 px-3 whitespace-nowrap">ناخالص دوره</th>
                      <th className="py-3 px-3 whitespace-nowrap">بیمه ماده ۳۸</th>
                      <th className="py-3 px-3 whitespace-nowrap">مالیات تکلیفی</th>
                      <th className="py-3 px-3 whitespace-nowrap">ارزش افزوده</th>
                      <th className="py-3 px-3 whitespace-nowrap">وضعیت کسورات</th>
                      <th className="py-3 px-4 whitespace-nowrap text-left">ثبت سریع فیش</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80 text-xs">
                    {statutoryStatementRows.map((row) => (
                      <tr key={row.id} className="hover:bg-stone-50/90 dark:hover:bg-stone-800/40">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-stone-900 dark:text-stone-100">
                            صورت‌وضعیت شماره {row.number}
                          </div>
                          <div className="text-[11px] text-stone-500 flex items-center gap-1.5 mt-0.5">
                            <span>{row.projectTitle}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{row.date}</span>
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums text-stone-800 dark:text-stone-200">
                          {formatMoney(row.periodGross)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums font-medium text-stone-900 dark:text-stone-100">
                          {formatMoney(row.periodInsurance)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums font-medium text-stone-900 dark:text-stone-100">
                          {formatMoney(row.periodTax)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatMoney(row.periodVat)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-stone-600 dark:text-stone-400">
                          {row.applyStatutory ? 'با کسورات قانونی' : 'بدون کسورات قانونی'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-left">
                          {canManageBondsAndTax && !isProjectLockedStatus(projectsById.get(row.projectId)) && (
                            <div className="inline-flex items-center gap-1.5">
                              {row.periodInsurance > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openCreateTaxModal({
                                      projectId: row.projectId,
                                      kind: 'SSO_INSURANCE',
                                      statementId: row.id,
                                      statementNumber: row.number,
                                      periodTitle: `سپرده بیمه صورت‌وضعیت شماره ${row.number}`,
                                      amount: row.periodInsurance,
                                    })
                                  }
                                  className="h-7 px-2.5 rounded-md border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-[11px] font-medium whitespace-nowrap"
                                >
                                  فیش بیمه
                                </button>
                              )}
                              {row.periodTax > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openCreateTaxModal({
                                      projectId: row.projectId,
                                      kind: 'WITHHOLDING_TAX',
                                      statementId: row.id,
                                      statementNumber: row.number,
                                      periodTitle: `مالیات تکلیفی صورت‌وضعیت شماره ${row.number}`,
                                      amount: row.periodTax,
                                    })
                                  }
                                  className="h-7 px-2.5 rounded-md border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-[11px] font-medium whitespace-nowrap"
                                >
                                  فیش مالیات
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Section B: Remittance & Clearance Register */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl">
            <div className="p-4 border-b border-stone-200 dark:border-stone-800 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-stone-100 dark:bg-stone-800/80 rounded-lg">
                  {(
                    [
                      ['ALL', 'همه سوابق'],
                      ['SSO_INSURANCE', 'بیمه ماده ۳۸'],
                      ['WITHHOLDING_TAX', 'مالیات تکلیفی'],
                      ['VAT_RETURN', 'ارزش افزوده'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTaxKindFilter(val)}
                      className={`h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        taxKindFilter === val
                          ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 p-1 bg-stone-100 dark:bg-stone-800/80 rounded-lg">
                  {(
                    [
                      ['ALL', 'همه وضعیت‌ها'],
                      ['PENDING', 'در انتظار واریز'],
                      ['PAID', 'واریز شده'],
                      ['CLEARED', 'مفاصاحساب نهایی'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setTaxStatusFilter(val)}
                      className={`h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        taxStatusFilter === val
                          ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[190px]">
                  <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                  <input
                    type="text"
                    value={taxSearch}
                    onChange={(e) => setTaxSearch(e.target.value)}
                    placeholder="جستجو در ردیف پیمان، فیش یا دوره..."
                    className="w-full h-9 pr-9 pl-3 text-xs bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-stone-900/15"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleExportTaxCsv}
                  disabled={filteredTaxRecords.length === 0}
                  className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Download size={14} />
                  خروجی اکسل
                </button>
              </div>
            </div>

            {filteredTaxRecords.length === 0 ? (
              <div className="py-12 px-6 text-center space-y-3">
                <FileText size={30} className="mx-auto text-stone-300 dark:text-stone-700" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
                    سابقه واریز یا مفاصاحساب ثبت نشده است
                  </p>
                  <p className="text-xs text-stone-500">
                    فیش‌های واریزی به تامین اجتماعی، سازمان امور مالیاتی و نامه‌های مفاصاحساب ماده ۳۸ را در این دفتر ثبت کنید.
                  </p>
                </div>
                {canManageBondsAndTax && !isScopeLocked && (
                  <button
                    type="button"
                    onClick={() => openCreateTaxModal()}
                    className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg bg-stone-900 dark:bg-amber-400 text-white dark:text-stone-950 text-xs font-medium hover:bg-stone-800 transition-colors"
                  >
                    <Plus size={14} />
                    ثبت فیش / مفاصاحساب
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/60 text-xs font-medium text-stone-500 dark:text-stone-400">
                      <th className="py-3 px-4 whitespace-nowrap">دوره و نوع سابقه</th>
                      <th className="py-3 px-3 whitespace-nowrap">ردیف پیمان / شماره فیش</th>
                      <th className="py-3 px-3 whitespace-nowrap">مبلغ</th>
                      <th className="py-3 px-3 whitespace-nowrap">تاریخ</th>
                      <th className="py-3 px-3 whitespace-nowrap">وضعیت</th>
                      <th className="py-3 px-4 whitespace-nowrap text-left">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80 text-sm">
                    {filteredTaxRecords.map((rec) => {
                      const rowLocked =
                        isProjectLockedStatus(projectsById.get(rec.projectId)) ||
                        (rec.status === 'CLEARED' && !canSealOrDeleteLedger);
                      return (
                        <tr key={rec.id} className="hover:bg-stone-50/90 dark:hover:bg-stone-800/40">
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-stone-900 dark:text-stone-100">
                              {rec.periodTitle}
                            </div>
                            <div className="text-xs text-stone-500 flex items-center gap-1.5 mt-0.5">
                              <span>{TAX_KIND_LABELS[rec.kind]}</span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[180px]">{rec.projectTitle}</span>
                              {rec.statementNumber && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>ص.و {rec.statementNumber}</span>
                                </>
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 px-3 text-xs font-mono tabular-nums">
                            <div className="text-stone-800 dark:text-stone-200">
                              {rec.receiptNo || '—'}
                            </div>
                            {rec.workshopRowCode && (
                              <div className="text-stone-500">ردیف پیمان: {rec.workshopRowCode}</div>
                            )}
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums font-semibold text-stone-900 dark:text-stone-100">
                            {formatMoney(rec.amount)}
                            <span className="text-[11px] font-sans font-normal text-stone-500 mr-1">{rec.currency}</span>
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums text-xs text-stone-700 dark:text-stone-300">
                            {rec.paymentDate || '—'}
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap text-xs">
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                rec.status === 'CLEARED'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : rec.status === 'PAID'
                                    ? 'text-stone-800 dark:text-stone-200'
                                    : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {rec.status === 'CLEARED' ? (
                                <CheckCircle2 size={13} />
                              ) : (
                                <Clock size={13} />
                              )}
                              {TAX_STATUS_LABELS[rec.status]}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap text-left">
                            <div className="inline-flex items-center gap-1.5">
                              {canManageBondsAndTax && !rowLocked && (
                                <button
                                  type="button"
                                  onClick={() => openEditTaxModal(rec)}
                                  className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg border border-stone-200 dark:border-stone-700 text-xs text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
                                >
                                  <Edit3 size={13} />
                                  ویرایش
                                </button>
                              )}
                              {canSealOrDeleteLedger && !isProjectLockedStatus(projectsById.get(rec.projectId)) && (
                                confirmDeleteTaxId === rec.id ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteTaxRecord(rec.id)}
                                      className="h-8 px-2.5 rounded-lg bg-rose-600 text-white text-xs font-medium hover:bg-rose-700"
                                    >
                                      تایید حذف
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteTaxId(null)}
                                      className="h-8 px-2 rounded-lg border border-stone-200 dark:border-stone-700 text-xs"
                                    >
                                      لغو
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteTaxId(rec.id)}
                                    aria-label="حذف سابقه"
                                    className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-rose-600 hover:border-rose-200"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )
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
        </section>
      )}

      {/* =================================================================== */}
      {/* PHASE 3: DOUBLE-ENTRY LEDGER, JOB COSTING & P&L / CASH FLOW REPORTS */}
      {/* =================================================================== */}
      {(tab === 'finance-ledger' || tab === 'finance-costing' || tab === 'finance-reports') && (
        <FinanceAccountingPhase3
          activeTab={tab}
          projects={projects}
          selectedProjectId={selectedProjectId}
          activeCurrency={activeCurrency}
          isScopeLocked={isScopeLocked}
          statements={statements}
          cbsStatements={cbsStatements}
          adjustments={adjustments}
          taxRecords={taxRecords}
          canManageAccounting={canManageBondsAndTax}
          canPostOrDelete={canSealOrDeleteLedger}
          actorDisplayName={actorDisplayName}
          externalCreateSignal={phase3CreateSignal}
        />
      )}

      {/* =================================================================== */}
      {/* MODAL 1: DISBURSEMENT LEDGER & RECORDING                            */}
      {/* =================================================================== */}
      {selectedTreasuryItem && (
        <div
          className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setSelectedTreasuryKey(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs text-stone-500">
                  {selectedTreasuryItem.docLabel || DOC_KIND_LABELS[selectedTreasuryItem.kind]} · {selectedTreasuryItem.projectTitle}
                </div>
                <h3 className="text-base font-bold text-stone-900 dark:text-stone-100 truncate">
                  دفتر پرداخت سند شماره {selectedTreasuryItem.number}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTreasuryKey(null)}
                aria-label="بستن"
                className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X size={18} />
              </button>
            </div>

            {/* Summary Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-200 dark:divide-stone-800 border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/60">
              <div className="p-4">
                <div className="text-xs text-stone-500">خالص مصوب</div>
                <div className="text-base font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100 mt-0.5">
                  {formatMoney(selectedTreasuryItem.netPayable)} {selectedTreasuryItem.currency}
                </div>
              </div>
              <div className="p-4">
                <div className="text-xs text-stone-500">کل پرداخت‌شده</div>
                <div className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {formatMoney(selectedTreasuryItem.paidAmount)} {selectedTreasuryItem.currency}
                </div>
              </div>
              <div className="p-4">
                <div className="text-xs text-stone-500">مانده قابل پرداخت</div>
                <div className="text-base font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-0.5">
                  {formatMoney(selectedTreasuryItem.remainingPayable)} {selectedTreasuryItem.currency}
                </div>
              </div>
            </div>

            {/* Statutory Deductions Estimate Strip for Adjustments */}
            {selectedTreasuryItem.kind === 'ADJUSTMENT' && selectedTreasuryItem.netPayable > 0 && (() => {
              const est = computeAdjustmentStatutoryEstimate(
                selectedTreasuryItem.netPayable,
                projectsById.get(selectedTreasuryItem.projectId),
                {
                  chapterLines: selectedTreasuryItem.rawRecord?.financialSnapshot?.chapterLines,
                  cbsNodes,
                }
              );
              return (
                <div className="px-6 py-3.5 border-b border-stone-200 dark:border-stone-800 bg-amber-50/50 dark:bg-amber-950/20">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <span className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                      برآورد کسورات قانونی و مالیات صورت‌وضعیت تعدیل (پیش از پرداخت نقدی)
                    </span>
                    <span className="text-[11px] font-mono font-bold text-emerald-800 dark:text-emerald-300">
                      برآورد خالص نقدی: {formatMoney(est.estimatedNetCashPayable)} {selectedTreasuryItem.currency}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    <div className="bg-white/80 dark:bg-stone-900/70 rounded-lg px-2.5 py-1.5 border border-amber-200/60 dark:border-amber-800/50">
                      <div className="text-[10px] text-stone-500">سپرده حسن انجام کار ({est.goodPerformancePct}٪)</div>
                      <div className="font-mono font-bold text-stone-800 dark:text-stone-100">{formatMoney(est.goodPerformanceDeduction)}</div>
                    </div>
                    <div className="bg-white/80 dark:bg-stone-900/70 rounded-lg px-2.5 py-1.5 border border-amber-200/60 dark:border-amber-800/50">
                      <div className="text-[10px] text-stone-500">بیمه تفکیکی مؤثر ({est.insurancePct}٪)</div>
                      <div className="font-mono font-bold text-stone-800 dark:text-stone-100">{formatMoney(est.insuranceDeduction)}</div>
                    </div>
                    <div className="bg-white/80 dark:bg-stone-900/70 rounded-lg px-2.5 py-1.5 border border-amber-200/60 dark:border-amber-800/50">
                      <div className="text-[10px] text-stone-500">مالیات تکلیفی ({est.taxPct}٪)</div>
                      <div className="font-mono font-bold text-stone-800 dark:text-stone-100">{formatMoney(est.taxDeduction)}</div>
                    </div>
                    <div className="bg-white/80 dark:bg-stone-900/70 rounded-lg px-2.5 py-1.5 border border-amber-200/60 dark:border-amber-800/50">
                      <div className="text-[10px] text-stone-500">ارزش افزوده ({est.vatPct}٪)</div>
                      <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400">+{formatMoney(est.vatAmount)}</div>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="p-6 space-y-6">
              {/* Record Payment Form (Employer / System Admin only) */}
              {canRecordDisbursement && !selectedTreasuryItem.isProjectLocked && (
                <form onSubmit={handleAddDisbursement} className="space-y-4 pb-6 border-b border-stone-200 dark:border-stone-800">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                      ثبت فقره پرداخت جدید
                    </h4>
                    {selectedTreasuryItem.remainingPayable > 0 && (
                      <button
                        type="button"
                        onClick={() => setPayAmountInput(String(selectedTreasuryItem.remainingPayable))}
                        className="text-xs font-medium text-stone-600 dark:text-amber-400 hover:underline inline-flex items-center gap-1"
                      >
                        تکمیل مانده قابل پرداخت
                        <ChevronLeft size={13} />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                        مبلغ پرداخت ({selectedTreasuryItem.currency}) *
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={payAmountInput}
                        onChange={(e) => setPayAmountInput(e.target.value)}
                        placeholder="مثلاً 2500000000"
                        className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                        تاریخ پرداخت (شمسی) *
                      </label>
                      <input
                        type="text"
                        value={payDate}
                        onChange={(e) => setPayDate(e.target.value)}
                        placeholder="1404/09/15"
                        className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                        روش پرداخت *
                      </label>
                      <select
                        value={payMethod}
                        onChange={(e) => setPayMethod(e.target.value as StatementPaymentMethod)}
                        className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                      >
                        <option value="BANK_TRANSFER">حواله بانکی</option>
                        <option value="TREASURY_BILL">اسناد خزانه اسلامی (اخزا)</option>
                        <option value="CHEQUE">چک بانکی</option>
                        <option value="OFFSET">تهاتر / پایاپای</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                        شماره حواله / چک / نماد اخزا
                      </label>
                      <input
                        type="text"
                        value={payRefNo}
                        onChange={(e) => setPayRefNo(e.target.value)}
                        placeholder="شماره پیگیری سند بانکی"
                        className="w-full h-10 px-3 text-sm font-mono bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                      />
                    </div>

                    {(payMethod === 'TREASURY_BILL' || payMethod === 'CHEQUE') && (
                      <div>
                        <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                          تاریخ سررسید {payMethod === 'TREASURY_BILL' ? 'اخزا' : 'چک'}
                        </label>
                        <input
                          type="text"
                          value={payMaturityDate}
                          onChange={(e) => setPayMaturityDate(e.target.value)}
                          placeholder="1405/06/30"
                          className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                        />
                      </div>
                    )}

                    <div className={payMethod === 'TREASURY_BILL' || payMethod === 'CHEQUE' ? '' : 'sm:col-span-2'}>
                      <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                        توضیحات سند پرداخت
                      </label>
                      <input
                        type="text"
                        value={payNote}
                        onChange={(e) => setPayNote(e.target.value)}
                        placeholder="شرح مختصر واریز یا بابت"
                        className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="h-10 px-5 inline-flex items-center gap-2 rounded-lg bg-stone-900 dark:bg-amber-400 text-white dark:text-stone-950 text-sm font-medium hover:bg-stone-800 dark:hover:bg-amber-300 transition-colors"
                    >
                      <Plus size={16} />
                      ثبت در دفتر پرداخت
                    </button>
                  </div>
                </form>
              )}

              {/* Payment History */}
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  سوابق پرداخت‌های ثبت‌شده ({selectedTreasuryItem.paymentRecords.length.toLocaleString('fa-IR')})
                </h4>

                {selectedTreasuryItem.paymentRecords.length === 0 ? (
                  <p className="text-xs text-stone-500 py-6 text-center border border-dashed border-stone-200 dark:border-stone-800 rounded-xl">
                    تاکنون هیچ پرداختی برای این سند ثبت نشده است.
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-stone-200 dark:border-stone-800 rounded-xl">
                    <table className="w-full text-right border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950 text-stone-500">
                          <th className="py-2.5 px-3">تاریخ</th>
                          <th className="py-2.5 px-3">مبلغ</th>
                          <th className="py-2.5 px-3">روش و سررسید</th>
                          <th className="py-2.5 px-3">شماره سند / شرح</th>
                          {canRecordDisbursement && !selectedTreasuryItem.isProjectLocked && (
                            <th className="py-2.5 px-3 text-left">حذف</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                        {selectedTreasuryItem.paymentRecords.map((rec) => (
                          <tr key={rec.id}>
                            <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                              {rec.date || '—'}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                              {formatMoney(rec.amount)}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div>{PAYMENT_METHOD_LABELS[rec.method] || rec.method}</div>
                              {rec.maturityDate && (
                                <div className="text-[11px] text-stone-500 font-mono tabular-nums">
                                  سررسید: {rec.maturityDate}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-mono text-stone-800 dark:text-stone-200">
                                {rec.referenceNo || '—'}
                              </div>
                              {rec.note && <div className="text-stone-500">{rec.note}</div>}
                              {rec.recordedBy && (
                                <div className="text-[11px] text-stone-400 mt-0.5">
                                  ثبت توسط: {rec.recordedBy}
                                </div>
                              )}
                            </td>
                            {canRecordDisbursement && !selectedTreasuryItem.isProjectLocked && (
                              <td className="py-2.5 px-3 text-left whitespace-nowrap">
                                {confirmDeletePayId === rec.id ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteDisbursement(rec.id)}
                                      className="h-7 px-2 rounded bg-rose-600 text-white text-[11px]"
                                    >
                                      حذف
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeletePayId(null)}
                                      className="h-7 px-2 rounded border border-stone-200 dark:border-stone-700 text-[11px]"
                                    >
                                      لغو
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeletePayId(rec.id)}
                                    aria-label="حذف ردیف پرداخت"
                                    className="h-7 w-7 inline-flex items-center justify-center rounded border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-rose-600"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 2: CREATE / EDIT BANK GUARANTEE (BOND)                        */}
      {/* =================================================================== */}
      {isBondModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setIsBondModalOpen(false)}
        >
          <div
            className="w-full max-w-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
                {editingBondId ? 'ویرایش ضمانت‌نامه بانکی' : 'ثبت ضمانت‌نامه بانکی جدید'}
              </h3>
              <button
                type="button"
                onClick={() => setIsBondModalOpen(false)}
                aria-label="بستن"
                className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveBond} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    پروژه *
                  </label>
                  <select
                    value={bondForm.projectId}
                    onChange={(e) => setBondForm((f) => ({ ...f, projectId: e.target.value }))}
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  >
                    {projects
                      .filter((p) => !isProjectLockedStatus(p))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    نوع ضمانت‌نامه *
                  </label>
                  <select
                    value={bondForm.bondType}
                    onChange={(e) =>
                      setBondForm((f) => ({ ...f, bondType: e.target.value as FinanceBondType }))
                    }
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  >
                    <option value="PERFORMANCE">انجام تعهدات (ماده ۳۴)</option>
                    <option value="ADVANCE">پیش‌پرداخت (ماده ۳۶)</option>
                    <option value="RETENTION_RELEASE">آزادسازی حسن انجام کار (ماده ۳۵)</option>
                    <option value="TENDER">شرکت در مناقصه</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    شماره ضمانت‌نامه *
                  </label>
                  <input
                    type="text"
                    value={bondForm.bondNumber}
                    onChange={(e) => setBondForm((f) => ({ ...f, bondNumber: e.target.value }))}
                    placeholder="شماره سپام / ضمانت‌نامه"
                    className="w-full h-10 px-3 text-sm font-mono bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    بانک و شعبه صادرکننده *
                  </label>
                  <input
                    type="text"
                    value={bondForm.issuingBank}
                    onChange={(e) => setBondForm((f) => ({ ...f, issuingBank: e.target.value }))}
                    placeholder="مثلاً بانک ملت - شعبه مرکزی"
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    مبلغ ضمانت‌نامه ({activeCurrency}) *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={bondForm.amount}
                    onChange={(e) => setBondForm((f) => ({ ...f, amount: e.target.value }))}
                    placeholder="مثلاً 5000000000"
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    تاریخ صدور (شمسی) *
                  </label>
                  <input
                    type="text"
                    value={bondForm.issueDate}
                    onChange={(e) => setBondForm((f) => ({ ...f, issueDate: e.target.value }))}
                    placeholder="1404/01/15"
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    تاریخ سررسید (شمسی) *
                  </label>
                  <input
                    type="text"
                    value={bondForm.expiryDate}
                    onChange={(e) => setBondForm((f) => ({ ...f, expiryDate: e.target.value }))}
                    placeholder="1405/06/31"
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    وضعیت ضمانت‌نامه
                  </label>
                  <select
                    value={bondForm.status}
                    onChange={(e) =>
                      setBondForm((f) => ({ ...f, status: e.target.value as FinanceBondStatus }))
                    }
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  >
                    <option value="ACTIVE">فعال</option>
                    <option value="EXTENDED">تمدیدشده</option>
                    {canSealOrDeleteLedger && <option value="RELEASED">آزادشده (تایید کارفرما)</option>}
                    <option value="EXPIRED">منقضی‌شده</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    ذینفع (کارفرما)
                  </label>
                  <input
                    type="text"
                    value={bondForm.beneficiary}
                    onChange={(e) => setBondForm((f) => ({ ...f, beneficiary: e.target.value }))}
                    placeholder="نام سازمان کارفرما"
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    توضیحات / سابقه تمدید
                  </label>
                  <textarea
                    rows={2}
                    value={bondForm.note}
                    onChange={(e) => setBondForm((f) => ({ ...f, note: e.target.value }))}
                    placeholder="شماره نامه تمدید یا جزئیات تقلیل مبلغ پیش‌پرداخت"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-200 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setIsBondModalOpen(false)}
                  className="h-10 px-4 rounded-lg border border-stone-200 dark:border-stone-700 text-sm text-stone-700 dark:text-stone-300"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="h-10 px-5 rounded-lg bg-stone-900 dark:bg-amber-400 text-white dark:text-stone-950 text-sm font-medium hover:bg-stone-800 dark:hover:bg-amber-300"
                >
                  {editingBondId ? 'ذخیره تغییرات' : 'ثبت ضمانت‌نامه'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 3: CREATE / EDIT SSO / TAX / VAT CLEARANCE RECORD             */}
      {/* =================================================================== */}
      {isTaxModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setIsTaxModalOpen(false)}
        >
          <div
            className="w-full max-w-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
                {editingTaxId ? 'ویرایش سابقه بیمه / مالیات' : 'ثبت فیش واریزی یا مفاصاحساب'}
              </h3>
              <button
                type="button"
                onClick={() => setIsTaxModalOpen(false)}
                aria-label="بستن"
                className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveTaxRecord} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    پروژه *
                  </label>
                  <select
                    value={taxForm.projectId}
                    onChange={(e) => setTaxForm((f) => ({ ...f, projectId: e.target.value }))}
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  >
                    {projects
                      .filter((p) => !isProjectLockedStatus(p))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    نوع تعهد قانونی *
                  </label>
                  <select
                    value={taxForm.kind}
                    onChange={(e) =>
                      setTaxForm((f) => ({ ...f, kind: e.target.value as FinanceTaxRecordKind }))
                    }
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  >
                    <option value="SSO_INSURANCE">بیمه تامین اجتماعی (ماده ۳۸)</option>
                    <option value="WITHHOLDING_TAX">مالیات تکلیفی پیمانکاری</option>
                    <option value="VAT_RETURN">مالیات بر ارزش افزوده (VAT)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    وضعیت سابقه
                  </label>
                  <select
                    value={taxForm.status}
                    onChange={(e) =>
                      setTaxForm((f) => ({ ...f, status: e.target.value as FinanceTaxRecordStatus }))
                    }
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  >
                    <option value="PENDING">در انتظار واریز</option>
                    <option value="PAID">واریز شده</option>
                    {canSealOrDeleteLedger && <option value="CLEARED">مفاصاحساب نهایی (تایید کارفرما)</option>}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    عنوان دوره / شرح *
                  </label>
                  <input
                    type="text"
                    value={taxForm.periodTitle}
                    onChange={(e) => setTaxForm((f) => ({ ...f, periodTitle: e.target.value }))}
                    placeholder="مثلاً سپرده بیمه صورت‌وضعیت شماره ۴ / اظهارنامه فصل پاییز"
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    مبلغ ({activeCurrency}) *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={taxForm.amount}
                    onChange={(e) => setTaxForm((f) => ({ ...f, amount: e.target.value }))}
                    placeholder="مبلغ فیش یا مفاصا"
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    تاریخ واریز / صدور (شمسی) *
                  </label>
                  <input
                    type="text"
                    value={taxForm.paymentDate}
                    onChange={(e) => setTaxForm((f) => ({ ...f, paymentDate: e.target.value }))}
                    placeholder="1404/09/20"
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    شماره فیش / نامه مفاصاحساب
                  </label>
                  <input
                    type="text"
                    value={taxForm.receiptNo}
                    onChange={(e) => setTaxForm((f) => ({ ...f, receiptNo: e.target.value }))}
                    placeholder="شماره شناسه پرداخت یا مفاصا"
                    className="w-full h-10 px-3 text-sm font-mono bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    کد کارگاه / ردیف پیمان
                  </label>
                  <input
                    type="text"
                    value={taxForm.workshopRowCode}
                    onChange={(e) => setTaxForm((f) => ({ ...f, workshopRowCode: e.target.value }))}
                    placeholder="ویژه تامین اجتماعی ماده ۳۸"
                    className="w-full h-10 px-3 text-sm font-mono bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    توضیحات
                  </label>
                  <textarea
                    rows={2}
                    value={taxForm.note}
                    onChange={(e) => setTaxForm((f) => ({ ...f, note: e.target.value }))}
                    placeholder="شرح شعبه تامین اجتماعی، حوزه مالیاتی یا شماره صورت‌وضعیت مرتبط"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-200 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setIsTaxModalOpen(false)}
                  className="h-10 px-4 rounded-lg border border-stone-200 dark:border-stone-700 text-sm text-stone-700 dark:text-stone-300"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="h-10 px-5 rounded-lg bg-stone-900 dark:bg-amber-400 text-white dark:text-stone-950 text-sm font-medium hover:bg-stone-800 dark:hover:bg-amber-300"
                >
                  {editingTaxId ? 'ذخیره تغییرات' : 'ثبت سابقه'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
