import {
  QCInspection,
  NonConformanceReport,
  QCLabTest,
  StandardQCChecklist,
  NCRDisposition,
  NCRStatus,
} from '../src/types/qc';
import { MrsRecord, WorkflowEvent, WorkflowStatus, WorkPermit } from '../types';
import { SystemUser } from '../systemAdminTypes';
import { getTodayShamsi } from '../utils/dateUtils';
import { DatabaseBackupService } from './databaseBackupService';
import { SystemAdminService } from './systemAdminService';
import { WorkflowService } from './workflowService';

export const QC_STORAGE_KEYS = {
  INSPECTIONS: 'hamyar_qc_inspections',
  NCRS: 'hamyar_qc_ncrs',
  LAB_TESTS: 'hamyar_qc_lab_tests',
  CHECKLISTS: 'hamyar_qc_checklists',
  MRS: 'hamyar_mrs',
} as const;

export type LabComplianceStatus = 'COMPLIANT' | 'NON_COMPLIANT' | 'CONDITIONAL' | 'PENDING';
export type QCContractType = 'FEHREST_BAHA' | 'CBS' | 'LUMP_SUM' | 'COST_PLUS';

export interface QCContractProfile {
  type: QCContractType;
  label: string;
  shortLabel: string;
  legalReference: string;
  wbsAnchorLabel: string;
  wbsAnchorPlaceholder: string;
  rfiGuidance: string;
  ncrGuidance: string;
  labGuidance: string;
  defaultBlocksPaymentOnNcr: boolean;
  defaultReimbursableInCostPlus: boolean;
}

export interface ContractualQcAnalytics {
  contractType: QCContractType;
  profile: QCContractProfile;
  totalRfis: number;
  approvedRfis: number;
  conditionalRfis: number;
  rejectedRfis: number;
  pendingRfis: number;
  ftrRate: number;
  openHoldPoints: QCInspection[];
  openNcrs: NonConformanceReport[];
  overdueNcrs: NonConformanceReport[];
  blockingNcrs: NonConformanceReport[];
  deductionNcrs: NonConformanceReport[];
  totalFinancialImpact: number;
  totalStoppageHours: number;
  totalLabCost: number;
  nonReimbursableReworkTotal: number;
  reimbursableReworkTotal: number;
  nonReimbursableNcrsCount: number;
  impactedWbsNodes: Array<{
    code: string;
    title: string;
    weightPercent: number;
    openNcrs: number;
    pendingHoldPoints: number;
    financialImpact: number;
    isBlocked: boolean;
  }>;
  boqAffectedCodes: string[];
  quarantinedMrsItems: Array<{
    mrsId: string;
    serialNumber: string;
    supplierName: string;
    itemId: string;
    materialName: string;
    quantity: number;
    unit: string;
    qcStatus: string;
    testSheetNo?: string;
  }>;
}

const NON_HANDOVER_QC_ACTIONS = new Set([
  'CREATE',
  'SAVE',
  'UPDATE',
  'EDIT',
  'MODIFY',
  'LAB_COMPLIANCE_UPDATE',
  'CHECKLIST_EVAL',
]);

function safeLoad<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function safeSave<T>(key: string, value: T, extraEvents: string[] = []): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    void DatabaseBackupService.flushPendingSync([key]);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('qc-updated', { detail: { key, timestamp: Date.now() } }));
      window.dispatchEvent(new Event('storage'));
      extraEvents.forEach((evName) => {
        window.dispatchEvent(new CustomEvent(evName, { detail: { key, timestamp: Date.now() } }));
      });
    }
  } catch (err) {
    console.error(`[QcService] Failed saving ${key}:`, err);
  }
}

export const QcService = {
  /**
   * Returns current Shamsi year as 4-digit Latin string (e.g. "1405").
   */
  getCurrentShamsiYear: (): string => {
    try {
      const today = getTodayShamsi(); // YYYY/MM/DD
      const yr = String(today || '').split('/')[0];
      if (/^\d{4}$/.test(yr)) return yr;
    } catch {
      // fallback below
    }
    return '1405';
  },

  /**
   * Returns today's Shamsi date YYYY/MM/DD (Latin digits for clean sorting/parsing).
   */
  getTodayShamsiDate: (): string => {
    try {
      return getTodayShamsi();
    } catch {
      return new Date().toLocaleDateString('fa-IR');
    }
  },

  /**
   * Normalizes legacy LabTestType typos such as leading whitespace (" CONCRETE_SLUMP").
   */
  normalizeLabTestType: (raw?: string): string => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return 'CONCRETE_COMPRESSIVE';
    if (trimmed === 'CONCRETE_SLUMP' || trimmed.includes('اسلامپ')) return 'CONCRETE_SLUMP';
    return trimmed;
  },

  /**
   * Normalizes legacy NCR disposition values (e.g. USE_AS_IS_WITH_DEDUCTION -> USE_AS_IS_DEDUCTION).
   */
  normalizeNcrDisposition: (raw?: string): NCRDisposition => {
    const val = String(raw || '').trim();
    if (val === 'USE_AS_IS_WITH_DEDUCTION' || val === 'USE_AS_IS_DEDUCTION') {
      return 'USE_AS_IS_DEDUCTION';
    }
    if (val === 'REPAIR' || val === 'REWORK' || val === 'RETURN_TO_VENDOR' || val === 'PENDING') {
      return val;
    }
    return 'PENDING';
  },

  /**
   * Sanitizes loaded NCRs: repairs invalid statuses and legacy disposition strings.
   */
  sanitizeNcrs: (list: NonConformanceReport[]): NonConformanceReport[] => {
    if (!Array.isArray(list)) return [];
    const validStatuses: NCRStatus[] = ['OPEN', 'CORRECTIVE_ACTION', 'VERIFICATION', 'CLOSED', 'REJECTED' as NCRStatus];
    return list.map((ncr) => ({
      ...ncr,
      status: validStatuses.includes(ncr.status) ? ncr.status : 'OPEN',
      disposition: QcService.normalizeNcrDisposition(ncr.disposition as any),
    }));
  },

  /**
   * Sanitizes loaded Lab Tests: fixes legacy testType typo and syncs isCompliant strictly with COMPLIANT.
   */
  sanitizeLabTests: (list: QCLabTest[]): QCLabTest[] => {
    if (!Array.isArray(list)) return [];
    return list.map((lab) => {
      const effective = QcService.getEffectiveLabCompliance(lab);
      return {
        ...lab,
        testType: QcService.normalizeLabTestType(lab.testType),
        complianceStatus: effective,
        isCompliant: effective === 'COMPLIANT',
      };
    });
  },

  /**
   * Computes next sequential RFI number: RFI-<SHAMSI_YEAR>-001
   */
  generateNextRfiNumber: (projectId: string, existing: QCInspection[]): string => {
    const year = QcService.getCurrentShamsiYear();
    const prefix = `RFI-${year}-`;
    let maxSeq = 0;
    const projectItems = existing.filter((i) => !projectId || String(i.projectId) === String(projectId));
    for (const item of projectItems) {
      const code = String(item.rfiNumber || '').trim();
      const match = code.match(/^RFI-(\d{4})-(\d+)$/i);
      if (match && match[1] === year) {
        const num = parseInt(match[2], 10);
        if (!Number.isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
    const existingSet = new Set(existing.map((i) => String(i.rfiNumber || '').trim().toUpperCase()));
    let next = maxSeq + 1;
    let candidate = `${prefix}${String(next).padStart(3, '0')}`;
    while (existingSet.has(candidate.toUpperCase())) {
      next += 1;
      candidate = `${prefix}${String(next).padStart(3, '0')}`;
    }
    return candidate;
  },

  /**
   * Computes next sequential NCR number: NCR-<SHAMSI_YEAR>-001
   */
  generateNextNcrNumber: (projectId: string, existing: NonConformanceReport[]): string => {
    const year = QcService.getCurrentShamsiYear();
    const prefix = `NCR-${year}-`;
    let maxSeq = 0;
    const projectItems = existing.filter((n) => !projectId || String(n.projectId) === String(projectId));
    for (const item of projectItems) {
      const code = String(item.ncrNumber || '').trim();
      const match = code.match(/^NCR-(\d{4})-(\d+)$/i);
      if (match && match[1] === year) {
        const num = parseInt(match[2], 10);
        if (!Number.isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
    const existingSet = new Set(existing.map((n) => String(n.ncrNumber || '').trim().toUpperCase()));
    let next = maxSeq + 1;
    let candidate = `${prefix}${String(next).padStart(3, '0')}`;
    while (existingSet.has(candidate.toUpperCase())) {
      next += 1;
      candidate = `${prefix}${String(next).padStart(3, '0')}`;
    }
    return candidate;
  },

  /**
   * Computes next sequential Lab Test Sheet number: LAB-<CODE>-<SHAMSI_YEAR>-001
   */
  generateNextLabTestNumber: (projectId: string, existing: QCLabTest[], testType?: string): string => {
    const year = QcService.getCurrentShamsiYear();
    const normType = QcService.normalizeLabTestType(testType).toUpperCase();
    let typeCode = 'C';
    if (normType.includes('SOIL') || normType.includes('خاک')) typeCode = 'S';
    else if (normType.includes('STEEL') || normType.includes('میلگرد') || normType.includes('کشش')) typeCode = 'R';
    else if (normType.includes('WELD') || normType.includes('جوش')) typeCode = 'W';
    else if (normType.includes('AGGREGATE') || normType.includes('مصالح') || normType.includes('دانه‌بندی')) typeCode = 'G';
    else if (normType.includes('ASPHALT') || normType.includes('آسفالت')) typeCode = 'A';

    const prefix = `LAB-${typeCode}-${year}-`;
    let maxSeq = 0;
    const projectItems = existing.filter((l) => !projectId || String(l.projectId) === String(projectId));
    for (const item of projectItems) {
      const code = String(item.testNumber || '').trim();
      const match = code.match(/^LAB-[A-Z]+-(\d{4})-(\d+)$/i);
      if (match && match[1] === year) {
        const num = parseInt(match[2], 10);
        if (!Number.isNaN(num) && num > maxSeq) maxSeq = num;
      }
    }
    const existingSet = new Set(existing.map((l) => String(l.testNumber || '').trim().toUpperCase()));
    let next = maxSeq + 1;
    let candidate = `${prefix}${String(next).padStart(3, '0')}`;
    while (existingSet.has(candidate.toUpperCase())) {
      next += 1;
      candidate = `${prefix}${String(next).padStart(3, '0')}`;
    }
    return candidate;
  },

  /**
   * Resolves effective compliance status (Employer > Consultant > complianceStatus > PENDING).
   */
  getEffectiveLabCompliance: (lab: QCLabTest): LabComplianceStatus => {
    if (lab.employerComplianceStatus && lab.employerComplianceStatus !== 'PENDING') {
      return lab.employerComplianceStatus;
    }
    if (lab.consultantComplianceStatus && lab.consultantComplianceStatus !== 'PENDING') {
      return lab.consultantComplianceStatus;
    }
    if (lab.complianceStatus && lab.complianceStatus !== 'PENDING') {
      return lab.complianceStatus;
    }
    if (
      (!lab.employerComplianceStatus || lab.employerComplianceStatus === 'PENDING') &&
      (!lab.consultantComplianceStatus || lab.consultantComplianceStatus === 'PENDING') &&
      (!lab.complianceStatus || lab.complianceStatus === 'PENDING')
    ) {
      return 'PENDING';
    }
    if (lab.isCompliant === true) return 'COMPLIANT';
    if (lab.isCompliant === false) return 'NON_COMPLIANT';
    return 'PENDING';
  },

  /**
   * Calculates accurate Lab Pass Rate: strictly COMPLIANT tests out of evaluated tests
   * (CONDITIONAL is tracked separately and NEVER inflates the full-pass rate).
   */
  calculateLabComplianceStats: (labs: QCLabTest[]) => {
    let passed = 0;
    let conditional = 0;
    let failed = 0;
    let pending = 0;

    for (const lab of labs) {
      const eff = QcService.getEffectiveLabCompliance(lab);
      if (eff === 'COMPLIANT') passed += 1;
      else if (eff === 'CONDITIONAL') conditional += 1;
      else if (eff === 'NON_COMPLIANT') failed += 1;
      else pending += 1;
    }

    const evaluated = passed + conditional + failed;
    const passRate = evaluated > 0 ? Math.round((passed / evaluated) * 100) : labs.length === 0 ? 100 : 0;

    return {
      total: labs.length,
      passed,
      conditional,
      failed,
      pending,
      evaluated,
      passRate,
    };
  },

  /**
   * Strict sender lockout for QC documents (RFI, NCR, Lab Test).
   * Once a user submits/forwards/returns/hands-off a QC document, they lose edit/delete/action/evaluation
   * access and ONLY see History & Print Preview until the document returns to them.
   */
  isQcDocLockedForSender: (
    item: QCInspection | NonConformanceReport | QCLabTest | null | undefined,
    user: SystemUser | null | undefined
  ): boolean => {
    if (!item || !user) return false;
    if (user.role === 'SYSTEM_ADMIN') return false;

    // Delegate to WorkflowService's proven sender lock logic first, plus handle QC-specific non-handover events
    const history: WorkflowEvent[] = Array.isArray(item.workflowHistory) ? item.workflowHistory : [];
    if (history.length === 0) return false;

    const isSendOrHandoverEvent = (ev: any): boolean => {
      if (!ev || !ev.action) return false;
      const act = String(ev.action);
      if (NON_HANDOVER_QC_ACTIONS.has(act) || act === 'UNFREEZE_BY_VARIATION') return false;
      if (
        act === 'APPROVE' &&
        !ev.assigneeUserId &&
        (ev.toStatus === WorkflowStatus.APPROVED_INTERNAL ||
          ev.toStatus === WorkflowStatus.APPROVED_BY_CONSULTANT)
      ) {
        return false;
      }
      return true;
    };

    const indexed = history
      .map((ev, idx) => ({ ev, idx, ts: Number((ev as any)?.timestamp || 0) }))
      .filter((x) => x.ev && (x.ev as any).action)
      .sort((a, b) => (a.ts !== b.ts ? a.ts - b.ts : a.idx - b.idx));

    let myLastSendPos = -1;
    for (let i = 0; i < indexed.length; i++) {
      const ev: any = indexed[i].ev;
      if (ev.actorUserId === user.id && isSendOrHandoverEvent(ev)) {
        myLastSendPos = i;
      }
    }

    if (myLastSendPos === -1) return false;

    let lastHandoverPos = -1;
    let lastHandoverEv: any = null;
    for (let i = 0; i < indexed.length; i++) {
      const ev: any = indexed[i].ev;
      if (isSendOrHandoverEvent(ev) || ev.action === 'UNFREEZE_BY_VARIATION') {
        lastHandoverPos = i;
        lastHandoverEv = ev;
      }
    }

    if (lastHandoverPos <= myLastSendPos || !lastHandoverEv) {
      return true;
    }

    if (lastHandoverEv.action === 'UNFREEZE_BY_VARIATION' && lastHandoverEv.actorUserId === user.id) {
      return false;
    }

    if (lastHandoverEv.actorUserId === user.id) {
      return true;
    }

    if (item.isFinalFrozen) {
      return true;
    }

    const itemCurrentOrgId = item.currentOrgId || item.ownerOrgId;
    if (itemCurrentOrgId && user.orgId && itemCurrentOrgId !== user.orgId) {
      return true;
    }

    const assigneeIds = String(item.assigneeId || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (assigneeIds.length > 0) {
      return !assigneeIds.includes(user.id);
    }

    const isReturnAction =
      lastHandoverEv.action === 'RETURN_TO_CONTRACTOR' ||
      lastHandoverEv.action === 'RETURN_TO_CONSULTANT' ||
      lastHandoverEv.action === 'REJECT';

    if (isReturnAction) {
      const isCreator = item.createdById === user.id;
      const isManagerOrPM =
        user.role === 'ORG_ADMIN' ||
        user.role === 'ORG_MANAGER' ||
        (user.jobTitle || '').includes('مدیر پروژه') ||
        (user.jobLevel || '').includes('مدیر پروژه') ||
        (user.jobTitle || '').includes('سرپرست کارگاه') ||
        (user.jobLevel || '').includes('سرپرست کارگاه');
      if (isCreator || isManagerOrPM) {
        return false;
      }
    }

    return WorkflowService.isWorkPermitLockedForSender(item as any, user);
  },

  /**
   * Persist QC collections with instant backup sync flush and cross-module events.
   */
  saveInspections: (items: QCInspection[]): void => {
    safeSave(QC_STORAGE_KEYS.INSPECTIONS, items);
  },

  saveNcrs: (items: NonConformanceReport[]): void => {
    safeSave(QC_STORAGE_KEYS.NCRS, items);
  },

  saveLabTests: (items: QCLabTest[]): void => {
    safeSave(QC_STORAGE_KEYS.LAB_TESTS, items);
  },

  saveStandardChecklists: (items: StandardQCChecklist[]): void => {
    safeSave(QC_STORAGE_KEYS.CHECKLISTS, items);
  },

  /**
   * Reads fresh MRS records from storage (never overwrites MRS on mount).
   */
  loadFreshMrsRecords: (): MrsRecord[] => {
    const loaded = safeLoad<MrsRecord[]>(QC_STORAGE_KEYS.MRS, []);
    return Array.isArray(loaded) ? loaded : [];
  },

  /**
   * Updates QC status & testSheetNo for ONE specific item inside an MRS shipment,
   * reading fresh storage first to prevent clobbering concurrent Technical Office edits.
   */
  updateMrsItemQcStatus: (
    mrsId: string,
    itemId: string,
    newQcStatus: 'APPROVED' | 'CONDITIONAL' | 'REJECTED' | 'PENDING_LAB',
    testSheetNo?: string
  ): MrsRecord[] => {
    const freshMrs = QcService.loadFreshMrsRecords();
    const updated = freshMrs.map((rec) => {
      if (rec.id !== mrsId) return rec;
      return {
        ...rec,
        items: (rec.items || []).map((it) =>
          it.id === itemId
            ? {
                ...it,
                qcStatus: newQcStatus,
                testSheetNo: testSheetNo !== undefined ? testSheetNo : it.testSheetNo,
              }
            : it
        ),
      };
    });
    safeSave(QC_STORAGE_KEYS.MRS, updated, ['materials-updated', 'hamyar-materials-extra-updated']);
    return updated;
  },

  /**
   * Syncs a saved/updated Lab Test to the targeted MRS item (or all items only if explicitly requested or single-item MRS).
   */
  syncLabTestToMrs: (params: {
    projectId: string;
    mrsSerial?: string;
    mrsItemId?: string;
    complianceStatus: LabComplianceStatus;
    testNumber: string;
  }): MrsRecord[] | null => {
    const { projectId, mrsSerial, mrsItemId, complianceStatus, testNumber } = params;
    if (!mrsSerial) return null;

    const freshMrs = QcService.loadFreshMrsRecords();
    let changed = false;

    const mappedQcStatus: 'APPROVED' | 'CONDITIONAL' | 'REJECTED' | 'PENDING_LAB' =
      complianceStatus === 'COMPLIANT'
        ? 'APPROVED'
        : complianceStatus === 'CONDITIONAL'
        ? 'CONDITIONAL'
        : complianceStatus === 'NON_COMPLIANT'
        ? 'REJECTED'
        : 'PENDING_LAB';

    const updated = freshMrs.map((mrs) => {
      if (mrs.serialNumber !== mrsSerial || String(mrs.projectId) !== String(projectId)) return mrs;
      const items = Array.isArray(mrs.items) ? mrs.items : [];
      if (items.length === 0) return mrs;

      const applyToAll = mrsItemId === '__ALL__' || (!mrsItemId && items.length === 1);
      const nextItems = items.map((it) => {
        const shouldUpdate = applyToAll || (mrsItemId && it.id === mrsItemId);
        if (!shouldUpdate) return it;
        changed = true;
        return {
          ...it,
          testSheetNo: testNumber || it.testSheetNo,
          qcStatus: mappedQcStatus !== 'PENDING_LAB' ? mappedQcStatus : it.qcStatus || 'PENDING_LAB',
        };
      });

      return { ...mrs, items: nextItems };
    });

    if (!changed) return freshMrs;

    safeSave(QC_STORAGE_KEYS.MRS, updated, ['materials-updated', 'hamyar-materials-extra-updated']);
    return updated;
  },

  /**
   * Checks cross-record dependencies before allowing deletion.
   */
  checkDeletionDependencies: (params: {
    type: 'rfi' | 'ncr' | 'lab' | 'standard';
    id: string;
    inspections: QCInspection[];
    ncrs: NonConformanceReport[];
    labTests: QCLabTest[];
    permits: WorkPermit[];
    isSystemAdmin?: boolean;
  }): { allowed: boolean; reason?: string } => {
    const { type, id, inspections, ncrs, labTests, isSystemAdmin } = params;
    if (isSystemAdmin) return { allowed: true };

    if (type === 'rfi') {
      const target = inspections.find((i) => i.id === id);
      if (!target) return { allowed: true };
      const linkedNcrs = ncrs.filter(
        (n) =>
          String(n.projectId) === String(target.projectId) &&
          n.sourceRfiNumber &&
          n.sourceRfiNumber.trim().toLowerCase() === target.rfiNumber.trim().toLowerCase()
      );
      if (linkedNcrs.length > 0) {
        const codes = linkedNcrs.map((n) => n.ncrNumber).join('، ');
        return {
          allowed: false,
          reason: `امکان حذف RFI شماره ${target.rfiNumber} وجود ندارد؛ زیرا به گزارش عدم انطباق (${codes}) متصل است.`,
        };
      }
      const linkedLabs = labTests.filter(
        (l) =>
          String(l.projectId) === String(target.projectId) &&
          l.linkedRfiNumber &&
          l.linkedRfiNumber.trim().toLowerCase() === target.rfiNumber.trim().toLowerCase()
      );
      if (linkedLabs.length > 0) {
        const codes = linkedLabs.map((l) => l.testNumber).join('، ');
        return {
          allowed: false,
          reason: `امکان حذف RFI شماره ${target.rfiNumber} وجود ندارد؛ زیرا به شیت آزمایشگاه (${codes}) متصل است.`,
        };
      }
    }

    if (type === 'lab') {
      const target = labTests.find((l) => l.id === id);
      if (!target) return { allowed: true };
      const linkedNcrs = ncrs.filter(
        (n) =>
          String(n.projectId) === String(target.projectId) &&
          n.sourceLabTestNumber &&
          n.sourceLabTestNumber.trim().toLowerCase() === target.testNumber.trim().toLowerCase()
      );
      if (linkedNcrs.length > 0) {
        const codes = linkedNcrs.map((n) => n.ncrNumber).join('، ');
        return {
          allowed: false,
          reason: `امکان حذف شیت آزمایش ${target.testNumber} وجود ندارد؛ زیرا منشأ گزارش عدم انطباق (${codes}) است.`,
        };
      }
    }

    return { allowed: true };
  },

  /**
   * Normalizes a project's contractType into one of the 4 standard contract models.
   */
  normalizeContractType: (raw?: string): QCContractType => {
    const val = String(raw || '').toUpperCase().trim();
    if (val === 'CBS' || val.includes('ساختار شکست')) return 'CBS';
    if (val === 'LUMP_SUM' || val.includes('سرجمع') || val.includes('EPC')) return 'LUMP_SUM';
    if (val === 'COST_PLUS' || val.includes('مدیریت پیمان')) return 'COST_PLUS';
    return 'FEHREST_BAHA';
  },

  /**
   * Returns complete legal, technical, and UI guidance tailored to each of the 4 contract types.
   */
  getContractProfile: (contractType: QCContractType): QCContractProfile => {
    switch (contractType) {
      case 'CBS':
        return {
          type: 'CBS',
          label: 'ساختار شکست کار / هزینه (CBS / EPC)',
          shortLabel: 'ساختار شکست (CBS)',
          legalReference: 'ضوابط پیمان‌های ساختار شکست و مهندسی-ساخت (نشریه ۵۴۹۰ / ۵۵)',
          wbsAnchorLabel: 'گره ساختار شکست کار/هزینه (CBS / WBS):',
          wbsAnchorPlaceholder: 'انتخاب گره CBS / WBS...',
          rfiGuidance:
            'در پیمان ساختار شکست (CBS): اتصال درخواست بازرسی به گره WBS/CBS و تایید نقاط توقف (Hold Point) پیش‌نیاز پذیرش پیشرفت وزنی در صورت‌وضعیت و کنترل پروژه است.',
          ncrGuidance:
            'در پیمان ساختار شکست (CBS): وجود NCR باز بحرانی/شدید روی یک گره WBS/CBS مانع پذیرش کامل درصد پیشرفت وزنی آن گره تا زمان رفع نقص و تایید مجدد خواهد بود.',
          labGuidance:
            'نتایج آزمایش‌های کارگاهی به گره ساختار شکست و محموله مصالح متصل شده و مبنای تایید فنی بسته کاری است.',
          defaultBlocksPaymentOnNcr: true,
          defaultReimbursableInCostPlus: false,
        };
      case 'LUMP_SUM':
        return {
          type: 'LUMP_SUM',
          label: 'سرجمع / مایلستونی (Lump-Sum)',
          shortLabel: 'سرجمع (Lump-Sum)',
          legalReference: 'بخشنامه ۱۰۰/۶۴۰۵ پیمان‌های سرجمع (پرداخت مبتنی بر تحقق مایلستون)',
          wbsAnchorLabel: 'کد مرحله پرداخت / مایلستون (Milestone):',
          wbsAnchorPlaceholder: 'انتخاب مرحله/مایلستون...',
          rfiGuidance:
            'در پیمان سرجمع: آزادسازی پرداخت هر مایلستون بدون ریزمتره، مستلزم تایید تمامی RFIهای نقطه توقف (Hold Point) و ثبت شرط تحقق مایلستون است.',
          ncrGuidance:
            'در پیمان سرجمع: به صورت پیش‌فرض هر NCR باز می‌تواند پرداخت مایلستون مرتبط را مسدود کند تا پس از اصلاح مهندسی یا کسر بهای توافقی مختومه شود.',
          labGuidance:
            'گزارش‌های انطباق آزمایشگاهی پیوست اجباری بسته تحویل مایلستون (Milestone Handover Dossier) محسوب می‌شوند.',
          defaultBlocksPaymentOnNcr: true,
          defaultReimbursableInCostPlus: false,
        };
      case 'COST_PLUS':
        return {
          type: 'COST_PLUS',
          label: 'مدیریت پیمان (Cost-Plus)',
          shortLabel: 'مدیریت پیمان (Cost-Plus)',
          legalReference: 'ضوابط پیمان‌های مدیریت پیمان و امانی (تفکیک هزینه‌های قابل استرداد و قصور)',
          wbsAnchorLabel: 'مرکز هزینه / سرفصل بودجه (Cost Center):',
          wbsAnchorPlaceholder: 'انتخاب مرکز هزینه...',
          rfiGuidance:
            'در مدیریت پیمان: کنترل کیفیت پیش از اجرا و اتصال به مجوز کار و مصالح (MRS) جهت جلوگیری از دوباره‌کاری غیرقابل استرداد و تایید اسناد مثبته ضروری است.',
          ncrGuidance:
            'در مدیریت پیمان: هزینه‌های دوباره‌کاری ناشی از قصور پیمانکار «غیرقابل استرداد» بوده و از پایه محاسبه حق‌الزحمه مدیریت پیمان کسر می‌گردد (مگر دستور تغییر کارفرما باشد).',
          labGuidance:
            'در مدیریت پیمان: ثبت مبلغ هزینه آزمایشگاه (ریال) و اتصال به مرکز هزینه جهت محاسبه هزینه‌های مستقیم کارگاه در صورت‌وضعیت الزامی است.',
          defaultBlocksPaymentOnNcr: false,
          defaultReimbursableInCostPlus: false,
        };
      case 'FEHREST_BAHA':
      default:
        return {
          type: 'FEHREST_BAHA',
          label: 'فهرست‌بهایی (Unit Price / BOQ)',
          shortLabel: 'فهرست‌بهایی (BOQ)',
          legalReference: 'شرایط عمومی پیمان (نشریه ۴۳۱۱ - مواد ۳۲ و ۳۳) و مشخصات فنی نشریه ۵۵',
          wbsAnchorLabel: 'کد فعالیت زمان‌بندی (WBS):',
          wbsAnchorPlaceholder: 'انتخاب کد فعالیت WBS...',
          rfiGuidance:
            'در پیمان فهرست‌بها: ثبت ردیف فهرست‌بها (BOQ)، مقدار بازرسی‌شده و اتصال به صورتجلسه کارکرد، مبنای پذیرش احجام ریزمتره در دفتر فنی است.',
          ncrGuidance:
            'در پیمان فهرست‌بها: بر اساس ماده ۳۲ شرایط عمومی پیمان، کار معیوب یا به هزینه پیمانکار تخریب/اصلاح می‌شود یا در صورت تایید فنی با «درصد کسر بها» روی ردیف BOQ در صورت‌وضعیت اعمال می‌گردد.',
          labGuidance:
            'اتصال شیت آزمایش به ردیف فهرست‌بها و سریال مصالح (MRS) مستندات لازم برای تایید کارکرد ردیف‌های سازه‌ای را تکمیل می‌کند.',
          defaultBlocksPaymentOnNcr: false,
          defaultReimbursableInCostPlus: false,
        };
    }
  },

  /**
   * Normalizes Persian/Arabic digits in a Shamsi YYYY/MM/DD date to comparable YYYY/MM/DD Latin string.
   */
  normalizeShamsiComparable: (dateStr?: string): string => {
    if (!dateStr) return '';
    const mapDigits = String(dateStr)
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/-/g, '/')
      .trim();
    const parts = mapDigits.split('/');
    if (parts.length !== 3) return '';
    const y = parts[0].padStart(4, '0');
    const m = parts[1].padStart(2, '0');
    const d = parts[2].padStart(2, '0');
    if (!/^\d{4}$/.test(y) || !/^\d{2}$/.test(m) || !/^\d{2}$/.test(d)) return '';
    return `${y}/${m}/${d}`;
  },

  /**
   * Returns true if an RFI has achieved approved/passed state.
   */
  isRfiApproved: (insp: Partial<QCInspection> | any): boolean => {
    if (!insp) return false;
    const st = String(insp.status || '').toUpperCase();
    const wf = String(insp.workflowStatus || '').toUpperCase();
    return (
      st === 'APPROVED' ||
      st === 'PASSED' ||
      wf === 'APPROVED_BY_EMPLOYER' ||
      wf === 'APPROVED_FINAL' ||
      Boolean(insp.isFinalFrozen)
    );
  },

  /**
   * Returns true if an NCR is still open/unresolved.
   */
  isNcrOpen: (ncr: Partial<NonConformanceReport> | any): boolean => {
    if (!ncr) return false;
    const st = String(ncr.status || '').toUpperCase();
    const wf = String(ncr.workflowStatus || '').toUpperCase();
    return (
      st !== 'CLOSED' &&
      st !== 'VERIFIED' &&
      st !== 'RESOLVED' &&
      wf !== 'APPROVED_BY_EMPLOYER' &&
      wf !== 'APPROVED_FINAL' &&
      !ncr.isFinalFrozen
    );
  },

  /**
   * Checks whether an open NCR has exceeded its Shamsi deadlineDate.
   */
  isNcrOverdue: (ncr: Partial<NonConformanceReport>, todayShamsi?: string): boolean => {
    if (!ncr || !QcService.isNcrOpen(ncr)) return false;
    const deadline = QcService.normalizeShamsiComparable(ncr.deadlineDate);
    if (!deadline) return false;
    const today = QcService.normalizeShamsiComparable(todayShamsi || QcService.getTodayShamsiDate());
    if (!today) return false;
    return deadline < today;
  },

  /**
   * Computes comprehensive 4-contract-type QC analytics & cross-module blockers for a project.
   */
  computeContractualQcAnalytics: (params: {
    contractType: QCContractType;
    inspections: QCInspection[];
    ncrs: NonConformanceReport[];
    labTests: QCLabTest[];
    mrsRecords: MrsRecord[];
    wbsOptions?: Array<{ code: string; title: string; weightPercent?: number }>;
  }): ContractualQcAnalytics => {
    const { contractType, inspections, ncrs, labTests, mrsRecords, wbsOptions = [] } = params;
    const profile = QcService.getContractProfile(contractType);
    const today = QcService.getTodayShamsiDate();

    let approvedRfis = 0;
    let conditionalRfis = 0;
    let rejectedRfis = 0;
    let pendingRfis = 0;
    let firstTimeRightCount = 0;

    for (const insp of inspections) {
      const st = String(insp.status || '').toUpperCase();
      if (QcService.isRfiApproved(insp)) {
        approvedRfis += 1;
        const hasFailedCheck = Array.isArray(insp.checklists) && insp.checklists.some((c) => c.status === 'FAILED' || c.status === 'REJECTED');
        const wasReturned = Array.isArray(insp.workflowHistory) && insp.workflowHistory.some((h) => h.action === 'REJECT' || h.action === 'RETURN_TO_CONTRACTOR');
        if (!hasFailedCheck && !wasReturned) firstTimeRightCount += 1;
      } else if (st === 'CONDITIONAL') {
        conditionalRfis += 1;
      } else if (st === 'REJECTED' || st === 'FAILED') {
        rejectedRfis += 1;
      } else {
        pendingRfis += 1;
      }
    }

    const evaluatedRfis = approvedRfis + conditionalRfis + rejectedRfis;
    const ftrRate = evaluatedRfis > 0 ? Math.round((firstTimeRightCount / evaluatedRfis) * 100) : inspections.length === 0 ? 100 : 0;

    const openHoldPoints = inspections.filter(
      (i) => (i.itpPointType === 'HOLD' || (i as any).inspectionPointType === 'HOLD_POINT') && !QcService.isRfiApproved(i)
    );

    const openNcrs = ncrs.filter((n) => QcService.isNcrOpen(n));
    const overdueNcrs = openNcrs.filter((n) => QcService.isNcrOverdue(n, today));
    const blockingNcrs = openNcrs.filter(
      (n) => Boolean(n.blocksMilestonePayment) || n.severity === 'CRITICAL' || n.severity === 'HIGH'
    );
    const deductionNcrs = ncrs.filter(
      (n) =>
        QcService.normalizeNcrDisposition(n.disposition as any) === 'USE_AS_IS_DEDUCTION' ||
        Number(n.deductionPercent || 0) > 0 ||
        Number(n.financialImpactAmount || 0) > 0
    );

    const totalFinancialImpact = ncrs.reduce((sum, n) => sum + Number(n.financialImpactAmount || 0), 0);
    const totalStoppageHours = ncrs.reduce((sum, n) => sum + Number(n.stoppageHours || 0), 0);
    const totalLabCost = labTests.reduce((sum, l) => sum + Number(l.labCostAmount || 0), 0);

    let nonReimbursableReworkTotal = 0;
    let reimbursableReworkTotal = 0;
    let nonReimbursableNcrsCount = 0;
    for (const n of ncrs) {
      const amt = Number(n.financialImpactAmount || 0);
      if (n.isReimbursableInCostPlus) {
        reimbursableReworkTotal += amt;
      } else {
        nonReimbursableReworkTotal += amt;
        if (amt > 0 || QcService.isNcrOpen(n)) nonReimbursableNcrsCount += 1;
      }
    }

    // Group WBS/CBS/Milestone impact
    const wbsMap = new Map<string, { code: string; title: string; weightPercent: number; openNcrs: number; pendingHoldPoints: number; financialImpact: number; isBlocked: boolean }>();
    const ensureNode = (code: string, fallbackTitle?: string) => {
      const normCode = String(code || '').trim();
      if (!normCode) return null;
      if (!wbsMap.has(normCode)) {
        const meta = wbsOptions.find((w) => String(w.code || '').trim().toLowerCase() === normCode.toLowerCase());
        wbsMap.set(normCode, {
          code: normCode,
          title: meta?.title || fallbackTitle || normCode,
          weightPercent: Number(meta?.weightPercent || 0),
          openNcrs: 0,
          pendingHoldPoints: 0,
          financialImpact: 0,
          isBlocked: false,
        });
      }
      return wbsMap.get(normCode)!;
    };

    for (const n of openNcrs) {
      if (n.wbsCode) {
        const entry = ensureNode(n.wbsCode, n.wbsTitle);
        if (entry) {
          entry.openNcrs += 1;
          entry.financialImpact += Number(n.financialImpactAmount || 0);
          if (n.blocksMilestonePayment || n.severity === 'CRITICAL' || n.severity === 'HIGH') {
            entry.isBlocked = true;
          }
        }
      }
    }
    for (const hp of openHoldPoints) {
      if (hp.wbsCode) {
        const entry = ensureNode(hp.wbsCode, hp.wbsTitle || hp.milestoneCondition);
        if (entry) {
          entry.pendingHoldPoints += 1;
          entry.isBlocked = true;
        }
      }
    }

    const boqSet = new Set<string>();
    for (const n of openNcrs) {
      if (n.boqItemCode && n.boqItemCode.trim()) boqSet.add(n.boqItemCode.trim());
    }
    for (const n of deductionNcrs) {
      if (n.boqItemCode && n.boqItemCode.trim()) boqSet.add(n.boqItemCode.trim());
    }
    for (const i of inspections) {
      if (i.boqItemCode && (i.status === 'CONDITIONAL' || i.status === 'REJECTED' || Number(i.deductionPercent || 0) > 0)) {
        boqSet.add(i.boqItemCode.trim());
      }
    }

    const quarantinedMrsItems: ContractualQcAnalytics['quarantinedMrsItems'] = [];
    for (const mrs of mrsRecords) {
      for (const item of mrs.items || []) {
        const st = item.qcStatus || 'PENDING_LAB';
        if (st === 'REJECTED' || st === 'PENDING_LAB') {
          quarantinedMrsItems.push({
            mrsId: mrs.id,
            serialNumber: mrs.serialNumber,
            supplierName: mrs.supplierName || item.supplier || '---',
            itemId: item.id,
            materialName: item.materialName,
            quantity: item.quantity,
            unit: item.unit,
            qcStatus: st,
            testSheetNo: item.testSheetNo,
          });
        }
      }
    }

    return {
      contractType,
      profile,
      totalRfis: inspections.length,
      approvedRfis,
      conditionalRfis,
      rejectedRfis,
      pendingRfis,
      ftrRate,
      openHoldPoints,
      openNcrs,
      overdueNcrs,
      blockingNcrs,
      deductionNcrs,
      totalFinancialImpact,
      totalStoppageHours,
      totalLabCost,
      nonReimbursableReworkTotal,
      reimbursableReworkTotal,
      nonReimbursableNcrsCount,
      impactedWbsNodes: Array.from(wbsMap.values()).sort((a, b) => (b.openNcrs + b.pendingHoldPoints) - (a.openNcrs + a.pendingHoldPoints)),
      boqAffectedCodes: Array.from(boqSet),
      quarantinedMrsItems,
    };
  },

  /**
   * Writes a standardized audit log entry for QC operations.
   */
  logAudit: (userId: string | undefined, action: string, details: string): void => {
    try {
      SystemAdminService.addAuditLog({
        user: userId || 'admin',
        action,
        details,
        source: 'مدیریت و کنترل کیفیت (QC / QA)',
        sourceType: 'QUALITY_CONTROL',
      });
    } catch (err) {
      console.error('[QcService] Audit log failed:', err);
    }
  },
};
