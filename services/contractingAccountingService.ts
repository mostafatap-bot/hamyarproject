import {
  AdjustmentRecord,
  DailyReport,
  FinanceAccountCategory,
  FinanceChartAccount,
  FinanceExpenseCategory,
  FinanceExpensePaymentSource,
  FinanceExpenseRecord,
  FinanceJournalEntry,
  FinanceJournalLine,
  FinanceTaxClearanceRecord,
  Project,
  Statement,
  StatementPaymentMethod,
  StatementPaymentRecord,
} from '../types';
import {
  computeStatementPaymentSummary,
  computeStatementStatutoryBreakdown,
  isAdjustmentRecordApproved,
  isStatementEmployerApproved,
  resolveAdjustmentNetAmount,
} from './financialCalculationEngine';

/**
 * Standard Iranian Contracting Chart of Accounts (استاندارد حسابداری شماره ۹ — پیمان‌های بلندمدت)
 */
export const CONTRACTING_CHART_OF_ACCOUNTS: FinanceChartAccount[] = [
  // Assets (دارایی‌ها)
  {
    code: '1101',
    name: 'موجودی نقد و بانک‌های پروژه',
    category: 'ASSET',
    normalSide: 'DEBIT',
    description: 'حساب‌های بانکی پروژه و وجوه نقدی دریافتی از کارفرما',
  },
  {
    code: '1102',
    name: 'تنخواه‌گردان کارگاه',
    category: 'ASSET',
    normalSide: 'DEBIT',
    description: 'وجوه تنخواه در اختیار سرپرست کارگاه و تدارکات',
  },
  {
    code: '1103',
    name: 'اسناد دریافتنی و اوراق خزانه اسلامی (اخزا)',
    category: 'ASSET',
    normalSide: 'DEBIT',
    description: 'چک‌های دریافتی و اوراق اخزا تا تاریخ سررسید',
  },
  {
    code: '1201',
    name: 'حساب‌های دریافتنی تجاری — کارفرما',
    category: 'ASSET',
    normalSide: 'DEBIT',
    description: 'مطالبات خالص صورت‌وضعیت‌ها و تعدیل‌های تاییدشده از کارفرما',
  },
  {
    code: '1202',
    name: 'سپرده حسن انجام کار نزد کارفرما (ماده ۳۵)',
    category: 'ASSET',
    normalSide: 'DEBIT',
    description: 'کسور ۱۰٪ سپرده حسن انجام کار قابل آزادسازی پس از تحویل موقت و قطعی',
  },
  {
    code: '1203',
    name: 'سپرده بیمه تامین اجتماعی نزد کارفرما (ماده ۳۸)',
    category: 'ASSET',
    normalSide: 'DEBIT',
    description: 'کسور ۵٪ یا ۶.۶٪ بیمه قابل آزادسازی در قبال مفاصاحساب ماده ۳۸',
  },
  {
    code: '1204',
    name: 'پیش‌پرداخت مالیات تکلیفی پیمانکاری',
    category: 'ASSET',
    normalSide: 'DEBIT',
    description: 'مالیات تکلیفی کسرشده از صورت‌وضعیت‌ها به حساب سازمان امور مالیاتی',
  },
  {
    code: '1301',
    name: 'پیمان در جریان پیشرفت / مصالح پای کار',
    category: 'ASSET',
    normalSide: 'DEBIT',
    description: 'موجودی مصالح پای کار و کارهای انجام‌شده در جریان',
  },

  // Liabilities (بدهی‌ها)
  {
    code: '2101',
    name: 'حساب‌های پرداختنی — تامین‌کنندگان و پیمانکاران جزء',
    category: 'LIABILITY',
    normalSide: 'CREDIT',
    description: 'بدهی به فروشندگان مصالح، ماشین‌آلات و پیمانکاران دست دوم',
  },
  {
    code: '2102',
    name: 'پیش‌دریافت از کارفرما (ماده ۳۶)',
    category: 'LIABILITY',
    normalSide: 'CREDIT',
    description: 'پیش‌پرداخت دریافتی در ابتدای پیمان که در هر صورت‌وضعیت مستهلک می‌شود',
  },
  {
    code: '2103',
    name: 'مالیات بر ارزش افزوده پرداختنی (VAT)',
    category: 'LIABILITY',
    normalSide: 'CREDIT',
    description: 'ارزش افزوده دریافتی در صورت‌وضعیت‌ها جهت تهاتر و اظهارنامه فصلی',
  },
  {
    code: '2104',
    name: 'بیمه و حقوق پرداختنی کارگاه',
    category: 'LIABILITY',
    normalSide: 'CREDIT',
    description: 'بدهی دستمزد پرسنل کارگاهی و حق بیمه ماهانه',
  },

  // Revenue (درآمد پیمان)
  {
    code: '4101',
    name: 'درآمد پیمان — صورت‌وضعیت‌های تاییدشده',
    category: 'REVENUE',
    normalSide: 'CREDIT',
    description: 'درآمد کارکرد ناخالص صورت‌وضعیت‌های فهرست‌بهایی و CBS تایید نهایی‌شده',
  },
  {
    code: '4102',
    name: 'درآمد تعدیل آحاد بها و مطالبات مصوب',
    category: 'REVENUE',
    normalSide: 'CREDIT',
    description: 'درآمد اسناد تعدیل آحاد بها و خسارت تاخیر تاییدشده کارفرما',
  },

  // Direct Project Costs (بهای تمام‌شده پیمان)
  {
    code: '5101',
    name: 'هزینه دستمزد و نیروی انسانی مستقیم کارگاه',
    category: 'COST',
    normalSide: 'DEBIT',
    description: 'دستمزد کارگران، استادکاران، فنی‌کاران و پرسنل اجرایی کارگاه',
  },
  {
    code: '5102',
    name: 'هزینه مصالح، آهن‌آلات، بتن و تجهیزات مصرفی',
    category: 'COST',
    normalSide: 'DEBIT',
    description: 'خرید مستقیم مصالح ساختمانی، تاسیساتی و تجهیزات پروژه',
  },
  {
    code: '5103',
    name: 'هزینه اجاره، سوخت و تعمیرات ماشین‌آلات',
    category: 'COST',
    normalSide: 'DEBIT',
    description: 'اجاره ماشین‌آلات راه‌سازی و ساختمانی، سوخت و نگهداری',
  },
  {
    code: '5104',
    name: 'هزینه پیمانکاران جزء و اکیپ‌های دستمزدی',
    category: 'COST',
    normalSide: 'DEBIT',
    description: 'صورت‌وضعیت‌ها و پرداختی به پیمانکاران دست دوم',
  },
  {
    code: '5105',
    name: 'سربار کارگاه، تجهیز و هزینه‌های جاری تنخواه',
    category: 'COST',
    normalSide: 'DEBIT',
    description: 'ایاب‌وذهاب، تغذیه کارگاه، آب و برق، ایمنی و هزینه‌های عمومی کارگاه',
  },

  // Financial & Admin Expenses (هزینه‌های مالی و عمومی)
  {
    code: '6101',
    name: 'هزینه‌های مالی و کارمزد ضمانت‌نامه‌های بانکی',
    category: 'EXPENSE',
    normalSide: 'DEBIT',
    description: 'کارمزد صدور و تمدید ضمانت‌نامه‌ها، تنزیل اخزا و هزینه‌های بانکی',
  },
];

export const ACCOUNTS_BY_CODE = new Map<string, FinanceChartAccount>(
  CONTRACTING_CHART_OF_ACCOUNTS.map((a) => [a.code, a])
);

export const ACCOUNT_CATEGORY_LABELS: Record<FinanceAccountCategory, string> = {
  ASSET: 'دارایی‌ها',
  LIABILITY: 'بدهی‌ها',
  REVENUE: 'درآمد پیمان',
  COST: 'بهای تمام‌شده کارگاه',
  EXPENSE: 'هزینه‌های مالی و عمومی',
};

export const EXPENSE_CATEGORY_LABELS: Record<FinanceExpenseCategory, string> = {
  LABOR: 'دستمزد و نیروی انسانی',
  MATERIALS: 'مصالح و تجهیزات',
  MACHINERY: 'ماشین‌آلات و سوخت',
  SUBCONTRACTOR: 'پیمانکاران جزء',
  SITE_OVERHEAD: 'سربار و تنخواه کارگاه',
  BOND_BANK_FEE: 'کارمزد بانک و ضمانت‌نامه',
};

export const EXPENSE_CATEGORY_ACCOUNT_CODE: Record<FinanceExpenseCategory, string> = {
  LABOR: '5101',
  MATERIALS: '5102',
  MACHINERY: '5103',
  SUBCONTRACTOR: '5104',
  SITE_OVERHEAD: '5105',
  BOND_BANK_FEE: '6101',
};

export const EXPENSE_PAYMENT_SOURCE_LABELS: Record<FinanceExpensePaymentSource, string> = {
  PETTY_CASH: 'تنخواه کارگاه',
  COMPANY_BANK: 'حساب بانکی شرکت',
  CREDIT_PAYABLE: 'نسیه / حساب‌های پرداختنی',
};

export const EXPENSE_PAYMENT_SOURCE_CREDIT_ACCOUNT: Record<FinanceExpensePaymentSource, string> = {
  PETTY_CASH: '1102',
  COMPANY_BANK: '1101',
  CREDIT_PAYABLE: '2101',
};

const makeLine = (
  idx: number,
  accountCode: string,
  debit: number,
  credit: number,
  description: string,
  costCenter?: string
): FinanceJournalLine => {
  const acc = ACCOUNTS_BY_CODE.get(accountCode);
  return {
    id: `ln_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    accountCode,
    accountName: acc?.name || accountCode,
    description,
    debit: Math.max(0, Math.round(debit)),
    credit: Math.max(0, Math.round(credit)),
    costCenter: costCenter || undefined,
  };
};

export const generateNextVoucherNumber = (
  existingJournals: FinanceJournalEntry[],
  dateShamsi: string
): string => {
  const year = (dateShamsi || '1404').slice(0, 4).replace(/[^0-9]/g, '') || '1404';
  let maxSeq = 0;
  for (const j of existingJournals) {
    const match = String(j.voucherNumber || '').match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `V-${year}-${String(maxSeq + 1).padStart(4, '0')}`;
};

/**
 * Builds a balanced double-entry contracting voucher for an Employer-approved Statement
 * under Iranian Accounting Standard No. 9 (Long-Term Construction Contracts).
 */
export const buildStatementApprovalJournal = (params: {
  statement: Statement;
  project?: Project | null;
  voucherNumber: string;
  dateShamsi: string;
  actorName: string;
}): FinanceJournalEntry | null => {
  const { statement, project, voucherNumber, dateShamsi, actorName } = params;
  const snap = statement.financialSnapshot;

  let periodGross = 0;
  let periodAdvance = 0;
  let periodRetention = 0;
  let periodInsurance = 0;
  let periodTax = 0;
  let periodVat = 0;
  let periodNetPayable = 0;

  if (snap) {
    const anySnap = snap as any;
    const isCostPlus = project?.contractType === 'COST_PLUS';
    const snapGrossBase = Number(
      anySnap.periodGross ?? anySnap.periodGrossAmount ?? 0
    );
    const snapMgmtFee = isCostPlus
      ? Math.max(0, Math.round(Number(anySnap.managementFeeAmount ?? 0)))
      : 0;
    periodGross = Math.max(0, Math.round(snapGrossBase + snapMgmtFee));
    periodAdvance = Math.max(
      0,
      Math.round(Number(anySnap.periodAdvance ?? anySnap.periodAdvanceRecovery ?? anySnap.advanceAmortizationAmount ?? 0))
    );
    periodRetention = Math.max(
      0,
      Math.round(Number(anySnap.periodPerformance ?? anySnap.periodRetention ?? anySnap.performanceBondAmount ?? 0))
    );
    periodInsurance = Math.max(
      0,
      Math.round(Number(anySnap.periodInsurance ?? anySnap.insuranceAmount ?? 0))
    );
    periodTax = Math.max(
      0,
      Math.round(Number(anySnap.periodTax ?? anySnap.withholdingTaxAmount ?? 0))
    );
    periodVat = Math.max(
      0,
      Math.round(Number(anySnap.periodVat ?? anySnap.vatAmount ?? 0))
    );
    periodNetPayable = Math.max(0, Math.round(Number(anySnap.periodNetPayable ?? 0)));
  } else {
    const anyStmt = statement as any;
    const cumGross = Math.max(0, Math.round(Number(anyStmt.cumulativeAmount ?? 0)));
    const perGross = Math.max(0, Math.round(Number(anyStmt.periodAmount ?? anyStmt.grossAmount ?? 0)));
    const prevGross = Math.max(0, cumGross - perGross);
    const bd = computeStatementStatutoryBreakdown({
      project,
      previousGross: prevGross,
      cumulativeGross: cumGross,
      statementType: statement.statementType,
      applyStatutoryDeductions: statement.applyStatutoryDeductions,
      applyVat: statement.applyVat,
    });
    periodGross = perGross;
    periodAdvance = Math.max(0, bd.periodAdvance);
    periodRetention = Math.max(0, bd.periodPerformance);
    periodInsurance = Math.max(0, bd.periodInsurance);
    periodTax = Math.max(0, bd.periodTax);
    periodVat = Math.max(0, bd.periodVat);
    periodNetPayable = Math.max(0, bd.periodNetPayable);
  }

  if (periodGross <= 0 && periodNetPayable <= 0) return null;

  const lines: FinanceJournalLine[] = [];
  const label = `صورت‌وضعیت شماره ${statement.number}`;

  // Ensure exact double-entry balance even if custom deductions/additions exist:
  // Credits = Revenue (gross) + VAT
  // Debits = Advance recovery + 10% Retention + 5% Insurance + Tax + Net Employer Receivable (+ balancing custom line if any)
  const totalCreditsTarget = periodGross + periodVat;
  const knownStatutoryDebits =
    periodAdvance + periodRetention + periodInsurance + periodTax;
  const effectiveReceivable = Math.max(
    0,
    totalCreditsTarget - knownStatutoryDebits
  );

  if (effectiveReceivable > 0) {
    lines.push(makeLine(1, '1201', effectiveReceivable, 0, `مطالبات خالص ${label}`));
  }
  if (periodAdvance > 0) {
    lines.push(makeLine(2, '2102', periodAdvance, 0, `استهلاک پیش‌پرداخت ${label}`));
  }
  if (periodRetention > 0) {
    lines.push(makeLine(3, '1202', periodRetention, 0, `سپرده حسن انجام کار ۱۰٪ ${label}`));
  }
  if (periodInsurance > 0) {
    lines.push(makeLine(4, '1203', periodInsurance, 0, `سپرده بیمه ماده ۳۸ ${label}`));
  }
  if (periodTax > 0) {
    lines.push(makeLine(5, '1204', periodTax, 0, `مالیات تکلیفی ${label}`));
  }
  if (periodGross > 0) {
    lines.push(makeLine(6, '4101', 0, periodGross, `شناسایی درآمد کارکرد ${label}`));
  }
  if (periodVat > 0) {
    lines.push(makeLine(7, '2103', 0, periodVat, `مالیات بر ارزش افزوده ${label}`));
  }

  const totalDebit = lines.reduce((s, l) => s + l.debit, 0);
  const totalCredit = lines.reduce((s, l) => s + l.credit, 0);
  if (totalDebit <= 0 || totalDebit !== totalCredit || lines.length < 2) return null;

  const nowIso = new Date().toISOString();
  return {
    id: `jrn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    projectId: statement.projectId,
    voucherNumber,
    date: statement.date || dateShamsi,
    description: `سند شناسایی درآمد و کسورات قانونی ${label} (${project?.title || 'پروژه'})`,
    status: 'DRAFT',
    sourceType: 'STATEMENT_APPROVAL',
    sourceRefKey: `STMT:${statement.id}`,
    lines,
    totalDebit,
    totalCredit,
    createdBy: actorName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
};

/**
 * Builds a balanced double-entry voucher for a recorded Treasury Payment / Disbursement.
 */
export const buildDisbursementJournal = (params: {
  projectId: string;
  projectTitle: string;
  docNumber: string;
  docId: string;
  payment: StatementPaymentRecord;
  voucherNumber: string;
  actorName: string;
}): FinanceJournalEntry | null => {
  const { projectId, projectTitle, docNumber, docId, payment, voucherNumber, actorName } = params;
  const amt = Math.max(0, Math.round(Number(payment.amount || 0)));
  if (amt <= 0) return null;

  const debitAccount =
    payment.method === 'TREASURY_BILL' || payment.method === 'CHEQUE' ? '1103' : '1101';
  const methodText =
    payment.method === 'TREASURY_BILL'
      ? 'اوراق اخزا'
      : payment.method === 'CHEQUE'
        ? 'چک بانکی'
        : payment.method === 'OFFSET'
          ? 'تهاتر'
          : 'حواله بانکی';

  const refSuffix = payment.referenceNo ? ` (شماره ${payment.referenceNo})` : '';
  const lines: FinanceJournalLine[] = [
    makeLine(
      1,
      debitAccount,
      amt,
      0,
      `دریافت ${methodText} بابت سند شماره ${docNumber}${refSuffix}`
    ),
    makeLine(
      2,
      '1201',
      0,
      amt,
      `کاهش مطالبات کارفرما بابت سند شماره ${docNumber}${refSuffix}`
    ),
  ];

  const nowIso = new Date().toISOString();
  return {
    id: `jrn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    projectId,
    voucherNumber,
    date: payment.date || '',
    description: `سند دریافت وجه (${methodText}) سند شماره ${docNumber} — ${projectTitle}`,
    status: 'DRAFT',
    sourceType: 'DISBURSEMENT',
    sourceRefKey: `PAY:${docId}:${payment.id}`,
    lines,
    totalDebit: amt,
    totalCredit: amt,
    createdBy: actorName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
};

/**
 * Builds a balanced double-entry voucher for a Site Job-Costing Expense / Petty Cash entry.
 */
export const buildExpenseJournal = (params: {
  expense: FinanceExpenseRecord;
  projectTitle: string;
  voucherNumber: string;
  actorName: string;
}): FinanceJournalEntry | null => {
  const { expense, projectTitle, voucherNumber, actorName } = params;
  const amt = Math.max(0, Math.round(Number(expense.amount || 0)));
  if (amt <= 0) return null;

  const debitAcc = EXPENSE_CATEGORY_ACCOUNT_CODE[expense.category] || '5105';
  const creditAcc = EXPENSE_PAYMENT_SOURCE_CREDIT_ACCOUNT[expense.paymentSource] || '1102';
  const vendorPart = expense.vendorName ? ` — ${expense.vendorName}` : '';
  const invPart = expense.invoiceNo ? ` (فاکتور ${expense.invoiceNo})` : '';

  const lines: FinanceJournalLine[] = [
    makeLine(
      1,
      debitAcc,
      amt,
      0,
      `${expense.title}${vendorPart}${invPart}`,
      expense.costCenter
    ),
    makeLine(
      2,
      creditAcc,
      0,
      amt,
      `پرداخت/تعهد از محل ${EXPENSE_PAYMENT_SOURCE_LABELS[expense.paymentSource]}${vendorPart}`,
      expense.costCenter
    ),
  ];

  const nowIso = new Date().toISOString();
  return {
    id: `jrn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    projectId: expense.projectId,
    voucherNumber,
    date: expense.expenseDate,
    description: `سند هزینه کارگاهی: ${expense.title} — ${projectTitle}`,
    status: 'DRAFT',
    sourceType: 'EXPENSE',
    sourceRefKey: `EXP:${expense.id}`,
    lines,
    totalDebit: amt,
    totalCredit: amt,
    createdBy: actorName,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
};

export interface TrialBalanceRow {
  accountCode: string;
  accountName: string;
  category: FinanceAccountCategory;
  normalSide: 'DEBIT' | 'CREDIT';
  totalDebit: number;
  totalCredit: number;
  balanceDebit: number;
  balanceCredit: number;
}

export const computeTrialBalance = (
  journals: FinanceJournalEntry[],
  postedOnly: boolean = false
): {
  rows: TrialBalanceRow[];
  sumDebit: number;
  sumCredit: number;
  sumBalDebit: number;
  sumBalCredit: number;
} => {
  const map = new Map<string, { debit: number; credit: number; name: string }>();

  for (const j of journals) {
    if (postedOnly && j.status !== 'POSTED') continue;
    for (const line of j.lines || []) {
      const code = String(line.accountCode || '').trim();
      if (!code) continue;
      const cur = map.get(code) || {
        debit: 0,
        credit: 0,
        name: ACCOUNTS_BY_CODE.get(code)?.name || line.accountName || code,
      };
      cur.debit += Math.max(0, Math.round(Number(line.debit || 0)));
      cur.credit += Math.max(0, Math.round(Number(line.credit || 0)));
      map.set(code, cur);
    }
  }

  const rows: TrialBalanceRow[] = Array.from(map.entries())
    .map(([code, val]) => {
      const meta = ACCOUNTS_BY_CODE.get(code);
      const diff = val.debit - val.credit;
      return {
        accountCode: code,
        accountName: meta?.name || val.name,
        category: meta?.category || 'ASSET',
        normalSide: meta?.normalSide || 'DEBIT',
        totalDebit: val.debit,
        totalCredit: val.credit,
        balanceDebit: diff > 0 ? diff : 0,
        balanceCredit: diff < 0 ? Math.abs(diff) : 0,
      };
    })
    .sort((a, b) => a.accountCode.localeCompare(b.accountCode));

  return {
    rows,
    sumDebit: rows.reduce((s, r) => s + r.totalDebit, 0),
    sumCredit: rows.reduce((s, r) => s + r.totalCredit, 0),
    sumBalDebit: rows.reduce((s, r) => s + r.balanceDebit, 0),
    sumBalCredit: rows.reduce((s, r) => s + r.balanceCredit, 0),
  };
};

export interface DailyReportCostSummary {
  laborCost: number;
  machineryCost: number;
  materialCost: number;
  totalDailyDirectCost: number;
  reportCountWithCosts: number;
}

export const extractDailyReportDirectCosts = (
  dailyReports: DailyReport[],
  allowedProjectIds: Set<string>
): DailyReportCostSummary => {
  let laborCost = 0;
  let machineryCost = 0;
  let materialCost = 0;
  let reportCountWithCosts = 0;

  for (const rep of dailyReports || []) {
    if (!rep || !allowedProjectIds.has(rep.projectId)) continue;
    let repHasCost = false;
    for (const l of rep.labor || []) {
      const c = Math.max(0, Math.round(Number(l?.dailyWageCost || 0) * Math.max(1, Number(l?.count || 1))));
      if (c > 0) {
        laborCost += c;
        repHasCost = true;
      }
    }
    for (const m of rep.machinery || []) {
      const c = Math.max(0, Math.round(Number(m?.dailyRentalCost || 0) * Math.max(1, Number(m?.count || 1))));
      if (c > 0) {
        machineryCost += c;
        repHasCost = true;
      }
    }
    for (const mat of rep.materials || []) {
      const c = Math.max(0, Math.round(Number(mat?.directCost || 0)));
      if (c > 0) {
        materialCost += c;
        repHasCost = true;
      }
    }
    if (repHasCost) reportCountWithCosts += 1;
  }

  return {
    laborCost,
    machineryCost,
    materialCost,
    totalDailyDirectCost: laborCost + machineryCost + materialCost,
    reportCountWithCosts,
  };
};

export interface ProjectProfitLossReport {
  projectId: string;
  projectTitle: string;
  currency: string;
  // Revenue
  statementRevenue: number;
  adjustmentRevenue: number;
  totalRevenue: number;
  // Costs by category
  costLabor: number;
  costMaterials: number;
  costMachinery: number;
  costSubcontractor: number;
  costSiteOverhead: number;
  totalDirectCost: number;
  grossProfit: number;
  grossMarginPct: number;
  // Financial & bank fees
  financialFees: number;
  netOperatingProfit: number;
  netMarginPct: number;
  // Cash Flow
  cashInBank: number;
  cashInTreasuryBills: number;
  cashInChequeOffset: number;
  totalCashInflow: number;
  cashOutExpensesPaid: number;
  cashOutTaxRemitted: number;
  totalCashOutflow: number;
  netCashFlow: number;
  // Working Capital
  openReceivablesFromEmployer: number;
  openPayablesCredit: number;
}

export const computeProjectFinancialReports = (params: {
  projects: Project[];
  statements: Statement[];
  cbsStatements: any[];
  adjustments: AdjustmentRecord[];
  expenses: FinanceExpenseRecord[];
  taxRecords: FinanceTaxClearanceRecord[];
}): {
  perProject: ProjectProfitLossReport[];
  totals: Omit<ProjectProfitLossReport, 'projectId' | 'projectTitle' | 'currency'>;
} => {
  const { projects, statements, cbsStatements, adjustments, expenses, taxRecords } = params;

  const perProject: ProjectProfitLossReport[] = projects.map((proj) => {
    const pid = proj.id;
    let statementRevenue = 0;
    let adjustmentRevenue = 0;
    let cashInBank = 0;
    let cashInTreasuryBills = 0;
    let cashInChequeOffset = 0;
    let openReceivablesFromEmployer = 0;

    const processPayments = (records: StatementPaymentRecord[] | undefined, fallbackPaid: number) => {
      if (Array.isArray(records) && records.length > 0) {
        for (const r of records) {
          const amt = Math.max(0, Math.round(Number(r.amount || 0)));
          if (r.method === 'TREASURY_BILL') cashInTreasuryBills += amt;
          else if (r.method === 'CHEQUE' || r.method === 'OFFSET') cashInChequeOffset += amt;
          else cashInBank += amt;
        }
      } else if (fallbackPaid > 0) {
        cashInBank += fallbackPaid;
      }
    };

    const normalizeStmtNumKey = (num: unknown): string => {
      const s = String(num ?? '')
        .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[^\d]/g, '');
      return s ? String(parseInt(s, 10)) : String(num ?? '').trim();
    };

    const seenStmtIds = new Set<string>();
    const seenStmtNums = new Set<string>();

    // Process native CBS statements first so immutable financialSnapshot & Cost-Plus fees take precedence over any mirrored entries in hamyar_statements
    for (const cbs of cbsStatements) {
      if (cbs.projectId !== pid || !isStatementEmployerApproved(cbs)) continue;
      if (cbs.id) seenStmtIds.add(String(cbs.id));
      const numKey = normalizeStmtNumKey(cbs.number);
      if (numKey) seenStmtNums.add(numKey);

      const snap = (cbs as any).financialSnapshot;
      const isCostPlusProj = proj.contractType === 'COST_PLUS';
      const snapGrossBase =
        snap && Number.isFinite(Number(snap.periodGrossAmount))
          ? Number(snap.periodGrossAmount)
          : snap && Number.isFinite(Number(snap.periodGross))
            ? Number(snap.periodGross)
            : undefined;
      const snapMgmtFee =
        isCostPlusProj && snap && Number.isFinite(Number(snap.managementFeeAmount))
          ? Number(snap.managementFeeAmount)
          : isCostPlusProj && Number.isFinite(Number((cbs as any).managementFeeAmount))
            ? Number((cbs as any).managementFeeAmount)
            : 0;
      const gross = Math.round(
        snapGrossBase !== undefined
          ? snapGrossBase + snapMgmtFee
          : Number(cbs.grossAmount ?? cbs.netAmount ?? 0) + snapMgmtFee
      );
      const netTarget = Math.round(
        Number(
          snap?.periodNetPayable ??
            cbs.netPayableAmount ??
            cbs.netAmount ??
            gross
        )
      );
      statementRevenue += gross;
      const paySum = computeStatementPaymentSummary(cbs, Math.max(0, netTarget));
      openReceivablesFromEmployer += netTarget < 0 ? netTarget : paySum.remainingPayable;
      processPayments(cbs.paymentRecords, paySum.paidAmount);
    }

    for (const s of statements) {
      if (s.projectId !== pid || !isStatementEmployerApproved(s)) continue;
      const numKey = normalizeStmtNumKey(s.number);
      if ((s.id && seenStmtIds.has(String(s.id))) || (numKey && seenStmtNums.has(numKey))) {
        continue;
      }
      const gross = Math.round(Number(s.financialSnapshot?.periodGross ?? s.periodAmount ?? 0));
      const netTarget = Math.round(Number(s.financialSnapshot?.periodNetPayable ?? s.netPayableAmount ?? gross));
      statementRevenue += gross;
      const paySum = computeStatementPaymentSummary(s, Math.max(0, netTarget));
      openReceivablesFromEmployer += netTarget < 0 ? netTarget : paySum.remainingPayable;
      processPayments(s.paymentRecords, paySum.paidAmount);
    }

    for (const adj of adjustments) {
      if (adj.projectId !== pid || !isAdjustmentRecordApproved(adj)) continue;
      const adjAmt = Math.round(resolveAdjustmentNetAmount(adj));
      adjustmentRevenue += adjAmt;
      const paySum = computeStatementPaymentSummary(adj as any, Math.max(0, adjAmt));
      openReceivablesFromEmployer += adjAmt < 0 ? adjAmt : paySum.remainingPayable;
      processPayments(adj.paymentRecords, paySum.paidAmount);
    }

    let costLabor = 0;
    let costMaterials = 0;
    let costMachinery = 0;
    let costSubcontractor = 0;
    let costSiteOverhead = 0;
    let financialFees = 0;
    let cashOutExpensesPaid = 0;
    let openPayablesCredit = 0;

    for (const exp of expenses) {
      if (exp.projectId !== pid) continue;
      const amt = Math.max(0, Math.round(Number(exp.amount || 0)));
      if (exp.category === 'LABOR') costLabor += amt;
      else if (exp.category === 'MATERIALS') costMaterials += amt;
      else if (exp.category === 'MACHINERY') costMachinery += amt;
      else if (exp.category === 'SUBCONTRACTOR') costSubcontractor += amt;
      else if (exp.category === 'BOND_BANK_FEE') financialFees += amt;
      else costSiteOverhead += amt;

      if (exp.status === 'PAID' || exp.paymentSource === 'PETTY_CASH' || exp.paymentSource === 'COMPANY_BANK') {
        if (exp.status !== 'DRAFT') {
          cashOutExpensesPaid += amt;
        }
      }
      if (exp.paymentSource === 'CREDIT_PAYABLE' && exp.status !== 'PAID') {
        openPayablesCredit += amt;
      }
    }

    let cashOutTaxRemitted = 0;
    for (const t of taxRecords) {
      if (t.projectId !== pid || t.status === 'PENDING') continue;
      cashOutTaxRemitted += Math.max(0, Math.round(Number(t.amount || 0)));
    }

    const totalRevenue = statementRevenue + adjustmentRevenue;
    const totalDirectCost =
      costLabor + costMaterials + costMachinery + costSubcontractor + costSiteOverhead;
    const grossProfit = totalRevenue - totalDirectCost;
    const grossMarginPct = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0;
    const netOperatingProfit = grossProfit - financialFees;
    const netMarginPct = totalRevenue > 0 ? (netOperatingProfit / totalRevenue) * 100 : 0;

    const totalCashInflow = cashInBank + cashInTreasuryBills + cashInChequeOffset;
    const totalCashOutflow = cashOutExpensesPaid + cashOutTaxRemitted;
    const netCashFlow = totalCashInflow - totalCashOutflow;

    return {
      projectId: pid,
      projectTitle: proj.title || 'پروژه',
      currency: proj.currency || 'ریال',
      statementRevenue,
      adjustmentRevenue,
      totalRevenue,
      costLabor,
      costMaterials,
      costMachinery,
      costSubcontractor,
      costSiteOverhead,
      totalDirectCost,
      grossProfit,
      grossMarginPct,
      financialFees,
      netOperatingProfit,
      netMarginPct,
      cashInBank,
      cashInTreasuryBills,
      cashInChequeOffset,
      totalCashInflow,
      cashOutExpensesPaid,
      cashOutTaxRemitted,
      totalCashOutflow,
      netCashFlow,
      openReceivablesFromEmployer,
      openPayablesCredit,
    };
  });

  const totals = perProject.reduce(
    (acc, r) => ({
      statementRevenue: acc.statementRevenue + r.statementRevenue,
      adjustmentRevenue: acc.adjustmentRevenue + r.adjustmentRevenue,
      totalRevenue: acc.totalRevenue + r.totalRevenue,
      costLabor: acc.costLabor + r.costLabor,
      costMaterials: acc.costMaterials + r.costMaterials,
      costMachinery: acc.costMachinery + r.costMachinery,
      costSubcontractor: acc.costSubcontractor + r.costSubcontractor,
      costSiteOverhead: acc.costSiteOverhead + r.costSiteOverhead,
      totalDirectCost: acc.totalDirectCost + r.totalDirectCost,
      grossProfit: acc.grossProfit + r.grossProfit,
      grossMarginPct: 0,
      financialFees: acc.financialFees + r.financialFees,
      netOperatingProfit: acc.netOperatingProfit + r.netOperatingProfit,
      netMarginPct: 0,
      cashInBank: acc.cashInBank + r.cashInBank,
      cashInTreasuryBills: acc.cashInTreasuryBills + r.cashInTreasuryBills,
      cashInChequeOffset: acc.cashInChequeOffset + r.cashInChequeOffset,
      totalCashInflow: acc.totalCashInflow + r.totalCashInflow,
      cashOutExpensesPaid: acc.cashOutExpensesPaid + r.cashOutExpensesPaid,
      cashOutTaxRemitted: acc.cashOutTaxRemitted + r.cashOutTaxRemitted,
      totalCashOutflow: acc.totalCashOutflow + r.totalCashOutflow,
      netCashFlow: acc.netCashFlow + r.netCashFlow,
      openReceivablesFromEmployer:
        acc.openReceivablesFromEmployer + r.openReceivablesFromEmployer,
      openPayablesCredit: acc.openPayablesCredit + r.openPayablesCredit,
    }),
    {
      statementRevenue: 0,
      adjustmentRevenue: 0,
      totalRevenue: 0,
      costLabor: 0,
      costMaterials: 0,
      costMachinery: 0,
      costSubcontractor: 0,
      costSiteOverhead: 0,
      totalDirectCost: 0,
      grossProfit: 0,
      grossMarginPct: 0,
      financialFees: 0,
      netOperatingProfit: 0,
      netMarginPct: 0,
      cashInBank: 0,
      cashInTreasuryBills: 0,
      cashInChequeOffset: 0,
      totalCashInflow: 0,
      cashOutExpensesPaid: 0,
      cashOutTaxRemitted: 0,
      totalCashOutflow: 0,
      netCashFlow: 0,
      openReceivablesFromEmployer: 0,
      openPayablesCredit: 0,
    }
  );

  totals.grossMarginPct =
    totals.totalRevenue > 0 ? (totals.grossProfit / totals.totalRevenue) * 100 : 0;
  totals.netMarginPct =
    totals.totalRevenue > 0 ? (totals.netOperatingProfit / totals.totalRevenue) * 100 : 0;

  return { perProject, totals };
};
