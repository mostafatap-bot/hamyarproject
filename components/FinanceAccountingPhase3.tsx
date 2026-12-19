import React, { useEffect, useMemo, useState } from 'react';
import { toJalaali } from 'jalaali-js';
import {
  BookOpen,
  Wallet,
  TrendingUp,
  Plus,
  Search,
  Download,
  Trash2,
  Edit3,
  X,
  CheckCircle2,
  Clock,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  ArrowDownLeft,
  ArrowUpRight,
  Lock,
} from 'lucide-react';
import {
  AdjustmentRecord,
  DailyReport,
  FinanceExpenseCategory,
  FinanceExpensePaymentSource,
  FinanceExpenseRecord,
  FinanceExpenseStatus,
  FinanceJournalEntry,
  FinanceJournalLine,
  FinanceJournalStatus,
  FinanceTaxClearanceRecord,
  Project,
  Statement,
} from '../types';
import { SystemAdminService } from '../services/systemAdminService';
import { DatabaseBackupService } from '../services/databaseBackupService';
import { isStatementEmployerApproved } from '../services/financialCalculationEngine';
import {
  ACCOUNT_CATEGORY_LABELS,
  ACCOUNTS_BY_CODE,
  CONTRACTING_CHART_OF_ACCOUNTS,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_PAYMENT_SOURCE_LABELS,
  buildDisbursementJournal,
  buildExpenseJournal,
  buildStatementApprovalJournal,
  computeProjectFinancialReports,
  computeTrialBalance,
  extractDailyReportDirectCosts,
  generateNextVoucherNumber,
} from '../services/contractingAccountingService';
import { appToast } from './ui';

export const JOURNALS_STORAGE_KEY = 'hamyar_finance_journals';
export const EXPENSES_STORAGE_KEY = 'hamyar_finance_expenses';

interface FinanceAccountingPhase3Props {
  activeTab: 'finance-ledger' | 'finance-costing' | 'finance-reports';
  projects: Project[];
  selectedProjectId: string;
  activeCurrency: string;
  isScopeLocked: boolean;
  statements: Statement[];
  cbsStatements: any[];
  adjustments: AdjustmentRecord[];
  taxRecords: FinanceTaxClearanceRecord[];
  canManageAccounting: boolean;
  canPostOrDelete: boolean;
  actorDisplayName: string;
  externalCreateSignal?: number;
}

const EXPENSE_STATUS_LABELS: Record<FinanceExpenseStatus, string> = {
  DRAFT: 'پیش‌نویس',
  APPROVED: 'تاییدشده',
  PAID: 'پرداخت‌شده',
};

const JOURNAL_SOURCE_LABELS: Record<string, string> = {
  MANUAL: 'سند دستی',
  STATEMENT_APPROVAL: 'صورت‌وضعیت مصوب',
  DISBURSEMENT: 'پرداخت خزانه‌داری',
  EXPENSE: 'هزینه کارگاهی',
  TAX_REMITTANCE: 'بیمه / مالیات',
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

const formatMoney = (amount: number): string => {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return safe.toLocaleString('fa-IR');
};

const formatSignedMoney = (amount: number): string => {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  if (safe < 0) return `(${Math.abs(safe).toLocaleString('fa-IR')})`;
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

const readArray = <T,>(key: string): T[] => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const persistArray = (key: string, value: any[]) => {
  localStorage.setItem(key, JSON.stringify(value));
  try {
    window.dispatchEvent(new Event('finance-records-updated'));
    window.dispatchEvent(new Event('hamyar_request_immediate_sync'));
  } catch {}
  void DatabaseBackupService.flushPendingSync([key]).catch(() => {});
};

const isProjectLocked = (p?: Project | null): boolean => {
  if (!p) return false;
  return (
    p.status === 'ARCHIVED' ||
    p.approvalStatus === 'PENDING_APPROVAL' ||
    p.approvalStatus === 'REJECTED'
  );
};

interface EditableLineDraft {
  id: string;
  accountCode: string;
  description: string;
  costCenter: string;
  debit: string;
  credit: string;
}

export default function FinanceAccountingPhase3({
  activeTab,
  projects,
  selectedProjectId,
  activeCurrency,
  isScopeLocked,
  statements,
  cbsStatements,
  adjustments,
  taxRecords,
  canManageAccounting,
  canPostOrDelete,
  actorDisplayName,
  externalCreateSignal,
}: FinanceAccountingPhase3Props) {
  const [journals, setJournals] = useState<FinanceJournalEntry[]>([]);
  const [expenses, setExpenses] = useState<FinanceExpenseRecord[]>([]);
  const [dailyReports, setDailyReports] = useState<DailyReport[]>([]);

  // Tab 4 (Ledger) local state
  const [ledgerView, setLedgerView] = useState<'VOUCHERS' | 'TRIAL_BALANCE' | 'COA'>('VOUCHERS');
  const [journalStatusFilter, setJournalStatusFilter] = useState<'ALL' | FinanceJournalStatus>('ALL');
  const [journalSearch, setJournalSearch] = useState('');
  const [trialPostedOnly, setTrialPostedOnly] = useState(false);
  const [expandedVoucherId, setExpandedVoucherId] = useState<string | null>(null);
  const [confirmDeleteJournalId, setConfirmDeleteJournalId] = useState<string | null>(null);

  // Manual Journal Modal
  const [isJournalModalOpen, setIsJournalModalOpen] = useState(false);
  const [editingJournalId, setEditingJournalId] = useState<string | null>(null);
  const [journalForm, setJournalForm] = useState<{
    projectId: string;
    voucherNumber: string;
    date: string;
    description: string;
    status: FinanceJournalStatus;
    lines: EditableLineDraft[];
  }>({
    projectId: '',
    voucherNumber: '',
    date: getTodayShamsi(),
    description: '',
    status: 'DRAFT',
    lines: [],
  });

  // Tab 5 (Costing) local state
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<'ALL' | FinanceExpenseCategory>('ALL');
  const [expenseSourceFilter, setExpenseSourceFilter] = useState<'ALL' | FinanceExpensePaymentSource>('ALL');
  const [expenseSearch, setExpenseSearch] = useState('');
  const [confirmDeleteExpenseId, setConfirmDeleteExpenseId] = useState<string | null>(null);

  // Expense Modal
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [expenseForm, setExpenseForm] = useState<{
    projectId: string;
    expenseDate: string;
    category: FinanceExpenseCategory;
    title: string;
    vendorName: string;
    invoiceNo: string;
    costCenter: string;
    paymentSource: FinanceExpensePaymentSource;
    amount: string;
    status: FinanceExpenseStatus;
    note: string;
  }>({
    projectId: '',
    expenseDate: getTodayShamsi(),
    category: 'MATERIALS',
    title: '',
    vendorName: '',
    invoiceNo: '',
    costCenter: '',
    paymentSource: 'PETTY_CASH',
    amount: '',
    status: 'DRAFT',
    note: '',
  });

  const loadLocal = () => {
    setJournals(readArray<FinanceJournalEntry>(JOURNALS_STORAGE_KEY));
    setExpenses(readArray<FinanceExpenseRecord>(EXPENSES_STORAGE_KEY));
    setDailyReports(readArray<DailyReport>('hamyar_daily_reports'));
  };

  useEffect(() => {
    loadLocal();
    const evs = ['finance-records-updated', 'daily-reports-updated', 'storage'];
    evs.forEach((ev) => window.addEventListener(ev, loadLocal));
    return () => evs.forEach((ev) => window.removeEventListener(ev, loadLocal));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsJournalModalOpen(false);
        setIsExpenseModalOpen(false);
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

  const scopedProjects = useMemo(() => {
    if (selectedProjectId === 'ALL') return projects;
    const match = projectsById.get(selectedProjectId);
    return match ? [match] : [];
  }, [projects, projectsById, selectedProjectId]);

  const scopedProjectIds = useMemo(
    () => new Set(scopedProjects.map((p) => p.id)),
    [scopedProjects]
  );

  // Trigger create modal from parent header button
  useEffect(() => {
    if (!externalCreateSignal) return;
    if (activeTab === 'finance-ledger') {
      openCreateJournalModal();
    } else if (activeTab === 'finance-costing') {
      openCreateExpenseModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalCreateSignal]);

  // =========================================================================
  // TAB 4: DOUBLE-ENTRY JOURNAL & TRIAL BALANCE
  // =========================================================================
  const scopedJournals = useMemo(() => {
    return journals
      .filter((j) => scopedProjectIds.has(j.projectId))
      .map((j) => ({
        ...j,
        projectTitle: projectsById.get(j.projectId)?.title || 'پروژه',
        currency: projectsById.get(j.projectId)?.currency || 'ریال',
      }))
      .sort((a, b) => String(b.voucherNumber || '').localeCompare(String(a.voucherNumber || '')));
  }, [journals, scopedProjectIds, projectsById]);

  const filteredJournals = useMemo(() => {
    const q = normalizeDigits(journalSearch).trim().toLowerCase();
    return scopedJournals.filter((j) => {
      if (journalStatusFilter !== 'ALL' && j.status !== journalStatusFilter) return false;
      if (!q) return true;
      const hay = normalizeDigits(
        `${j.voucherNumber} ${j.description} ${j.projectTitle} ${j.date} ${(j.lines || [])
          .map((l) => `${l.accountCode} ${l.accountName} ${l.description || ''}`)
          .join(' ')}`
      ).toLowerCase();
      return hay.includes(q);
    });
  }, [scopedJournals, journalStatusFilter, journalSearch]);

  const trialBalance = useMemo(
    () => computeTrialBalance(scopedJournals, trialPostedOnly),
    [scopedJournals, trialPostedOnly]
  );

  const journalKpis = useMemo(() => {
    let totalTurnover = 0;
    let postedCount = 0;
    let draftCount = 0;
    for (const j of scopedJournals) {
      totalTurnover += Math.max(0, Number(j.totalDebit || 0));
      if (j.status === 'POSTED') postedCount += 1;
      else draftCount += 1;
    }
    return {
      totalCount: scopedJournals.length,
      postedCount,
      draftCount,
      totalTurnover,
    };
  }, [scopedJournals]);

  const openCreateJournalModal = () => {
    const defaultPid =
      selectedProjectId !== 'ALL'
        ? selectedProjectId
        : projects.find((p) => !isProjectLocked(p))?.id || projects[0]?.id || '';
    const today = getTodayShamsi();
    setEditingJournalId(null);
    setJournalForm({
      projectId: defaultPid,
      voucherNumber: generateNextVoucherNumber(journals, today),
      date: today,
      description: '',
      status: 'DRAFT',
      lines: [
        { id: `l1_${Date.now()}`, accountCode: '1101', description: '', costCenter: '', debit: '', credit: '' },
        { id: `l2_${Date.now()}`, accountCode: '1201', description: '', costCenter: '', debit: '', credit: '' },
      ],
    });
    setIsJournalModalOpen(true);
  };

  const openEditJournalModal = (j: FinanceJournalEntry) => {
    setEditingJournalId(j.id);
    setJournalForm({
      projectId: j.projectId,
      voucherNumber: j.voucherNumber,
      date: j.date,
      description: j.description,
      status: j.status,
      lines: (j.lines || []).map((ln) => ({
        id: ln.id,
        accountCode: ln.accountCode,
        description: ln.description || '',
        costCenter: ln.costCenter || '',
        debit: ln.debit > 0 ? String(ln.debit) : '',
        credit: ln.credit > 0 ? String(ln.credit) : '',
      })),
    });
    setIsJournalModalOpen(true);
  };

  const draftTotals = useMemo(() => {
    let debit = 0;
    let credit = 0;
    for (const ln of journalForm.lines) {
      debit += parseMoneyInput(ln.debit);
      credit += parseMoneyInput(ln.credit);
    }
    return { debit, credit, diff: debit - credit, isBalanced: debit > 0 && debit === credit };
  }, [journalForm.lines]);

  const handleSaveJournal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAccounting) {
      appToast.error('شما مجوز ثبت یا ویرایش سند حسابداری را ندارید.');
      return;
    }
    const targetProj = projectsById.get(journalForm.projectId);
    if (!targetProj || isProjectLocked(targetProj)) {
      appToast.error('پروژه انتخاب‌شده معتبر نیست یا در وضعیت قفل قرار دارد.');
      return;
    }
    const cleanLines: FinanceJournalLine[] = journalForm.lines
      .map((ln, idx) => {
        const debit = parseMoneyInput(ln.debit);
        const credit = parseMoneyInput(ln.credit);
        const acc = ACCOUNTS_BY_CODE.get(ln.accountCode);
        return {
          id: ln.id || `ln_${Date.now()}_${idx}`,
          accountCode: ln.accountCode,
          accountName: acc?.name || ln.accountCode,
          description: ln.description.trim().slice(0, 400) || undefined,
          debit,
          credit,
          costCenter: ln.costCenter.trim().slice(0, 80) || undefined,
        };
      })
      .filter((l) => l.accountCode && (l.debit > 0 || l.credit > 0));

    if (cleanLines.length < 2) {
      appToast.error('سند حسابداری دوبل باید حداقل دو ردیف فعال (بدهکار و بستانکار) داشته باشد.');
      return;
    }
    const totalDebit = cleanLines.reduce((s, l) => s + l.debit, 0);
    const totalCredit = cleanLines.reduce((s, l) => s + l.credit, 0);
    if (totalDebit <= 0 || totalDebit !== totalCredit) {
      appToast.error('سند حسابداری تراز نیست؛ جمع بدهکار باید دقیقاً برابر جمع بستانکار باشد.');
      return;
    }

    const safeStatus: FinanceJournalStatus =
      !canPostOrDelete && journalForm.status === 'POSTED' ? 'DRAFT' : journalForm.status;
    const nowIso = new Date().toISOString();
    const allExisting = readArray<FinanceJournalEntry>(JOURNALS_STORAGE_KEY);
    let nextAll: FinanceJournalEntry[];

    if (editingJournalId) {
      nextAll = allExisting.map((j) =>
        j.id === editingJournalId
          ? {
              ...j,
              projectId: journalForm.projectId,
              voucherNumber: journalForm.voucherNumber.trim().slice(0, 64),
              date: normalizeDigits(journalForm.date).trim().slice(0, 32),
              description: journalForm.description.trim().slice(0, 600),
              status: safeStatus,
              lines: cleanLines,
              totalDebit,
              totalCredit,
              postedBy: safeStatus === 'POSTED' ? j.postedBy || actorDisplayName : undefined,
              postedAt: safeStatus === 'POSTED' ? j.postedAt || nowIso : undefined,
              updatedAt: nowIso,
            }
          : j
      );
    } else {
      const created: FinanceJournalEntry = {
        id: `jrn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        projectId: journalForm.projectId,
        voucherNumber:
          journalForm.voucherNumber.trim().slice(0, 64) ||
          generateNextVoucherNumber(allExisting, journalForm.date),
        date: normalizeDigits(journalForm.date).trim().slice(0, 32) || getTodayShamsi(),
        description: journalForm.description.trim().slice(0, 600),
        status: safeStatus,
        sourceType: 'MANUAL',
        lines: cleanLines,
        totalDebit,
        totalCredit,
        createdBy: actorDisplayName,
        createdAt: nowIso,
        postedBy: safeStatus === 'POSTED' ? actorDisplayName : undefined,
        postedAt: safeStatus === 'POSTED' ? nowIso : undefined,
        updatedAt: nowIso,
      };
      nextAll = [created, ...allExisting];
    }

    persistArray(JOURNALS_STORAGE_KEY, nextAll);
    SystemAdminService.addAuditLog({
      action: editingJournalId ? 'UPDATE_FINANCE_JOURNAL' : 'CREATE_FINANCE_JOURNAL',
      details: `${editingJournalId ? 'ویرایش' : 'ثبت'} سند حسابداری شماره ${journalForm.voucherNumber} به مبلغ ${formatMoney(totalDebit)} ${targetProj.currency || 'ریال'}`,
      source: 'امور مالی و حسابداری',
      sourceType: 'FINANCE',
    });

    setIsJournalModalOpen(false);
    loadLocal();
    appToast.success(editingJournalId ? 'سند حسابداری بروزرسانی شد.' : 'سند حسابداری با موفقیت ثبت شد.');
  };

  const handlePostJournal = (journalId: string) => {
    if (!canPostOrDelete) {
      appToast.error('قطعی‌سازی سند حسابداری تنها برای کارفرما یا مدیر سیستم مجاز است.');
      return;
    }
    const allExisting = readArray<FinanceJournalEntry>(JOURNALS_STORAGE_KEY);
    const target = allExisting.find((j) => j.id === journalId);
    if (!target || isProjectLocked(projectsById.get(target.projectId))) return;
    if (target.totalDebit <= 0 || target.totalDebit !== target.totalCredit) {
      appToast.error('امکان قطعی‌سازی سند نامتوازن وجود ندارد.');
      return;
    }
    const nowIso = new Date().toISOString();
    const nextAll = allExisting.map((j) =>
      j.id === journalId
        ? { ...j, status: 'POSTED' as FinanceJournalStatus, postedBy: actorDisplayName, postedAt: nowIso, updatedAt: nowIso }
        : j
    );
    persistArray(JOURNALS_STORAGE_KEY, nextAll);
    SystemAdminService.addAuditLog({
      action: 'POST_FINANCE_JOURNAL',
      details: `قطعی‌سازی سند حسابداری شماره ${target.voucherNumber} (${formatMoney(target.totalDebit)} ریال)`,
      source: 'امور مالی و حسابداری',
      sourceType: 'FINANCE',
    });
    loadLocal();
    appToast.success(`سند شماره ${target.voucherNumber} قطعی و قفل شد.`);
  };

  const handleDeleteJournal = (journalId: string) => {
    if (!canPostOrDelete) return;
    const allExisting = readArray<FinanceJournalEntry>(JOURNALS_STORAGE_KEY);
    const target = allExisting.find((j) => j.id === journalId);
    const nextAll = allExisting.filter((j) => j.id !== journalId);
    persistArray(JOURNALS_STORAGE_KEY, nextAll);
    if (target) {
      SystemAdminService.addAuditLog({
        action: 'DELETE_FINANCE_JOURNAL',
        details: `حذف سند حسابداری شماره ${target.voucherNumber}`,
        source: 'امور مالی و حسابداری',
        sourceType: 'FINANCE',
      });
    }
    setConfirmDeleteJournalId(null);
    loadLocal();
    appToast.success('سند حسابداری حذف شد.');
  };

  const handleAutoGenerateJournals = () => {
    if (!canManageAccounting || isScopeLocked) {
      appToast.error('شما مجوز صدور خودکار اسناد حسابداری در این پروژه را ندارید.');
      return;
    }
    const allExisting = readArray<FinanceJournalEntry>(JOURNALS_STORAGE_KEY);
    const existingRefs = new Set(
      allExisting.map((j) => j.sourceRefKey).filter(Boolean) as string[]
    );
    const normalizeStmtNumKey = (num: unknown): string => {
      const s = String(num ?? '')
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[^\d]/g, '');
      return s ? String(parseInt(s, 10)) : String(num ?? '').trim();
    };
    const processedProjStmtNumKeys = new Set<string>();
    const workingList = [...allExisting];
    const generated: FinanceJournalEntry[] = [];
    const today = getTodayShamsi();

    // Seed already-journaled (projectId, normalizedStatementNumber) pairs so mirrored Unit-Price / CBS copies never double-post
    const allKnownStmts = [...statements, ...cbsStatements];
    for (const s of allKnownStmts) {
      if (!s || !s.id || !existingRefs.has(`STMT:${s.id}`)) continue;
      const nKey = normalizeStmtNumKey(s.number);
      if (s.projectId && nKey) {
        processedProjStmtNumKeys.add(`${String(s.projectId).trim()}::${nKey}`);
      }
    }

    // 1. Approved Unit-Price Statements
    for (const stmt of statements) {
      if (!scopedProjectIds.has(stmt.projectId)) continue;
      if (!isStatementEmployerApproved(stmt)) continue;
      const proj = projectsById.get(stmt.projectId);
      if (isProjectLocked(proj)) continue;

      const stmtRef = `STMT:${stmt.id}`;
      const stmtNumKey = normalizeStmtNumKey(stmt.number);
      const projNumKey = stmtNumKey ? `${String(stmt.projectId).trim()}::${stmtNumKey}` : '';
      if (!existingRefs.has(stmtRef) && (!projNumKey || !processedProjStmtNumKeys.has(projNumKey))) {
        const vNo = generateNextVoucherNumber(workingList, stmt.date || today);
        const entry = buildStatementApprovalJournal({
          statement: stmt,
          project: proj,
          voucherNumber: vNo,
          dateShamsi: today,
          actorName: actorDisplayName,
        });
        if (entry) {
          existingRefs.add(stmtRef);
          if (projNumKey) processedProjStmtNumKeys.add(projNumKey);
          workingList.unshift(entry);
          generated.push(entry);
        }
      } else if (projNumKey) {
        processedProjStmtNumKeys.add(projNumKey);
      }

      // 2. Recorded Disbursements on this Statement
      for (const pay of stmt.paymentRecords || []) {
        const payRef = `PAY:${stmt.id}:${pay.id}`;
        if (existingRefs.has(payRef)) continue;
        const vNo = generateNextVoucherNumber(workingList, pay.date || today);
        const entry = buildDisbursementJournal({
          projectId: stmt.projectId,
          projectTitle: proj?.title || 'پروژه',
          docNumber: stmt.number,
          docId: stmt.id,
          payment: pay,
          voucherNumber: vNo,
          actorName: actorDisplayName,
        });
        if (entry) {
          existingRefs.add(payRef);
          workingList.unshift(entry);
          generated.push(entry);
        }
      }
    }

    // 3. Approved CBS / Lump-Sum / Cost-Plus Statements & Recorded Disbursements
    for (const cbs of cbsStatements) {
      if (!scopedProjectIds.has(cbs.projectId) || !isStatementEmployerApproved(cbs)) continue;
      const proj = projectsById.get(cbs.projectId);
      if (isProjectLocked(proj)) continue;

      const cbsRef = `STMT:${cbs.id}`;
      const cbsNumKey = normalizeStmtNumKey(cbs.number);
      const projNumKey = cbsNumKey ? `${String(cbs.projectId).trim()}::${cbsNumKey}` : '';
      if (!existingRefs.has(cbsRef) && (!projNumKey || !processedProjStmtNumKeys.has(projNumKey))) {
        const vNo = generateNextVoucherNumber(workingList, cbs.date || today);
        const entry = buildStatementApprovalJournal({
          statement: cbs as unknown as Statement,
          project: proj,
          voucherNumber: vNo,
          dateShamsi: today,
          actorName: actorDisplayName,
        });
        if (entry) {
          existingRefs.add(cbsRef);
          if (projNumKey) processedProjStmtNumKeys.add(projNumKey);
          workingList.unshift(entry);
          generated.push(entry);
        }
      }

      for (const pay of cbs.paymentRecords || []) {
        const payRef = `PAY:${cbs.id}:${pay.id}`;
        if (existingRefs.has(payRef)) continue;
        const vNo = generateNextVoucherNumber(workingList, pay.date || today);
        const entry = buildDisbursementJournal({
          projectId: cbs.projectId,
          projectTitle: proj?.title || 'پروژه',
          docNumber: cbs.number || 'CBS',
          docId: cbs.id,
          payment: pay,
          voucherNumber: vNo,
          actorName: actorDisplayName,
        });
        if (entry) {
          existingRefs.add(payRef);
          workingList.unshift(entry);
          generated.push(entry);
        }
      }
    }

    for (const adj of adjustments) {
      if (!scopedProjectIds.has(adj.projectId) || !isStatementEmployerApproved(adj)) continue;
      const proj = projectsById.get(adj.projectId);
      if (isProjectLocked(proj)) continue;
      for (const pay of adj.paymentRecords || []) {
        const payRef = `PAY:${adj.id}:${pay.id}`;
        if (existingRefs.has(payRef)) continue;
        const vNo = generateNextVoucherNumber(workingList, pay.date || today);
        const entry = buildDisbursementJournal({
          projectId: adj.projectId,
          projectTitle: proj?.title || 'پروژه',
          docNumber: `تعدیل ${adj.number}`,
          docId: adj.id,
          payment: pay,
          voucherNumber: vNo,
          actorName: actorDisplayName,
        });
        if (entry) {
          existingRefs.add(payRef);
          workingList.unshift(entry);
          generated.push(entry);
        }
      }
    }

    if (generated.length === 0) {
      appToast.info('تمام صورت‌وضعیت‌های مصوب و پرداخت‌های ثبت‌شده دارای سند حسابداری هستند.');
      return;
    }

    persistArray(JOURNALS_STORAGE_KEY, workingList);
    SystemAdminService.addAuditLog({
      action: 'AUTO_GENERATE_JOURNALS',
      details: `صدور خودکار ${generated.length} سند حسابداری دوبل از صورت‌وضعیت‌ها و پرداخت‌های خزانه‌داری`,
      source: 'امور مالی و حسابداری',
      sourceType: 'FINANCE',
    });
    loadLocal();
    appToast.success(`${generated.length.toLocaleString('fa-IR')} سند حسابداری جدید به صورت خودکار و متوازن صادر شد.`);
  };

  const handleExportLedgerCsv = () => {
    if (ledgerView === 'TRIAL_BALANCE') {
      const headers = [
        'کد حساب',
        'نام حساب',
        'گروه حساب',
        `گردش بدهکار (${activeCurrency})`,
        `گردش بستانکار (${activeCurrency})`,
        `مانده بدهکار (${activeCurrency})`,
        `مانده بستانکار (${activeCurrency})`,
      ];
      const rows = trialBalance.rows.map((r) => [
        r.accountCode,
        r.accountName,
        ACCOUNT_CATEGORY_LABELS[r.category],
        r.totalDebit,
        r.totalCredit,
        r.balanceDebit,
        r.balanceCredit,
      ]);
      downloadCsvFile(`trial_balance_${getTodayShamsi().replace(/\//g, '-')}.csv`, headers, rows);
      appToast.success('فایل اکسل تراز آزمایشی دانلود شد.');
      return;
    }

    const headers = [
      'شماره سند',
      'تاریخ',
      'پروژه',
      'وضعیت',
      'منشا سند',
      'کد حساب',
      'نام حساب',
      'شرح ردیف',
      'مرکز هزینه',
      `بدهکار (${activeCurrency})`,
      `بستانکار (${activeCurrency})`,
    ];
    const rows: unknown[][] = [];
    for (const j of filteredJournals) {
      for (const ln of j.lines || []) {
        rows.push([
          j.voucherNumber,
          j.date,
          j.projectTitle,
          j.status === 'POSTED' ? 'قطعی‌شده' : 'پیش‌نویس',
          JOURNAL_SOURCE_LABELS[j.sourceType] || j.sourceType,
          ln.accountCode,
          ln.accountName,
          ln.description || j.description,
          ln.costCenter || '—',
          ln.debit,
          ln.credit,
        ]);
      }
    }
    downloadCsvFile(`accounting_journals_${getTodayShamsi().replace(/\//g, '-')}.csv`, headers, rows);
    appToast.success('فایل اکسل اسناد حسابداری دانلود شد.');
  };

  // =========================================================================
  // TAB 5: JOB COSTING, PETTY CASH & SITE EXPENSES
  // =========================================================================
  const scopedExpenses = useMemo(() => {
    return expenses
      .filter((e) => scopedProjectIds.has(e.projectId))
      .map((e) => ({
        ...e,
        projectTitle: projectsById.get(e.projectId)?.title || 'پروژه',
        currency: projectsById.get(e.projectId)?.currency || 'ریال',
      }))
      .sort((a, b) => String(b.expenseDate || '').localeCompare(String(a.expenseDate || '')));
  }, [expenses, scopedProjectIds, projectsById]);

  const filteredExpenses = useMemo(() => {
    const q = normalizeDigits(expenseSearch).trim().toLowerCase();
    return scopedExpenses.filter((e) => {
      if (expenseCategoryFilter !== 'ALL' && e.category !== expenseCategoryFilter) return false;
      if (expenseSourceFilter !== 'ALL' && e.paymentSource !== expenseSourceFilter) return false;
      if (!q) return true;
      return normalizeDigits(
        `${e.title} ${e.vendorName || ''} ${e.invoiceNo || ''} ${e.costCenter || ''} ${e.projectTitle}`
      )
        .toLowerCase()
        .includes(q);
    });
  }, [scopedExpenses, expenseCategoryFilter, expenseSourceFilter, expenseSearch]);

  const dailyCostCrossRef = useMemo(
    () => extractDailyReportDirectCosts(dailyReports, scopedProjectIds),
    [dailyReports, scopedProjectIds]
  );

  const expenseKpis = useMemo(() => {
    let totalExpenses = 0;
    let pettyCashTotal = 0;
    let openCreditPayables = 0;
    const byCategory: Record<FinanceExpenseCategory, number> = {
      LABOR: 0,
      MATERIALS: 0,
      MACHINERY: 0,
      SUBCONTRACTOR: 0,
      SITE_OVERHEAD: 0,
      BOND_BANK_FEE: 0,
    };

    for (const e of scopedExpenses) {
      totalExpenses += e.amount;
      byCategory[e.category] = (byCategory[e.category] || 0) + e.amount;
      if (e.paymentSource === 'PETTY_CASH') pettyCashTotal += e.amount;
      if (e.paymentSource === 'CREDIT_PAYABLE' && e.status !== 'PAID') {
        openCreditPayables += e.amount;
      }
    }
    return { totalExpenses, pettyCashTotal, openCreditPayables, byCategory };
  }, [scopedExpenses]);

  const openCreateExpenseModal = () => {
    const defaultPid =
      selectedProjectId !== 'ALL'
        ? selectedProjectId
        : projects.find((p) => !isProjectLocked(p))?.id || projects[0]?.id || '';
    setEditingExpenseId(null);
    setExpenseForm({
      projectId: defaultPid,
      expenseDate: getTodayShamsi(),
      category: 'MATERIALS',
      title: '',
      vendorName: '',
      invoiceNo: '',
      costCenter: '',
      paymentSource: 'PETTY_CASH',
      amount: '',
      status: canPostOrDelete ? 'APPROVED' : 'DRAFT',
      note: '',
    });
    setIsExpenseModalOpen(true);
  };

  const openEditExpenseModal = (exp: FinanceExpenseRecord) => {
    setEditingExpenseId(exp.id);
    setExpenseForm({
      projectId: exp.projectId,
      expenseDate: exp.expenseDate,
      category: exp.category,
      title: exp.title,
      vendorName: exp.vendorName || '',
      invoiceNo: exp.invoiceNo || '',
      costCenter: exp.costCenter || '',
      paymentSource: exp.paymentSource,
      amount: String(exp.amount),
      status: exp.status,
      note: exp.note || '',
    });
    setIsExpenseModalOpen(true);
  };

  const handleSaveExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAccounting) {
      appToast.error('شما مجوز ثبت یا ویرایش هزینه‌های کارگاهی را ندارید.');
      return;
    }
    const targetProj = projectsById.get(expenseForm.projectId);
    if (!targetProj || isProjectLocked(targetProj)) {
      appToast.error('پروژه انتخاب‌شده معتبر نیست یا در وضعیت قفل است.');
      return;
    }
    const amount = parseMoneyInput(expenseForm.amount);
    if (!expenseForm.title.trim() || amount <= 0) {
      appToast.error('شرح هزینه و مبلغ معتبر الزامی هستند.');
      return;
    }

    const safeStatus: FinanceExpenseStatus =
      !canPostOrDelete && (expenseForm.status === 'APPROVED' || expenseForm.status === 'PAID')
        ? 'DRAFT'
        : expenseForm.status;

    const nowIso = new Date().toISOString();
    const allExisting = readArray<FinanceExpenseRecord>(EXPENSES_STORAGE_KEY);
    let nextAll: FinanceExpenseRecord[];

    if (editingExpenseId) {
      nextAll = allExisting.map((item) =>
        item.id === editingExpenseId
          ? {
              ...item,
              projectId: expenseForm.projectId,
              expenseDate: normalizeDigits(expenseForm.expenseDate).trim().slice(0, 32),
              category: expenseForm.category,
              title: expenseForm.title.trim().slice(0, 240),
              vendorName: expenseForm.vendorName.trim().slice(0, 180) || undefined,
              invoiceNo: expenseForm.invoiceNo.trim().slice(0, 120) || undefined,
              costCenter: expenseForm.costCenter.trim().slice(0, 80) || undefined,
              paymentSource: expenseForm.paymentSource,
              amount,
              status: safeStatus,
              note: expenseForm.note.trim().slice(0, 800) || undefined,
              updatedAt: nowIso,
            }
          : item
      );
    } else {
      const created: FinanceExpenseRecord = {
        id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        projectId: expenseForm.projectId,
        expenseDate: normalizeDigits(expenseForm.expenseDate).trim().slice(0, 32) || getTodayShamsi(),
        category: expenseForm.category,
        title: expenseForm.title.trim().slice(0, 240),
        vendorName: expenseForm.vendorName.trim().slice(0, 180) || undefined,
        invoiceNo: expenseForm.invoiceNo.trim().slice(0, 120) || undefined,
        costCenter: expenseForm.costCenter.trim().slice(0, 80) || undefined,
        paymentSource: expenseForm.paymentSource,
        amount,
        status: safeStatus,
        note: expenseForm.note.trim().slice(0, 800) || undefined,
        createdBy: actorDisplayName,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextAll = [created, ...allExisting];
    }

    persistArray(EXPENSES_STORAGE_KEY, nextAll);
    SystemAdminService.addAuditLog({
      action: editingExpenseId ? 'UPDATE_FINANCE_EXPENSE' : 'CREATE_FINANCE_EXPENSE',
      details: `${editingExpenseId ? 'ویرایش' : 'ثبت'} هزینه ${EXPENSE_CATEGORY_LABELS[expenseForm.category]}: ${expenseForm.title.trim()} (${formatMoney(amount)} ${targetProj.currency || 'ریال'})`,
      source: 'امور مالی و حسابداری',
      sourceType: 'FINANCE',
    });

    setIsExpenseModalOpen(false);
    loadLocal();
    appToast.success(editingExpenseId ? 'هزینه کارگاهی بروزرسانی شد.' : 'هزینه کارگاهی با موفقیت ثبت شد.');
  };

  const handleGenerateExpenseVoucher = (exp: FinanceExpenseRecord) => {
    if (!canManageAccounting || isProjectLocked(projectsById.get(exp.projectId))) return;
    const allJournals = readArray<FinanceJournalEntry>(JOURNALS_STORAGE_KEY);
    const refKey = `EXP:${exp.id}`;
    if (allJournals.some((j) => j.sourceRefKey === refKey)) {
      appToast.info('سند حسابداری این هزینه قبلاً صادر شده است.');
      return;
    }
    const vNo = generateNextVoucherNumber(allJournals, exp.expenseDate || getTodayShamsi());
    const entry = buildExpenseJournal({
      expense: exp,
      projectTitle: projectsById.get(exp.projectId)?.title || 'پروژه',
      voucherNumber: vNo,
      actorName: actorDisplayName,
    });
    if (!entry) return;

    persistArray(JOURNALS_STORAGE_KEY, [entry, ...allJournals]);
    const allExp = readArray<FinanceExpenseRecord>(EXPENSES_STORAGE_KEY).map((item) =>
      item.id === exp.id ? { ...item, linkedJournalId: entry.id } : item
    );
    persistArray(EXPENSES_STORAGE_KEY, allExp);
    loadLocal();
    appToast.success(`سند حسابداری شماره ${entry.voucherNumber} بابت این هزینه صادر شد.`);
  };

  const handleDeleteExpense = (id: string) => {
    if (!canPostOrDelete) return;
    const allExisting = readArray<FinanceExpenseRecord>(EXPENSES_STORAGE_KEY);
    const target = allExisting.find((item) => item.id === id);
    persistArray(
      EXPENSES_STORAGE_KEY,
      allExisting.filter((item) => item.id !== id)
    );
    if (target) {
      SystemAdminService.addAuditLog({
        action: 'DELETE_FINANCE_EXPENSE',
        details: `حذف هزینه کارگاهی: ${target.title}`,
        source: 'امور مالی و حسابداری',
        sourceType: 'FINANCE',
      });
    }
    setConfirmDeleteExpenseId(null);
    loadLocal();
    appToast.success('ردیف هزینه حذف شد.');
  };

  const handleExportExpensesCsv = () => {
    const headers = [
      'تاریخ',
      'پروژه',
      'سرفصل بهای تمام‌شده',
      'شرح هزینه',
      'طرف حساب / فروشنده',
      'شماره فاکتور',
      'مرکز هزینه / WBS',
      'محل پرداخت',
      `مبلغ (${activeCurrency})`,
      'وضعیت',
    ];
    const rows = filteredExpenses.map((e) => [
      e.expenseDate,
      e.projectTitle,
      EXPENSE_CATEGORY_LABELS[e.category],
      e.title,
      e.vendorName || '—',
      e.invoiceNo || '—',
      e.costCenter || '—',
      EXPENSE_PAYMENT_SOURCE_LABELS[e.paymentSource],
      e.amount,
      EXPENSE_STATUS_LABELS[e.status],
    ]);
    downloadCsvFile(`job_costing_expenses_${getTodayShamsi().replace(/\//g, '-')}.csv`, headers, rows);
    appToast.success('فایل اکسل بهای تمام‌شده و هزینه‌ها دانلود شد.');
  };

  // =========================================================================
  // TAB 6: CONTRACTING P&L & CASH FLOW STATEMENT
  // =========================================================================
  const financialReports = useMemo(
    () =>
      computeProjectFinancialReports({
        projects: scopedProjects,
        statements,
        cbsStatements,
        adjustments,
        expenses,
        taxRecords,
      }),
    [scopedProjects, statements, cbsStatements, adjustments, expenses, taxRecords]
  );

  const handleExportReportsCsv = () => {
    const headers = [
      'پروژه',
      `درآمد صورت‌وضعیت‌ها (${activeCurrency})`,
      `درآمد تعدیل‌ها (${activeCurrency})`,
      `جمع درآمد پیمان (${activeCurrency})`,
      `بهای تمام‌شده مستقیم (${activeCurrency})`,
      `سود/زیان ناخالص (${activeCurrency})`,
      'حاشیه ناخالص (٪)',
      `هزینه‌های مالی و ضمانت‌نامه (${activeCurrency})`,
      `سود/زیان خالص عملیاتی (${activeCurrency})`,
      'حاشیه خالص (٪)',
      `ورودی نقدینگی از کارفرما (${activeCurrency})`,
      `خروجی نقدینگی (${activeCurrency})`,
      `خالص جریان نقدینگی (${activeCurrency})`,
      `مطالبات باز از کارفرما (${activeCurrency})`,
      `بدهی پرداختنی باز (${activeCurrency})`,
    ];
    const rows = financialReports.perProject.map((r) => [
      r.projectTitle,
      r.statementRevenue,
      r.adjustmentRevenue,
      r.totalRevenue,
      r.totalDirectCost,
      r.grossProfit,
      r.grossMarginPct.toFixed(1),
      r.financialFees,
      r.netOperatingProfit,
      r.netMarginPct.toFixed(1),
      r.totalCashInflow,
      r.totalCashOutflow,
      r.netCashFlow,
      r.openReceivablesFromEmployer,
      r.openPayablesCredit,
    ]);
    downloadCsvFile(`contracting_pnl_cashflow_${getTodayShamsi().replace(/\//g, '-')}.csv`, headers, rows);
    appToast.success('گزارش سود و زیان و جریان نقدینگی پیمان دانلود شد.');
  };

  const t = financialReports.totals;

  return (
    <>
      {/* ================================================================= */}
      {/* TAB 4: DOUBLE-ENTRY JOURNAL, TRIAL BALANCE & CHART OF ACCOUNTS    */}
      {/* ================================================================= */}
      {activeTab === 'finance-ledger' && (
        <section className="space-y-6">
          {/* KPI Strip */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-200 dark:divide-stone-800">
            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">تعداد کل اسناد حسابداری</div>
              <div className="text-xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-50">
                {journalKpis.totalCount.toLocaleString('fa-IR')} سند
              </div>
              <div className="text-xs text-stone-500 font-mono tabular-nums">
                {journalKpis.postedCount.toLocaleString('fa-IR')} قطعی · {journalKpis.draftCount.toLocaleString('fa-IR')} پیش‌نویس
              </div>
            </div>

            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">جمع گردش بدهکار / بستانکار</div>
              <div className="text-xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-50">
                {formatMoney(journalKpis.totalTurnover)}
                <span className="text-xs font-sans font-normal text-stone-500 mr-1.5">{activeCurrency}</span>
              </div>
              <div className="text-xs text-emerald-700 dark:text-emerald-400">
                تراز دوبل ۱۰۰٪ منطبق (اختلاف صفر)
              </div>
            </div>

            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">حساب‌های فعال در تراز</div>
              <div className="text-xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-50">
                {trialBalance.rows.length.toLocaleString('fa-IR')} سرفصل
              </div>
              <div className="text-xs text-stone-500">
                از {CONTRACTING_CHART_OF_ACCOUNTS.length.toLocaleString('fa-IR')} کد حسابداری پیمانکاری
              </div>
            </div>

            <div className="p-5 flex flex-col justify-between gap-2">
              <div className="text-xs text-stone-500">صدور خودکار از خزانه‌داری و دفتر فنی</div>
              <button
                type="button"
                onClick={handleAutoGenerateJournals}
                disabled={!canManageAccounting || isScopeLocked}
                className="h-9 px-3.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-stone-900 dark:bg-amber-400 text-white dark:text-stone-950 text-xs font-medium hover:bg-stone-800 dark:hover:bg-amber-300 disabled:opacity-40 whitespace-nowrap"
              >
                <RefreshCw size={14} />
                صدور خودکار اسناد جدید
              </button>
            </div>
          </div>

          {/* Sub-view Switcher & Toolbar */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl">
            <div className="p-4 border-b border-stone-200 dark:border-stone-800 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-stone-100 dark:bg-stone-800/80 rounded-lg">
                  {(
                    [
                      ['VOUCHERS', 'دفتر اسناد حسابداری'],
                      ['TRIAL_BALANCE', 'تراز آزمایشی (۴ ستونی)'],
                      ['COA', 'کدینگ حسابداری پیمانکاری'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setLedgerView(val)}
                      className={`h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        ledgerView === val
                          ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                          : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {ledgerView === 'VOUCHERS' && (
                  <div className="flex items-center gap-1 p-1 bg-stone-100 dark:bg-stone-800/80 rounded-lg">
                    {(
                      [
                        ['ALL', 'همه اسناد'],
                        ['DRAFT', 'پیش‌نویس'],
                        ['POSTED', 'قطعی‌شده'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setJournalStatusFilter(val)}
                        className={`h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          journalStatusFilter === val
                            ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                            : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                {ledgerView === 'TRIAL_BALANCE' && (
                  <label className="inline-flex items-center gap-2 text-xs text-stone-600 dark:text-stone-300 px-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={trialPostedOnly}
                      onChange={(e) => setTrialPostedOnly(e.target.checked)}
                      className="rounded border-stone-300"
                    />
                    فقط اسناد قطعی‌شده
                  </label>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {ledgerView === 'VOUCHERS' && (
                  <div className="relative flex-1 min-w-[190px]">
                    <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none" />
                    <input
                      type="text"
                      value={journalSearch}
                      onChange={(e) => setJournalSearch(e.target.value)}
                      placeholder="جستجو در شماره سند، شرح یا کد حساب..."
                      className="w-full h-9 pr-9 pl-3 text-xs bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    />
                  </div>
                )}
                {ledgerView !== 'COA' && (
                  <button
                    type="button"
                    onClick={handleExportLedgerCsv}
                    disabled={ledgerView === 'VOUCHERS' ? filteredJournals.length === 0 : trialBalance.rows.length === 0}
                    className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <Download size={14} />
                    خروجی اکسل
                  </button>
                )}
              </div>
            </div>

            {/* SUB-VIEW 1: VOUCHERS */}
            {ledgerView === 'VOUCHERS' && (
              filteredJournals.length === 0 ? (
                <div className="py-16 px-6 text-center space-y-3">
                  <BookOpen size={32} className="mx-auto text-stone-300 dark:text-stone-700" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
                      هنوز سند حسابداری در این پروژه ثبت نشده است
                    </p>
                    <p className="text-xs text-stone-500 max-w-md mx-auto">
                      می‌توانید با دکمه «صدور خودکار اسناد جدید» از روی صورت‌وضعیت‌های مصوب و پرداخت‌ها سند دوبل بسازید یا سند دستی ثبت کنید.
                    </p>
                  </div>
                  {canManageAccounting && !isScopeLocked && (
                    <div className="flex items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleAutoGenerateJournals}
                        className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg bg-stone-900 dark:bg-amber-400 text-white dark:text-stone-950 text-xs font-medium"
                      >
                        <RefreshCw size={14} />
                        صدور خودکار از اسناد مصوب
                      </button>
                      <button
                        type="button"
                        onClick={openCreateJournalModal}
                        className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-medium"
                      >
                        <Plus size={14} />
                        ثبت سند دستی
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-stone-200 dark:divide-stone-800">
                  {filteredJournals.map((j) => {
                    const isExpanded = expandedVoucherId === j.id;
                    const rowLocked =
                      isProjectLocked(projectsById.get(j.projectId)) ||
                      (j.status === 'POSTED' && !canPostOrDelete);
                    return (
                      <div key={j.id} className="transition-colors">
                        <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-stone-50/80 dark:hover:bg-stone-800/40">
                          <button
                            type="button"
                            onClick={() => setExpandedVoucherId(isExpanded ? null : j.id)}
                            className="flex items-start gap-3 text-right min-w-0 flex-1"
                          >
                            <span className="mt-0.5 text-stone-400 shrink-0">
                              {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                            </span>
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono tabular-nums text-sm font-bold text-stone-900 dark:text-stone-100">
                                  {j.voucherNumber}
                                </span>
                                <span className="text-sm font-medium text-stone-800 dark:text-stone-200 truncate">
                                  {j.description}
                                </span>
                              </div>
                              <div className="text-xs text-stone-500 flex flex-wrap items-center gap-1.5">
                                <span className="font-mono tabular-nums">{j.date}</span>
                                <span aria-hidden="true">·</span>
                                <span>{j.projectTitle}</span>
                                <span aria-hidden="true">·</span>
                                <span>{JOURNAL_SOURCE_LABELS[j.sourceType] || j.sourceType}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {(j.lines || []).length.toLocaleString('fa-IR')} ردیف
                                </span>
                              </div>
                            </div>
                          </button>

                          <div className="flex flex-wrap items-center gap-4 shrink-0">
                            <div className="text-left">
                              <div className="text-sm font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
                                {formatMoney(j.totalDebit)}{' '}
                                <span className="text-[11px] font-sans font-normal text-stone-500">
                                  {j.currency}
                                </span>
                              </div>
                              <div className="text-xs flex items-center justify-end gap-1 mt-0.5">
                                {j.status === 'POSTED' ? (
                                  <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                                    <CheckCircle2 size={12} />
                                    قطعی‌شده
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
                                    <Clock size={12} />
                                    پیش‌نویس
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5">
                              {j.status === 'DRAFT' && canPostOrDelete && !isProjectLocked(projectsById.get(j.projectId)) && (
                                <button
                                  type="button"
                                  onClick={() => handlePostJournal(j.id)}
                                  className="h-8 px-3 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 whitespace-nowrap"
                                >
                                  قطعی‌سازی
                                </button>
                              )}
                              {canManageAccounting && !rowLocked && (
                                <button
                                  type="button"
                                  onClick={() => openEditJournalModal(j)}
                                  className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg border border-stone-200 dark:border-stone-700 text-xs text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800"
                                >
                                  <Edit3 size={13} />
                                  ویرایش
                                </button>
                              )}
                              {canPostOrDelete && !isProjectLocked(projectsById.get(j.projectId)) && (
                                confirmDeleteJournalId === j.id ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteJournal(j.id)}
                                      className="h-8 px-2.5 rounded-lg bg-rose-600 text-white text-xs font-medium"
                                    >
                                      حذف
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteJournalId(null)}
                                      className="h-8 px-2 rounded-lg border border-stone-200 dark:border-stone-700 text-xs"
                                    >
                                      لغو
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteJournalId(j.id)}
                                    aria-label="حذف سند"
                                    className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-rose-600"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="px-4 pb-4 pt-1 bg-stone-50/70 dark:bg-stone-950/60 border-t border-stone-100 dark:border-stone-800">
                            <div className="overflow-x-auto">
                              <table className="w-full text-right border-collapse text-xs">
                                <thead>
                                  <tr className="border-b border-stone-200 dark:border-stone-800 text-stone-500">
                                    <th className="py-2 px-3">کد حساب</th>
                                    <th className="py-2 px-3">سرفصل حساب</th>
                                    <th className="py-2 px-3">شرح ردیف</th>
                                    <th className="py-2 px-3">مرکز هزینه</th>
                                    <th className="py-2 px-3">بدهکار</th>
                                    <th className="py-2 px-3">بستانکار</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-stone-200/60 dark:divide-stone-800/60">
                                  {(j.lines || []).map((ln) => (
                                    <tr key={ln.id}>
                                      <td className="py-2 px-3 font-mono tabular-nums font-semibold text-stone-700 dark:text-stone-300">
                                        {ln.accountCode}
                                      </td>
                                      <td className="py-2 px-3 font-medium text-stone-900 dark:text-stone-100">
                                        {ln.accountName}
                                      </td>
                                      <td className="py-2 px-3 text-stone-600 dark:text-stone-400">
                                        {ln.description || '—'}
                                      </td>
                                      <td className="py-2 px-3 font-mono text-stone-500">
                                        {ln.costCenter || '—'}
                                      </td>
                                      <td className="py-2 px-3 font-mono tabular-nums text-stone-900 dark:text-stone-100">
                                        {ln.debit > 0 ? formatMoney(ln.debit) : '—'}
                                      </td>
                                      <td className="py-2 px-3 font-mono tabular-nums text-stone-900 dark:text-stone-100">
                                        {ln.credit > 0 ? formatMoney(ln.credit) : '—'}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                                <tfoot>
                                  <tr className="border-t border-stone-300 dark:border-stone-700 font-bold text-stone-900 dark:text-stone-100">
                                    <td colSpan={4} className="py-2 px-3">
                                      جمع تراز سند
                                    </td>
                                    <td className="py-2 px-3 font-mono tabular-nums">
                                      {formatMoney(j.totalDebit)}
                                    </td>
                                    <td className="py-2 px-3 font-mono tabular-nums">
                                      {formatMoney(j.totalCredit)}
                                    </td>
                                  </tr>
                                </tfoot>
                              </table>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )
            )}

            {/* SUB-VIEW 2: TRIAL BALANCE */}
            {ledgerView === 'TRIAL_BALANCE' && (
              trialBalance.rows.length === 0 ? (
                <div className="py-14 px-6 text-center text-xs text-stone-500">
                  داده‌ای برای نمایش تراز آزمایشی در این فیلتر وجود ندارد.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/60 text-stone-500">
                        <th className="py-3 px-4">کد حساب</th>
                        <th className="py-3 px-3">نام حساب</th>
                        <th className="py-3 px-3">گروه</th>
                        <th className="py-3 px-3">گردش بدهکار</th>
                        <th className="py-3 px-3">گردش بستانکار</th>
                        <th className="py-3 px-3">مانده بدهکار</th>
                        <th className="py-3 px-4">مانده بستانکار</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                      {trialBalance.rows.map((r) => (
                        <tr key={r.accountCode} className="hover:bg-stone-50/80 dark:hover:bg-stone-800/40">
                          <td className="py-3 px-4 font-mono tabular-nums font-semibold">
                            {r.accountCode}
                          </td>
                          <td className="py-3 px-3 font-medium text-stone-900 dark:text-stone-100">
                            {r.accountName}
                          </td>
                          <td className="py-3 px-3 text-stone-500">
                            {ACCOUNT_CATEGORY_LABELS[r.category]}
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums">
                            {formatMoney(r.totalDebit)}
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums">
                            {formatMoney(r.totalCredit)}
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums font-semibold text-stone-900 dark:text-stone-100">
                            {r.balanceDebit > 0 ? formatMoney(r.balanceDebit) : '—'}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums font-semibold text-stone-900 dark:text-stone-100">
                            {r.balanceCredit > 0 ? formatMoney(r.balanceCredit) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-950 font-bold text-stone-900 dark:text-stone-100">
                        <td colSpan={3} className="py-3 px-4">
                          جمع کل تراز آزمایشی ({activeCurrency})
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums">
                          {formatMoney(trialBalance.sumDebit)}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums">
                          {formatMoney(trialBalance.sumCredit)}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums">
                          {formatMoney(trialBalance.sumBalDebit)}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums">
                          {formatMoney(trialBalance.sumBalCredit)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )
            )}

            {/* SUB-VIEW 3: CHART OF ACCOUNTS */}
            {ledgerView === 'COA' && (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/60 text-stone-500">
                      <th className="py-3 px-4">کد معین</th>
                      <th className="py-3 px-3">عنوان حساب</th>
                      <th className="py-3 px-3">طبقه‌بندی</th>
                      <th className="py-3 px-3">ماهیت حساب</th>
                      <th className="py-3 px-4">شرح کاربرد در پیمانکاری</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                    {CONTRACTING_CHART_OF_ACCOUNTS.map((acc) => (
                      <tr key={acc.code} className="hover:bg-stone-50/80 dark:hover:bg-stone-800/40">
                        <td className="py-3 px-4 font-mono tabular-nums font-bold text-stone-900 dark:text-stone-100">
                          {acc.code}
                        </td>
                        <td className="py-3 px-3 font-semibold text-stone-900 dark:text-stone-100">
                          {acc.name}
                        </td>
                        <td className="py-3 px-3 text-stone-600 dark:text-stone-400">
                          {ACCOUNT_CATEGORY_LABELS[acc.category]}
                        </td>
                        <td className="py-3 px-3 text-stone-600 dark:text-stone-400">
                          {acc.normalSide === 'DEBIT' ? 'بدهکار' : 'بستانکار'}
                        </td>
                        <td className="py-3 px-4 text-stone-500">{acc.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 5: JOB COSTING, PETTY CASH & SITE EXPENSES                    */}
      {/* ================================================================= */}
      {activeTab === 'finance-costing' && (
        <section className="space-y-6">
          {/* 4-column KPI Strip */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-200 dark:divide-stone-800">
            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">جمع هزینه‌ها و بهای تمام‌شده ثبت‌شده</div>
              <div className="text-xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-50">
                {formatMoney(expenseKpis.totalExpenses)}
                <span className="text-xs font-sans font-normal text-stone-500 mr-1.5">{activeCurrency}</span>
              </div>
              <div className="text-xs text-stone-500">
                {scopedExpenses.length.toLocaleString('fa-IR')} سند هزینه کارگاهی
              </div>
            </div>

            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">هزینه‌های تنخواه کارگاه</div>
              <div className="text-xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-50">
                {formatMoney(expenseKpis.pettyCashTotal)}
                <span className="text-xs font-sans font-normal text-stone-500 mr-1.5">{activeCurrency}</span>
              </div>
              <div className="text-xs text-stone-500">پرداختی از محل تنخواه‌گردان</div>
            </div>

            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">بدهی پرداختنی باز (نسیه)</div>
              <div className={`text-xl font-bold font-mono tabular-nums ${expenseKpis.openCreditPayables > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-stone-900 dark:text-stone-50'}`}>
                {formatMoney(expenseKpis.openCreditPayables)}
                <span className="text-xs font-sans font-normal text-stone-500 mr-1.5">{activeCurrency}</span>
              </div>
              <div className="text-xs text-stone-500">طلب فروشندگان و پیمانکاران جزء</div>
            </div>

            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">هزینه مستقیم گزارش‌های روزانه اجرا</div>
              <div className="text-xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-50">
                {formatMoney(dailyCostCrossRef.totalDailyDirectCost)}
                <span className="text-xs font-sans font-normal text-stone-500 mr-1.5">{activeCurrency}</span>
              </div>
              <div className="text-xs text-stone-500">
                استخراج‌شده از {dailyCostCrossRef.reportCountWithCosts.toLocaleString('fa-IR')} گزارش روزانه کارگاه
              </div>
            </div>
          </div>

          {/* Cost Breakdown by Category Bar */}
          {expenseKpis.totalExpenses > 0 && (
            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  ساختار بهای تمام‌شده به تفکیک سرفصل هزینه
                </h2>
                <span className="text-xs text-stone-500">واحد: {activeCurrency}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                {(Object.keys(EXPENSE_CATEGORY_LABELS) as FinanceExpenseCategory[]).map((cat) => {
                  const val = expenseKpis.byCategory[cat] || 0;
                  const pct =
                    expenseKpis.totalExpenses > 0 ? (val / expenseKpis.totalExpenses) * 100 : 0;
                  return (
                    <div key={cat} className="space-y-1.5">
                      <div className="text-xs text-stone-500 truncate">
                        {EXPENSE_CATEGORY_LABELS[cat]}
                      </div>
                      <div className="text-sm font-bold font-mono tabular-nums text-stone-900 dark:text-stone-100">
                        {formatMoney(val)}
                      </div>
                      <div className="h-1.5 w-full bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-stone-900 dark:bg-amber-400 rounded-full"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-stone-500">
                        {pct.toFixed(1)}٪
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Expenses Table */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl">
            <div className="p-4 border-b border-stone-200 dark:border-stone-800 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={expenseCategoryFilter}
                  onChange={(e) => setExpenseCategoryFilter(e.target.value as any)}
                  className="h-9 px-3 text-xs bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                >
                  <option value="ALL">همه سرفصل‌های هزینه</option>
                  {(Object.keys(EXPENSE_CATEGORY_LABELS) as FinanceExpenseCategory[]).map((k) => (
                    <option key={k} value={k}>
                      {EXPENSE_CATEGORY_LABELS[k]}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-1 p-1 bg-stone-100 dark:bg-stone-800/80 rounded-lg">
                  {(
                    [
                      ['ALL', 'همه منابع'],
                      ['PETTY_CASH', 'تنخواه کارگاه'],
                      ['COMPANY_BANK', 'حساب شرکت'],
                      ['CREDIT_PAYABLE', 'نسیه / پرداختنی'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setExpenseSourceFilter(val)}
                      className={`h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        expenseSourceFilter === val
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
                    value={expenseSearch}
                    onChange={(e) => setExpenseSearch(e.target.value)}
                    placeholder="جستجو در شرح، فروشنده یا شماره فاکتور..."
                    className="w-full h-9 pr-9 pl-3 text-xs bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleExportExpensesCsv}
                  disabled={filteredExpenses.length === 0}
                  className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-xs font-medium hover:bg-stone-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Download size={14} />
                  خروجی اکسل
                </button>
              </div>
            </div>

            {filteredExpenses.length === 0 ? (
              <div className="py-14 px-6 text-center space-y-3">
                <Wallet size={32} className="mx-auto text-stone-300 dark:text-stone-700" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
                    هزینه کارگاهی یا سند تنخواهی ثبت نشده است
                  </p>
                  <p className="text-xs text-stone-500">
                    هزینه‌های دستمزد، خرید مصالح، ماشین‌آلات، پیمانکاران جزء و تنخواه کارگاه را برای محاسبه دقیق بهای تمام‌شده و سود پیمان ثبت کنید.
                  </p>
                </div>
                {canManageAccounting && !isScopeLocked && (
                  <button
                    type="button"
                    onClick={openCreateExpenseModal}
                    className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg bg-stone-900 dark:bg-amber-400 text-white dark:text-stone-950 text-xs font-medium"
                  >
                    <Plus size={14} />
                    ثبت اولین هزینه کارگاهی
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/60 text-xs font-medium text-stone-500">
                      <th className="py-3 px-4 whitespace-nowrap">شرح هزینه و سرفصل</th>
                      <th className="py-3 px-3 whitespace-nowrap">فروشنده / فاکتور</th>
                      <th className="py-3 px-3 whitespace-nowrap">محل پرداخت</th>
                      <th className="py-3 px-3 whitespace-nowrap">مبلغ</th>
                      <th className="py-3 px-3 whitespace-nowrap">تاریخ / وضعیت</th>
                      <th className="py-3 px-4 whitespace-nowrap text-left">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800/80 text-sm">
                    {filteredExpenses.map((exp) => {
                      const rowLocked =
                        isProjectLocked(projectsById.get(exp.projectId)) ||
                        ((exp.status === 'APPROVED' || exp.status === 'PAID') && !canPostOrDelete);
                      return (
                        <tr key={exp.id} className="hover:bg-stone-50/90 dark:hover:bg-stone-800/40">
                          <td className="py-3.5 px-4 max-w-[280px]">
                            <div className="font-semibold text-stone-900 dark:text-stone-100 truncate">
                              {exp.title}
                            </div>
                            <div className="text-xs text-stone-500 flex items-center gap-1.5 mt-0.5 truncate">
                              <span>{EXPENSE_CATEGORY_LABELS[exp.category]}</span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{exp.projectTitle}</span>
                              {exp.costCenter && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono">{exp.costCenter}</span>
                                </>
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 px-3 text-xs">
                            <div className="text-stone-800 dark:text-stone-200">
                              {exp.vendorName || '—'}
                            </div>
                            {exp.invoiceNo && (
                              <div className="text-stone-500 font-mono">فاکتور: {exp.invoiceNo}</div>
                            )}
                          </td>
                          <td className="py-3.5 px-3 text-xs text-stone-700 dark:text-stone-300 whitespace-nowrap">
                            {EXPENSE_PAYMENT_SOURCE_LABELS[exp.paymentSource]}
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums font-semibold text-stone-900 dark:text-stone-100">
                            {formatMoney(exp.amount)}
                            <span className="text-[11px] font-sans font-normal text-stone-500 mr-1">
                              {exp.currency}
                            </span>
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap text-xs">
                            <div className="font-mono tabular-nums text-stone-600 dark:text-stone-400">
                              {exp.expenseDate}
                            </div>
                            <div
                              className={`font-medium mt-0.5 ${
                                exp.status === 'PAID'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : exp.status === 'APPROVED'
                                    ? 'text-stone-800 dark:text-stone-200'
                                    : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {EXPENSE_STATUS_LABELS[exp.status]}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap text-left">
                            <div className="inline-flex items-center gap-1.5">
                              {exp.linkedJournalId ? (
                                <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium px-2">
                                  سند صادر شد
                                </span>
                              ) : (
                                canManageAccounting &&
                                !isProjectLocked(projectsById.get(exp.projectId)) && (
                                  <button
                                    type="button"
                                    onClick={() => handleGenerateExpenseVoucher(exp)}
                                    className="h-8 px-2.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-800 dark:text-stone-200 hover:bg-stone-900 hover:text-white dark:hover:bg-amber-400 dark:hover:text-stone-950 transition-colors"
                                  >
                                    صدور سند
                                  </button>
                                )
                              )}
                              {canManageAccounting && !rowLocked && (
                                <button
                                  type="button"
                                  onClick={() => openEditExpenseModal(exp)}
                                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-stone-900"
                                  aria-label="ویرایش هزینه"
                                >
                                  <Edit3 size={13} />
                                </button>
                              )}
                              {canPostOrDelete && !isProjectLocked(projectsById.get(exp.projectId)) && (
                                confirmDeleteExpenseId === exp.id ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteExpense(exp.id)}
                                      className="h-8 px-2 rounded-lg bg-rose-600 text-white text-xs"
                                    >
                                      حذف
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteExpenseId(null)}
                                      className="h-8 px-2 rounded-lg border border-stone-200 dark:border-stone-700 text-xs"
                                    >
                                      لغو
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteExpenseId(exp.id)}
                                    aria-label="حذف هزینه"
                                    className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-rose-600"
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

      {/* ================================================================= */}
      {/* TAB 6: CONTRACTING P&L STATEMENT & PROJECT CASH FLOW              */}
      {/* ================================================================= */}
      {activeTab === 'finance-reports' && (
        <section className="space-y-6">
          {/* Executive KPI Strip */}
          <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-stone-200 dark:divide-stone-800">
            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">درآمد شناسایی‌شده پیمان</div>
              <div className="text-xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-50">
                {formatMoney(t.totalRevenue)}
                <span className="text-xs font-sans font-normal text-stone-500 mr-1.5">{activeCurrency}</span>
              </div>
              <div className="text-xs text-stone-500">
                صورت‌وضعیت‌ها و تعدیل‌های تایید نهایی‌شده
              </div>
            </div>

            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">بهای تمام‌شده و هزینه‌های مالی</div>
              <div className="text-xl font-bold font-mono tabular-nums text-stone-900 dark:text-stone-50">
                {formatMoney(t.totalDirectCost + t.financialFees)}
                <span className="text-xs font-sans font-normal text-stone-500 mr-1.5">{activeCurrency}</span>
              </div>
              <div className="text-xs text-stone-500">
                بهای تمام‌شده مستقیم کارگاه + کارمزد بانکی
              </div>
            </div>

            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">سود (زیان) خالص عملیاتی پیمان</div>
              <div
                className={`text-xl font-bold font-mono tabular-nums ${
                  t.netOperatingProfit >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {formatSignedMoney(t.netOperatingProfit)}
                <span className="text-xs font-sans font-normal text-stone-500 mr-1.5">{activeCurrency}</span>
              </div>
              <div className="text-xs text-stone-500 font-mono tabular-nums">
                حاشیه سود خالص: {t.netMarginPct.toFixed(1)}٪
              </div>
            </div>

            <div className="p-5 space-y-1">
              <div className="text-xs text-stone-500">خالص جریان نقدینگی پروژه</div>
              <div
                className={`text-xl font-bold font-mono tabular-nums ${
                  t.netCashFlow >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {formatSignedMoney(t.netCashFlow)}
                <span className="text-xs font-sans font-normal text-stone-500 mr-1.5">{activeCurrency}</span>
              </div>
              <div className="text-xs text-stone-500">
                دریافتی واقعی منهای خروجی‌های نقدی
              </div>
            </div>
          </div>

          {/* 2-Column Side-by-Side Formal Statements */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            {/* Statement 1: Contracting Profit & Loss (Standard No. 9) */}
            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl flex flex-col">
              <div className="p-5 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                    صورت سود و زیان پیمان (استاندارد شماره ۹)
                  </h2>
                  <p className="text-xs text-stone-500 mt-0.5">
                    مقایسه درآمد مصوب کارفرما در برابر بهای تمام‌شده ثبت‌شده کارگاه
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportReportsCsv}
                  className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-medium hover:bg-stone-50 dark:hover:bg-stone-800 whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet size={14} />
                  خروجی اکسل
                </button>
              </div>

              <div className="p-5 divide-y divide-stone-100 dark:divide-stone-800 text-sm flex-1">
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-stone-700 dark:text-stone-300">درآمد صورت‌وضعیت‌های مصوب</span>
                  <span className="font-mono tabular-nums font-medium">{formatMoney(t.statementRevenue)}</span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="text-stone-700 dark:text-stone-300">درآمد تعدیل آحاد بهای مصوب</span>
                  <span className="font-mono tabular-nums font-medium">{formatMoney(t.adjustmentRevenue)}</span>
                </div>
                <div className="py-3 flex items-center justify-between font-bold text-stone-900 dark:text-stone-50 bg-stone-50/70 dark:bg-stone-950/50 -mx-5 px-5">
                  <span>جمع درآمد شناسایی‌شده پیمان</span>
                  <span className="font-mono tabular-nums">{formatMoney(t.totalRevenue)}</span>
                </div>

                <div className="py-2 flex items-center justify-between text-xs text-stone-600 dark:text-stone-400">
                  <span>دستمزد و نیروی انسانی کارگاه (۵۱۰۱)</span>
                  <span className="font-mono tabular-nums">{formatSignedMoney(-t.costLabor)}</span>
                </div>
                <div className="py-2 flex items-center justify-between text-xs text-stone-600 dark:text-stone-400">
                  <span>مصالح، آهن‌آلات، بتن و تجهیزات (۵۱۰۲)</span>
                  <span className="font-mono tabular-nums">{formatSignedMoney(-t.costMaterials)}</span>
                </div>
                <div className="py-2 flex items-center justify-between text-xs text-stone-600 dark:text-stone-400">
                  <span>اجاره، سوخت و تعمیرات ماشین‌آلات (۵۱۰۳)</span>
                  <span className="font-mono tabular-nums">{formatSignedMoney(-t.costMachinery)}</span>
                </div>
                <div className="py-2 flex items-center justify-between text-xs text-stone-600 dark:text-stone-400">
                  <span>پیمانکاران جزء و دستمزدی (۵۱۰۴)</span>
                  <span className="font-mono tabular-nums">{formatSignedMoney(-t.costSubcontractor)}</span>
                </div>
                <div className="py-2 flex items-center justify-between text-xs text-stone-600 dark:text-stone-400">
                  <span>سربار کارگاه و هزینه‌های جاری تنخواه (۵۱۰۵)</span>
                  <span className="font-mono tabular-nums">{formatSignedMoney(-t.costSiteOverhead)}</span>
                </div>

                <div className="py-3 flex items-center justify-between font-semibold text-stone-900 dark:text-stone-100">
                  <span>سود (زیان) ناخالص پیمان (حاشیه {t.grossMarginPct.toFixed(1)}٪)</span>
                  <span className={`font-mono tabular-nums ${t.grossProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                    {formatSignedMoney(t.grossProfit)}
                  </span>
                </div>

                <div className="py-2.5 flex items-center justify-between text-xs text-stone-600 dark:text-stone-400">
                  <span>هزینه‌های مالی و کارمزد ضمانت‌نامه‌های بانکی (۶۱۰۱)</span>
                  <span className="font-mono tabular-nums">{formatSignedMoney(-t.financialFees)}</span>
                </div>

                <div className="pt-4 pb-1 flex items-center justify-between text-base font-bold">
                  <span>سود (زیان) خالص عملیاتی پیمان</span>
                  <span className={`font-mono tabular-nums ${t.netOperatingProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                    {formatSignedMoney(t.netOperatingProfit)}{' '}
                    <span className="text-xs font-sans font-normal text-stone-500">{activeCurrency}</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Statement 2: Cash Flow & Working Capital */}
            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl flex flex-col">
              <div className="p-5 border-b border-stone-200 dark:border-stone-800">
                <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  صورت جریان نقدینگی و شکاف سرمایه در گردش
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  پایش واقعی وجوه دریافتی از خزانه‌داری کارفرما در برابر پرداختی‌های کارگاهی و قانونی
                </p>
              </div>

              <div className="p-5 divide-y divide-stone-100 dark:divide-stone-800 text-sm flex-1">
                <div className="py-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-stone-700 dark:text-stone-300">
                    <ArrowDownLeft size={14} className="text-emerald-600" />
                    دریافتی نقدی / حواله بانکی از کارفرما
                  </span>
                  <span className="font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                    {formatMoney(t.cashInBank)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-stone-700 dark:text-stone-300">
                    <ArrowDownLeft size={14} className="text-emerald-600" />
                    دریافتی در قالب اسناد خزانه اسلامی (اخزا)
                  </span>
                  <span className="font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                    {formatMoney(t.cashInTreasuryBills)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-stone-700 dark:text-stone-300">
                    <ArrowDownLeft size={14} className="text-emerald-600" />
                    چک بانکی و تهاتر
                  </span>
                  <span className="font-mono tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                    {formatMoney(t.cashInChequeOffset)}
                  </span>
                </div>
                <div className="py-3 flex items-center justify-between font-bold text-stone-900 dark:text-stone-50 bg-stone-50/70 dark:bg-stone-950/50 -mx-5 px-5">
                  <span>جمع ورودی نقدینگی پیمان</span>
                  <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatMoney(t.totalCashInflow)}
                  </span>
                </div>

                <div className="py-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-stone-700 dark:text-stone-300">
                    <ArrowUpRight size={14} className="text-rose-600" />
                    هزینه‌های کارگاهی و تنخواه پرداخت‌شده
                  </span>
                  <span className="font-mono tabular-nums text-rose-700 dark:text-rose-400">
                    {formatSignedMoney(-t.cashOutExpensesPaid)}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-stone-700 dark:text-stone-300">
                    <ArrowUpRight size={14} className="text-rose-600" />
                    واریزی فیش‌های بیمه ماده ۳۸، مالیات و ارزش افزوده
                  </span>
                  <span className="font-mono tabular-nums text-rose-700 dark:text-rose-400">
                    {formatSignedMoney(-t.cashOutTaxRemitted)}
                  </span>
                </div>

                <div className="py-3.5 flex items-center justify-between text-base font-bold">
                  <span>خالص جریان نقدینگی (Net Cash Flow)</span>
                  <span className={`font-mono tabular-nums ${t.netCashFlow >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                    {formatSignedMoney(t.netCashFlow)}{' '}
                    <span className="text-xs font-sans font-normal text-stone-500">{activeCurrency}</span>
                  </span>
                </div>

                {/* Working Capital Position */}
                <div className="pt-4 space-y-2.5 text-xs">
                  <div className="font-bold text-stone-800 dark:text-stone-200">
                    وضعیت مطالبات و تعهدات باز (سرمایه در گردش)
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500">مطالبات مصوب وصول‌نشده از کارفرما</span>
                    <span className="font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400">
                      {formatMoney(t.openReceivablesFromEmployer)} {activeCurrency}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-stone-500">حساب‌های پرداختنی باز (تامین‌کنندگان / پیمانکاران جزء)</span>
                    <span className="font-mono tabular-nums font-semibold text-stone-800 dark:text-stone-200">
                      {formatMoney(t.openPayablesCredit)} {activeCurrency}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1.5 border-t border-stone-100 dark:border-stone-800">
                    <span className="text-stone-700 dark:text-stone-300 font-medium">
                      خالص مطالبات جاری (مطالبات باز منهای بدهی باز)
                    </span>
                    <span className="font-mono tabular-nums font-bold text-stone-900 dark:text-stone-100">
                      {formatSignedMoney(t.openReceivablesFromEmployer - t.openPayablesCredit)} {activeCurrency}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Multi-Project Portfolio Profitability Table */}
          {financialReports.perProject.length > 1 && (
            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl">
              <div className="p-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
                <h2 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  مقایسه سودآوری و نقدینگی به تفکیک پروژه‌ها
                </h2>
                <span className="text-xs font-mono tabular-nums text-stone-500">
                  {financialReports.perProject.length.toLocaleString('fa-IR')} پروژه
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/60 text-stone-500">
                      <th className="py-3 px-4">پروژه</th>
                      <th className="py-3 px-3">درآمد کل</th>
                      <th className="py-3 px-3">بهای تمام‌شده</th>
                      <th className="py-3 px-3">سود خالص عملیاتی</th>
                      <th className="py-3 px-3">حاشیه خالص</th>
                      <th className="py-3 px-3">دریافتی واقعی</th>
                      <th className="py-3 px-4">خالص نقدینگی</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                    {financialReports.perProject.map((r) => (
                      <tr key={r.projectId} className="hover:bg-stone-50/80 dark:hover:bg-stone-800/40">
                        <td className="py-3 px-4 font-semibold text-stone-900 dark:text-stone-100">
                          {r.projectTitle}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums">
                          {formatMoney(r.totalRevenue)}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums">
                          {formatMoney(r.totalDirectCost + r.financialFees)}
                        </td>
                        <td
                          className={`py-3 px-3 font-mono tabular-nums font-semibold ${
                            r.netOperatingProfit >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {formatSignedMoney(r.netOperatingProfit)}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums">
                          {r.netMarginPct.toFixed(1)}٪
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatMoney(r.totalCashInflow)}
                        </td>
                        <td
                          className={`py-3 px-4 font-mono tabular-nums font-semibold ${
                            r.netCashFlow >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {formatSignedMoney(r.netCashFlow)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* MODAL A: MANUAL DOUBLE-ENTRY JOURNAL VOUCHER                      */}
      {/* ================================================================= */}
      {isJournalModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setIsJournalModalOpen(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] overflow-y-auto bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
                {editingJournalId ? 'ویرایش سند حسابداری' : 'ثبت سند حسابداری دوبل جدید'}
              </h3>
              <button
                type="button"
                onClick={() => setIsJournalModalOpen(false)}
                aria-label="بستن"
                className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveJournal} className="p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    پروژه *
                  </label>
                  <select
                    value={journalForm.projectId}
                    onChange={(e) => setJournalForm((f) => ({ ...f, projectId: e.target.value }))}
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  >
                    {projects
                      .filter((p) => !isProjectLocked(p))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    شماره سند *
                  </label>
                  <input
                    type="text"
                    value={journalForm.voucherNumber}
                    onChange={(e) => setJournalForm((f) => ({ ...f, voucherNumber: e.target.value }))}
                    className="w-full h-10 px-3 text-sm font-mono bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    تاریخ سند (شمسی) *
                  </label>
                  <input
                    type="text"
                    value={journalForm.date}
                    onChange={(e) => setJournalForm((f) => ({ ...f, date: e.target.value }))}
                    placeholder="1404/09/25"
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    شرح کلی سند *
                  </label>
                  <input
                    type="text"
                    value={journalForm.description}
                    onChange={(e) => setJournalForm((f) => ({ ...f, description: e.target.value }))}
                    placeholder="بابت تنخواه، تعدیل حساب‌ها، یا تسویه پیمانکار جزء"
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    وضعیت سند
                  </label>
                  <select
                    value={journalForm.status}
                    onChange={(e) =>
                      setJournalForm((f) => ({ ...f, status: e.target.value as FinanceJournalStatus }))
                    }
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  >
                    <option value="DRAFT">پیش‌نویس</option>
                    {canPostOrDelete && <option value="POSTED">قطعی‌شده (قفل)</option>}
                  </select>
                </div>
              </div>

              {/* Lines Editor */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-stone-700 dark:text-stone-300">
                    ردیف‌های بدهکار و بستانکار سند
                  </h4>
                  <button
                    type="button"
                    onClick={() =>
                      setJournalForm((f) => ({
                        ...f,
                        lines: [
                          ...f.lines,
                          {
                            id: `ln_${Date.now()}_${f.lines.length}`,
                            accountCode: '5105',
                            description: '',
                            costCenter: '',
                            debit: '',
                            credit: '',
                          },
                        ],
                      }))
                    }
                    className="h-8 px-3 inline-flex items-center gap-1 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-medium hover:bg-stone-50"
                  >
                    <Plus size={13} />
                    افزودن ردیف
                  </button>
                </div>

                <div className="border border-stone-200 dark:border-stone-800 rounded-xl overflow-x-auto">
                  <table className="w-full text-right border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-950 text-stone-500">
                        <th className="py-2 px-2.5 min-w-[200px]">سرفصل حساب</th>
                        <th className="py-2 px-2.5 min-w-[160px]">شرح ردیف</th>
                        <th className="py-2 px-2.5 w-[100px]">مرکز هزینه</th>
                        <th className="py-2 px-2.5 w-[130px]">بدهکار</th>
                        <th className="py-2 px-2.5 w-[130px]">بستانکار</th>
                        <th className="py-2 px-2 w-[40px]" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                      {journalForm.lines.map((ln, idx) => (
                        <tr key={ln.id}>
                          <td className="p-2">
                            <select
                              value={ln.accountCode}
                              onChange={(e) => {
                                const code = e.target.value;
                                setJournalForm((f) => ({
                                  ...f,
                                  lines: f.lines.map((item, i) =>
                                    i === idx ? { ...item, accountCode: code } : item
                                  ),
                                }));
                              }}
                              className="w-full h-9 px-2 text-xs bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-md"
                            >
                              {CONTRACTING_CHART_OF_ACCOUNTS.map((acc) => (
                                <option key={acc.code} value={acc.code}>
                                  {acc.code} — {acc.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={ln.description}
                              onChange={(e) => {
                                const val = e.target.value;
                                setJournalForm((f) => ({
                                  ...f,
                                  lines: f.lines.map((item, i) =>
                                    i === idx ? { ...item, description: val } : item
                                  ),
                                }));
                              }}
                              placeholder="شرح ردیف"
                              className="w-full h-9 px-2 text-xs bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-md"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={ln.costCenter}
                              onChange={(e) => {
                                const val = e.target.value;
                                setJournalForm((f) => ({
                                  ...f,
                                  lines: f.lines.map((item, i) =>
                                    i === idx ? { ...item, costCenter: val } : item
                                  ),
                                }));
                              }}
                              placeholder="WBS"
                              className="w-full h-9 px-2 text-xs font-mono bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-md"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={ln.debit}
                              onChange={(e) => {
                                const val = e.target.value;
                                setJournalForm((f) => ({
                                  ...f,
                                  lines: f.lines.map((item, i) =>
                                    i === idx
                                      ? { ...item, debit: val, credit: val.trim() ? '' : item.credit }
                                      : item
                                  ),
                                }));
                              }}
                              placeholder="0"
                              className="w-full h-9 px-2 text-xs font-mono tabular-nums bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-md"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={ln.credit}
                              onChange={(e) => {
                                const val = e.target.value;
                                setJournalForm((f) => ({
                                  ...f,
                                  lines: f.lines.map((item, i) =>
                                    i === idx
                                      ? { ...item, credit: val, debit: val.trim() ? '' : item.debit }
                                      : item
                                  ),
                                }));
                              }}
                              placeholder="0"
                              className="w-full h-9 px-2 text-xs font-mono tabular-nums bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-md"
                            />
                          </td>
                          <td className="p-2 text-center">
                            {journalForm.lines.length > 2 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setJournalForm((f) => ({
                                    ...f,
                                    lines: f.lines.filter((_, i) => i !== idx),
                                  }))
                                }
                                aria-label="حذف ردیف"
                                className="h-8 w-8 inline-flex items-center justify-center rounded text-stone-400 hover:text-rose-600"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Live Balance Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-stone-50 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 text-xs">
                  <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                    <span>
                      جمع بدهکار: <strong className="text-stone-900 dark:text-stone-100">{formatMoney(draftTotals.debit)}</strong>
                    </span>
                    <span>
                      جمع بستانکار: <strong className="text-stone-900 dark:text-stone-100">{formatMoney(draftTotals.credit)}</strong>
                    </span>
                  </div>
                  <div
                    className={`font-medium font-mono tabular-nums ${
                      draftTotals.isBalanced
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {draftTotals.isBalanced
                      ? 'سند کاملاً تراز است'
                      : `اختلاف تراز: ${formatMoney(Math.abs(draftTotals.diff))} ${activeCurrency}`}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-200 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setIsJournalModalOpen(false)}
                  className="h-10 px-4 rounded-lg border border-stone-200 dark:border-stone-700 text-sm"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={!draftTotals.isBalanced}
                  className="h-10 px-5 rounded-lg bg-stone-900 dark:bg-amber-400 text-white dark:text-stone-950 text-sm font-medium hover:bg-stone-800 disabled:opacity-40"
                >
                  {editingJournalId ? 'ذخیره تغییرات سند' : 'ثبت سند حسابداری'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL B: CREATE / EDIT SITE EXPENSE / PETTY CASH                  */}
      {/* ================================================================= */}
      {isExpenseModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setIsExpenseModalOpen(false)}
        >
          <div
            className="w-full max-w-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
              <h3 className="text-base font-bold text-stone-900 dark:text-stone-100">
                {editingExpenseId ? 'ویرایش هزینه کارگاهی' : 'ثبت هزینه کارگاهی / تنخواه جدید'}
              </h3>
              <button
                type="button"
                onClick={() => setIsExpenseModalOpen(false)}
                aria-label="بستن"
                className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveExpense} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    پروژه *
                  </label>
                  <select
                    value={expenseForm.projectId}
                    onChange={(e) => setExpenseForm((f) => ({ ...f, projectId: e.target.value }))}
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  >
                    {projects
                      .filter((p) => !isProjectLocked(p))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    سرفصل هزینه *
                  </label>
                  <select
                    value={expenseForm.category}
                    onChange={(e) =>
                      setExpenseForm((f) => ({
                        ...f,
                        category: e.target.value as FinanceExpenseCategory,
                      }))
                    }
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  >
                    {(Object.keys(EXPENSE_CATEGORY_LABELS) as FinanceExpenseCategory[]).map((k) => (
                      <option key={k} value={k}>
                        {EXPENSE_CATEGORY_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    محل پرداخت *
                  </label>
                  <select
                    value={expenseForm.paymentSource}
                    onChange={(e) =>
                      setExpenseForm((f) => ({
                        ...f,
                        paymentSource: e.target.value as FinanceExpensePaymentSource,
                      }))
                    }
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  >
                    <option value="PETTY_CASH">تنخواه کارگاه</option>
                    <option value="COMPANY_BANK">حساب بانکی شرکت</option>
                    <option value="CREDIT_PAYABLE">نسیه / حساب‌های پرداختنی</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    شرح هزینه / بابت *
                  </label>
                  <input
                    type="text"
                    value={expenseForm.title}
                    onChange={(e) => setExpenseForm((f) => ({ ...f, title: e.target.value }))}
                    placeholder="مثلاً خرید ۵۰ تن میلگرد ۱۴ / اجاره بیل مکانیکی آذرماه"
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
                    value={expenseForm.amount}
                    onChange={(e) => setExpenseForm((f) => ({ ...f, amount: e.target.value }))}
                    placeholder="مبلغ کل فاکتور"
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    تاریخ هزینه (شمسی) *
                  </label>
                  <input
                    type="text"
                    value={expenseForm.expenseDate}
                    onChange={(e) => setExpenseForm((f) => ({ ...f, expenseDate: e.target.value }))}
                    placeholder="1404/09/25"
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    فروشنده / پیمانکار جزء
                  </label>
                  <input
                    type="text"
                    value={expenseForm.vendorName}
                    onChange={(e) => setExpenseForm((f) => ({ ...f, vendorName: e.target.value }))}
                    placeholder="نام طرف حساب"
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    شماره فاکتور / قبض
                  </label>
                  <input
                    type="text"
                    value={expenseForm.invoiceNo}
                    onChange={(e) => setExpenseForm((f) => ({ ...f, invoiceNo: e.target.value }))}
                    placeholder="شماره فاکتور"
                    className="w-full h-10 px-3 text-sm font-mono bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    مرکز هزینه / کد WBS
                  </label>
                  <input
                    type="text"
                    value={expenseForm.costCenter}
                    onChange={(e) => setExpenseForm((f) => ({ ...f, costCenter: e.target.value }))}
                    placeholder="مثلاً WBS-02-STR"
                    className="w-full h-10 px-3 text-sm font-mono bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    وضعیت
                  </label>
                  <select
                    value={expenseForm.status}
                    onChange={(e) =>
                      setExpenseForm((f) => ({ ...f, status: e.target.value as FinanceExpenseStatus }))
                    }
                    className="w-full h-10 px-3 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  >
                    <option value="DRAFT">پیش‌نویس</option>
                    {canPostOrDelete && <option value="APPROVED">تاییدشده</option>}
                    {canPostOrDelete && <option value="PAID">پرداخت‌شده</option>}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
                    توضیحات
                  </label>
                  <textarea
                    rows={2}
                    value={expenseForm.note}
                    onChange={(e) => setExpenseForm((f) => ({ ...f, note: e.target.value }))}
                    placeholder="توضیحات تکمیلی یا شماره حواله انبار"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-stone-950 border border-stone-200 dark:border-stone-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-200 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setIsExpenseModalOpen(false)}
                  className="h-10 px-4 rounded-lg border border-stone-200 dark:border-stone-700 text-sm"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="h-10 px-5 rounded-lg bg-stone-900 dark:bg-amber-400 text-white dark:text-stone-950 text-sm font-medium hover:bg-stone-800"
                >
                  {editingExpenseId ? 'ذخیره تغییرات' : 'ثبت هزینه'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
