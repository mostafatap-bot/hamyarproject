import { ApprovalDetail, Project, WorkPermit } from '../types';
import { WorkflowService } from './workflowService';
import {
  OfficialEstimateReportParts,
  OfficialPrintOrientation,
  OfficialSignatoryBox,
  assembleOfficialReportParts,
  escapeHtml,
  formatFaNumber,
  resolveAggregatedSignatories,
} from './officialReportTemplate';

export type WorkPermitReportKind =
  | 'SINGLE_PERMIT'
  | 'SUMMARY_ALL'
  | 'RISK_SIMOPS_HSE'
  | 'DISCIPLINE_MATRIX'
  | 'WBS_CLOSEOUT';

export type WorkPermitScopeMode = 'ALL_PROJECT' | 'ACTIVE_FILTERS';
export type WorkPermitWorkflowFilter = 'ALL' | 'APPROVED_ONLY' | 'PENDING_ONLY' | 'REJECTED_ONLY';

export interface WorkPermitPrintDisciplineInfo {
  key: string;
  short: string;
  label: string;
  engRole: string;
}

export interface WorkPermitPrintEnrichedItem {
  permit: WorkPermit;
  catLabel: string;
  catShortLabel: string;
  catEnLabel: string;
  effectiveValidity: string;
  validityLabel: string;
  isActiveToday: boolean;
  hseStatus: string;
  hseLabel: string;
  hsePermitNumber?: string;
  prerequisiteNumber?: string;
  prerequisiteCleared?: boolean;
  prerequisiteReason?: string;
  contractorApprovedCount?: number;
  consultantApprovedCount?: number;
  simopsConflictsCount: number;
  simopsConflictNumbers: string[];
  relatedNcrsCount: number;
  relatedNcrNumbers: string[];
  failedChecklistCount: number;
  passedChecklistCount: number;
  checklistTotal: number;
  reqDiscs: string[];
  needsMyAction: boolean;
  hasAttentionIssue: boolean;
}

export interface WorkPermitWorkspaceInput {
  project: Project | undefined;
  enrichedPermits: WorkPermitPrintEnrichedItem[];
  filteredEnrichedPermits: WorkPermitPrintEnrichedItem[];
  disciplines: WorkPermitPrintDisciplineInfo[];
  wbsNodes: any[];
}

export interface WorkPermitsReportConfig {
  kind: WorkPermitReportKind;
  orientation: OfficialPrintOrientation;
  selectedPermitId: string;
  scopeMode: WorkPermitScopeMode;
  workflowFilter: WorkPermitWorkflowFilter;
  includeChecklist: boolean;
  includeDisciplineMatrix: boolean;
  includeTechnicalSpecs: boolean;
  includeCloseOut: boolean;
  includeDigitalSignatures: boolean;
  activeFiltersSummary?: string;
}

export interface ComputedWorkPermitCategoryStat {
  catLabel: string;
  totalCount: number;
  activeTodayCount: number;
  finalizedCount: number;
  closedCount: number;
  readyForMetreCount: number;
}

export interface ComputedWorkPermitWorkspace {
  input: WorkPermitWorkspaceInput;
  targetItem: WorkPermitPrintEnrichedItem | null;
  scopedItems: WorkPermitPrintEnrichedItem[];
  riskItems: WorkPermitPrintEnrichedItem[];
  categoryStats: ComputedWorkPermitCategoryStat[];
  closedOutItems: WorkPermitPrintEnrichedItem[];
  summaryStats: {
    total: number;
    activeToday: number;
    finalized: number;
    hseCleared: number;
    attentionCount: number;
    prereqBlockedCount: number;
    suspendedOrExpiredCount: number;
    closedCount: number;
    readyForMetreCount: number;
  };
  signatories: OfficialSignatoryBox[];
}

const RISK_META: Record<string, { label: string; style: string }> = {
  LOW: { label: 'ریسک کم', style: 'background:#ecfdf5;border-color:#10b981;color:#065f46;' },
  MEDIUM: { label: 'ریسک متوسط', style: 'background:#fffbeb;border-color:#f59e0b;color:#92400e;' },
  HIGH: { label: 'حساس / ریسک بالا', style: 'background:#fff7ed;border-color:#ea580c;color:#9a3412;' },
  CRITICAL: { label: 'حیاتی / Hold Point', style: 'background:#fef2f2;border-color:#dc2626;color:#991b1b;' },
};

const getContractScopeLabel = (project?: Project): string => {
  const ct = String(project?.contractType || '').trim().toUpperCase();
  if (ct === 'LUMP_SUM') return 'بسته کاری سرجمع (CBS)';
  if (ct === 'COST_PLUS') return 'مرکز هزینه مدیریت پیمان (CBS)';
  if (ct === 'CBS') return 'ردیف ساختار شکست (CBS)';
  return 'ردیف فهرست بها';
};

const getPermitScopeCode = (p: WorkPermit): string =>
  String(p.estimateItemCode || (p as any).cbsNodeId || p.wbsCode || '').trim();

const VALIDITY_STYLE: Record<string, string> = {
  VALID: 'background:#ecfdf5;border-color:#10b981;color:#065f46;',
  NOT_STARTED: 'background:#eef2ff;border-color:#6366f1;color:#3730a3;',
  EXPIRING_SOON: 'background:#fffbeb;border-color:#f59e0b;color:#92400e;',
  EXTENDED: 'background:#f0f9ff;border-color:#0284c7;color:#075985;',
  EXPIRED: 'background:#fef2f2;border-color:#dc2626;color:#991b1b;',
  SUSPENDED: 'background:#ffe4e6;border-color:#be123c;color:#881337;',
  CLOSED: 'background:#f1f5f9;border-color:#64748b;color:#334155;',
};

const isPermitFinalApproved = (p: WorkPermit): boolean => {
  const st = WorkflowService.getStatus(p) as string;
  return (
    Boolean(p.isFinalFrozen) ||
    st === 'APPROVED_BY_CONSULTANT' ||
    st === 'APPROVED_FINAL' ||
    st === 'APPROVED_BY_EMPLOYER' ||
    st === 'APPROVED'
  );
};

const isPermitPendingWorkflow = (p: WorkPermit): boolean => {
  const st = WorkflowService.getStatus(p) as string;
  return !isPermitFinalApproved(p) && st !== 'REJECTED';
};

const resolvePermitSignatories = (
  permits: WorkPermit[],
  project: Project | undefined,
  includeDigitalSignatures: boolean,
): OfficialSignatoryBox[] => {
  const base = resolveAggregatedSignatories(permits, project, includeDigitalSignatures);
  if (permits.length !== 1) return base;

  const single = permits[0];
  if (!single) return base;

  const patchSlot = (slotRoleKey: string, approval?: ApprovalDetail) => {
    if (!approval?.isApproved) return;
    const target = base.find((b) => b.roleKey === slotRoleKey);
    if (!target || (target.name && target.name !== '---')) return;
    target.name = approval.userName || 'تایید شده';
    target.date = approval.date || '';
    target.signature = approval.signature;
  };

  patchSlot('contractor_tech', single.contractorExpertApproval || single.contractorCivil);
  patchSlot('contractor_head', single.contractorUnitHeadApproval || single.contractorDcc);
  patchSlot('contractor_site', single.contractorSiteManagerApproval);
  patchSlot('consultant_tech', single.consultantExpertApproval || single.consultantCivil);
  patchSlot('consultant_head', single.consultantUnitHeadApproval || single.consultantDcc);
  patchSlot('consultant', single.consultantSiteManagerApproval);
  patchSlot('employer_tech', single.employerExpertApproval);
  patchSlot('employer_head', single.employerUnitHeadApproval);
  patchSlot('employer', single.employerSiteManagerApproval);

  return base;
};

export const computeWorkPermitsWorkspace = (
  input: WorkPermitWorkspaceInput,
  config: WorkPermitsReportConfig,
): ComputedWorkPermitWorkspace => {
  const targetItem =
    input.enrichedPermits.find((e) => e.permit.id === config.selectedPermitId) ||
    input.enrichedPermits[0] ||
    null;

  const baseList =
    config.scopeMode === 'ACTIVE_FILTERS'
      ? input.filteredEnrichedPermits
      : input.enrichedPermits;

  const scopedItems = baseList.filter((e) => {
    const st = WorkflowService.getStatus(e.permit) as string;
    if (config.workflowFilter === 'APPROVED_ONLY') return isPermitFinalApproved(e.permit);
    if (config.workflowFilter === 'PENDING_ONLY') return isPermitPendingWorkflow(e.permit);
    if (config.workflowFilter === 'REJECTED_ONLY') return st === 'REJECTED';
    return true;
  });

  const riskItems = scopedItems.filter(
    (e) =>
      e.hasAttentionIssue ||
      e.prerequisiteCleared === false ||
      e.effectiveValidity === 'SUSPENDED' ||
      e.effectiveValidity === 'EXPIRED' ||
      e.effectiveValidity === 'EXPIRING_SOON' ||
      e.hseStatus === 'MISSING_LINK' ||
      e.hseStatus === 'HSE_BLOCKED' ||
      e.failedChecklistCount > 0,
  );

  const catMap = new Map<
    string,
    {
      catLabel: string;
      totalCount: number;
      activeTodayCount: number;
      finalizedCount: number;
      closedCount: number;
      readyForMetreCount: number;
    }
  >();

  let activeToday = 0;
  let finalized = 0;
  let hseCleared = 0;
  let attentionCount = 0;
  let prereqBlockedCount = 0;
  let suspendedOrExpiredCount = 0;
  let closedCount = 0;
  let readyForMetreCount = 0;

  scopedItems.forEach((e) => {
    const p = e.permit;
    const isFinal = isPermitFinalApproved(p);
    const isClosed = Boolean(p.closeOut?.isClosed || e.effectiveValidity === 'CLOSED');
    const isReadyMetre = Boolean(p.closeOut?.readyForMetre);

    if (e.isActiveToday) activeToday += 1;
    if (isFinal) finalized += 1;
    if (e.hseStatus === 'HSE_CLEARED') hseCleared += 1;
    if (e.hasAttentionIssue) attentionCount += 1;
    if (e.prerequisiteCleared === false) prereqBlockedCount += 1;
    if (e.effectiveValidity === 'SUSPENDED' || e.effectiveValidity === 'EXPIRED') {
      suspendedOrExpiredCount += 1;
    }
    if (isClosed) closedCount += 1;
    if (isReadyMetre) readyForMetreCount += 1;

    const opKey = (p.operationTypeCustom || '').trim() || e.catLabel;
    if (!catMap.has(opKey)) {
      catMap.set(opKey, {
        catLabel: opKey,
        totalCount: 0,
        activeTodayCount: 0,
        finalizedCount: 0,
        closedCount: 0,
        readyForMetreCount: 0,
      });
    }
    const cEntry = catMap.get(opKey)!;
    cEntry.totalCount += 1;
    if (e.isActiveToday) cEntry.activeTodayCount += 1;
    if (isFinal) cEntry.finalizedCount += 1;
    if (isClosed) cEntry.closedCount += 1;
    if (isReadyMetre) cEntry.readyForMetreCount += 1;
  });

  const categoryStats: ComputedWorkPermitCategoryStat[] = Array.from(catMap.values());

  const closedOutItems = scopedItems.filter(
    (e) =>
      e.permit.closeOut?.isClosed ||
      e.effectiveValidity === 'CLOSED' ||
      e.permit.closeOut?.readyForMetre,
  );

  const docsForSign =
    config.kind === 'SINGLE_PERMIT'
      ? targetItem
        ? [targetItem.permit]
        : []
      : scopedItems.map((e) => e.permit);

  const signatories = resolvePermitSignatories(
    docsForSign,
    input.project,
    config.includeDigitalSignatures,
  );

  return {
    input,
    targetItem,
    scopedItems,
    riskItems,
    categoryStats,
    closedOutItems,
    summaryStats: {
      total: scopedItems.length,
      activeToday,
      finalized,
      hseCleared,
      attentionCount,
      prereqBlockedCount,
      suspendedOrExpiredCount,
      closedCount,
      readyForMetreCount,
    },
    signatories,
  };
};

// --- Shared Badges & Render Utilities ---
const renderInlinePill = (label: string, style?: string): string => `
  <span class="type-tag" style="${style || ''}">${escapeHtml(label)}</span>
`;

const renderKpiStrip = (cards: { label: string; value: string; note?: string; highlight?: boolean }[]): string => `
  <table class="formal-table compact-table" style="margin-bottom:10px;">
    <tr>
      ${cards
        .map(
          (c) => `
          <td style="text-align:center;padding:7px 8px;${c.highlight ? 'background:#f8fafc;' : ''}">
            <div style="font-size:7.3pt;color:#475569;font-weight:700;margin-bottom:3px;">${escapeHtml(c.label)}</div>
            <div style="font-size:10.5pt;font-weight:800;color:#0f172a;font-variant-numeric:tabular-nums;">${escapeHtml(c.value)}</div>
            ${c.note ? `<div style="font-size:6.8pt;color:#64748b;margin-top:2px;">${escapeHtml(c.note)}</div>` : ''}
          </td>
        `,
        )
        .join('')}
    </tr>
  </table>
`;

// --- Report 1: Single Official Engineering Work Permit (EWP) ---
const renderSinglePermitReport = (
  ws: ComputedWorkPermitWorkspace,
  cfg: WorkPermitsReportConfig,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const item = ws.targetItem;
  if (!item) {
    return {
      title: 'برگه رسمی مجوز شروع و اجرای کار مهندسی (EWP)',
      subTitle: 'سندی انتخاب نشده است',
      docCode: 'PMIS-EWP-000',
      scopeText: 'برگه تکی',
      html: '<div class="empty-box">هیچ مجوز کار مهندسی در پروژه ثبت نشده است.</div>',
    };
  }

  const p = item.permit;
  const operationTitle = (p.operationTypeCustom || '').trim() || item.catLabel;
  const riskInfo = RISK_META[p.riskLevel || 'MEDIUM'] || RISK_META.MEDIUM;
  const valStyle = VALIDITY_STYLE[item.effectiveValidity] || VALIDITY_STYLE.VALID;
  const wfLabel = WorkflowService.getStatusLabel(p);
  const isFinal = isPermitFinalApproved(p);

  const sections: string[] = [];
  let secNum = 1;

  const prereqText = item.prerequisiteNumber || p.prerequisitePermitNumber
    ? `مجوز شماره ${escapeHtml(item.prerequisiteNumber || p.prerequisitePermitNumber || '')} — ${
        item.prerequisiteCleared !== false
          ? '<span style="color:#065f46;font-weight:800;">تایید شده (چک‌لیست و صدور مرحله قبل کامل) ✓</span>'
          : `<span style="color:#dc2626;font-weight:800;">${escapeHtml(item.prerequisiteReason || 'در انتظار تایید مرحله قبل')}</span>`
      }`
    : 'اولین مرحله عملیات (فاقد مجوز پیش‌نیاز)';

  // 1. Identity, Operation Type, Prerequisite Permit & Location
  sections.push(`
    <section class="keep-together">
      <div class="section-bar">${formatFaNumber(secNum++)}. مشخصات پایه، نوع عملیات مهندسی، مجوز مرحله پیش‌نیاز و محل اجرا</div>
      <table class="formal-table compact-table">
        <tr>
          <td class="spec-lbl" style="width:18%;">شماره مجوز کار (سیستمی)</td>
          <td class="spec-val mono-code" style="width:32%;">${escapeHtml(p.number)} ${isFinal ? renderInlinePill('صادرشده توسط نظارت ✓', 'background:#ecfdf5;border-color:#10b981;color:#065f46;') : ''}</td>
          <td class="spec-lbl" style="width:18%;">نوع عملیات مهندسی</td>
          <td class="spec-val" style="width:32%;"><strong>${escapeHtml(operationTitle)}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">تاریخ شروع و پایان اعتبار</td>
          <td class="spec-val num-inline" style="text-align:right;direction:rtl;">${escapeHtml(p.date || '---')}${p.endDate && p.endDate !== p.date ? ` الی ${escapeHtml(p.endDate)}` : ''}</td>
          <td class="spec-lbl">ساعت مجاز شیفت کاری</td>
          <td class="spec-val num-inline" style="text-align:right;direction:rtl;">${escapeHtml(p.startTime || '08:00')} الی ${escapeHtml(p.endTime || '17:00')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">محل دقیق اجرا (زون/بخش)</td>
          <td class="spec-val"><strong>${escapeHtml(p.location || '---')}</strong></td>
          <td class="spec-lbl">محور / آکس و کد تراز</td>
          <td class="spec-val">${escapeHtml([p.axisRange ? `آکس: ${p.axisRange}` : '', p.elevationLevel ? `تراز: ${p.elevationLevel}` : ''].filter(Boolean).join(' · ') || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">نقشه اجرایی مرجع (IFC)</td>
          <td class="spec-val">${escapeHtml(p.linkedDrawingNumber || '---')}${p.drawingRevision ? ` (${escapeHtml(p.drawingRevision)})` : ''}</td>
          <td class="spec-lbl">اکیپ / مسئول اجرا</td>
          <td class="spec-val">${escapeHtml(p.subcontractorName || p.permitReceiverName || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">${escapeHtml(getContractScopeLabel(ws.input.project))} و حجم</td>
          <td class="spec-val">${
            getPermitScopeCode(p)
              ? `<span class="mono-code">${escapeHtml(getPermitScopeCode(p))}</span>${
                  p.estimatedVolume
                    ? ` — ${formatFaNumber(p.estimatedVolume)} ${escapeHtml(p.volumeUnit || '')}`
                    : ''
                }`
              : '---'
          }</td>
          <td class="spec-lbl">کد فعالیت زمان‌بندی (WBS)</td>
          <td class="spec-val">${escapeHtml(p.wbsCode || '---')}</td>
        </tr>
        <tr>
          <td class="spec-lbl">حواله مصالح پای کار (MIV)</td>
          <td class="spec-val">${escapeHtml(p.linkedMaterialRef || '---')}${p.linkedMinuteNumber ? ` | صورت‌جلسه: <strong>${escapeHtml(p.linkedMinuteNumber)}</strong>` : ''}</td>
          <td class="spec-lbl">مجوز ایمنی کار (HSE)</td>
          <td class="spec-val">${escapeHtml(item.hsePermitNumber || p.linkedHsePermitNumber || '---')} (${escapeHtml(item.hseLabel)})</td>
        </tr>
        <tr>
          <td class="spec-lbl">مجوز مرحله پیش‌نیاز (قبلی)</td>
          <td class="spec-val" colspan="3">${prereqText}</td>
        </tr>
        <tr>
          <td class="spec-lbl">سطح ریسک و وضعیت اعتبار</td>
          <td class="spec-val">${renderInlinePill(riskInfo.label, riskInfo.style)} ${renderInlinePill(item.validityLabel, valStyle)}</td>
          <td class="spec-lbl">وضعیت گردش کار</td>
          <td class="spec-val"><strong>${escapeHtml(wfLabel)}</strong></td>
        </tr>
      </table>
      <div class="resolution-box">
        <strong>شرح عملیات درخواستی:</strong> ${escapeHtml(p.description || '---')}
      </div>
    </section>
  `);

  // 1b. Conditional Suspension / Lift Hold / Prerequisite Block Alert
  const alerts: string[] = [];
  if (item.effectiveValidity === 'SUSPENDED') {
    alerts.push(
      `<strong>دستور توقف عملیات (Hold / SWO):</strong> ${escapeHtml(p.suspensionReason || 'عملیات متوقف شده است')}` +
        `${p.suspendedBy ? ` | صادرکننده: ${escapeHtml(p.suspendedBy)}` : ''}` +
        `${p.suspendedAt ? ` | زمان: ${escapeHtml(p.suspendedAt)}` : ''}`,
    );
  } else if (p.resumeReason) {
    alerts.push(
      `<strong>سابقه توقف و رفع توقف فنی:</strong> ` +
        `${p.lastSuspensionReason ? `علت توقف قبلی: ${escapeHtml(p.lastSuspensionReason)} | ` : ''}` +
        `<strong>علت رفع توقف:</strong> ${escapeHtml(p.resumeReason)}` +
        `${p.resumedBy ? ` | رفع‌کننده توقف: ${escapeHtml(p.resumedBy)}` : ''}` +
        `${p.resumedAt ? ` | زمان رفع توقف: ${escapeHtml(p.resumedAt)}` : ''}`,
    );
  }
  if (item.prerequisiteCleared === false && item.prerequisiteReason) {
    alerts.push(`<strong>مانع پیش‌نیاز مرحله قبلی:</strong> ${escapeHtml(item.prerequisiteReason)}`);
  }
  if (alerts.length > 0) {
    const isCurrentlyBlocked = item.effectiveValidity === 'SUSPENDED' || item.prerequisiteCleared === false;
    sections.push(`
      <section class="block-gap keep-together">
        <div class="section-bar" style="${isCurrentlyBlocked ? 'background:#991b1b;border-color:#991b1b;' : 'background:#065f46;border-color:#065f46;'}">${isCurrentlyBlocked ? 'هشدار توقف عملیات یا نقص پیش‌نیاز مرحله قبلی' : 'سوابق توقف فنی و شرح رفع توقف عملیات'}</div>
        <div class="resolution-box" style="${isCurrentlyBlocked ? 'background:#fff8f8;border-color:#dc2626;' : 'background:#f0fdf4;border-color:#16a34a;'}">
          ${alerts.join('<br/>')}
        </div>
      </section>
    `);
  }

  // 2. Consultant-Defined Engineering Checklist
  if (cfg.includeChecklist) {
    const chkList = Array.isArray(p.checklistResponses) ? p.checklistResponses : [];
    const chkRows = chkList
      .map(
        (c, idx) => `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="desc-cell">${escapeHtml(c.question)}</td>
          <td class="center-cell strong">${
            c.status === 'YES'
              ? '<span style="color:#065f46;">تایید ✓</span>'
              : c.status === 'NO'
                ? '<span style="color:#dc2626;">رد / نقص ✕</span>'
                : 'موضوعیت ندارد'
          }</td>
          <td class="desc-cell">${escapeHtml(c.comment || '—')}${c.checkedBy ? `<div class="row-subnote">کنترل: ${escapeHtml(c.checkedBy)}${c.checkedAt ? ` (${escapeHtml(c.checkedAt)})` : ''}</div>` : ''}</td>
        </tr>
      `,
      )
      .join('');

    sections.push(`
      <section class="block-gap keep-together">
        <div class="section-bar">${formatFaNumber(secNum++)}. چک‌لیست مصوب مهندس مشاور برای عملیات «${escapeHtml(operationTitle)}» (${formatFaNumber(item.passedChecklistCount)} از ${formatFaNumber(item.checklistTotal)} تایید)</div>
        ${
          chkList.length > 0
            ? `
          <table class="formal-table compact-table">
            <thead>
              <tr>
                <th style="width:6%;">ردیف</th>
                <th>شرح بند کنترلی مصوب مهندس مشاور</th>
                <th style="width:14%;">وضعیت کنترل</th>
                <th style="width:26%;">توضیحات و کنترل‌کننده</th>
              </tr>
            </thead>
            <tbody>${chkRows}</tbody>
          </table>
        `
            : '<div class="resolution-box">این عملیات جدید بوده و در انتظار تعریف چک‌لیست توسط دستگاه نظارت (مهندس مشاور) است.</div>'
        }
      </section>
    `);
  }

  // 3. 6-Discipline Mandatory Approval Matrix (Contractor & Consultant)
  if (cfg.includeDisciplineMatrix) {
    const discRows = ws.input.disciplines
      .map((d) => {
        const cont = p[`contractor${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
        const cons = p[`consultant${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;

        const fmtCell = (ap?: ApprovalDetail) => {
          if (!ap?.isApproved) {
            if (ap?.approvalStatus === 'REJECTED') {
              return `<span style="color:#dc2626;font-weight:800;">رد / نقص فنی ✕</span>${ap.userName ? `<div class="row-subnote">${escapeHtml(ap.userName)}</div>` : ''}`;
            }
            const assigned = ap?.assignedUserName ? `<div class="row-subnote">منتظر: ${escapeHtml(ap.assignedUserName)}</div>` : '';
            return `<span style="color:#94a3b8;">در انتظار تایید</span>${assigned}`;
          }
          const badgeTxt =
            ap.approvalStatus === 'APPROVED_NO_CLASH' ? 'تایید عدم تداخل ✓' : 'تایید فنی دیسیپلین ✓';
          const who = ap.userName || ap.assignedUserName ? `<div class="row-subnote">${escapeHtml(ap.userName || ap.assignedUserName || '')}</div>` : '';
          const dt = ap.date ? `<div class="row-subnote num-inline">${escapeHtml(ap.date)}</div>` : '';
          return `<span style="color:#065f46;font-weight:800;">${badgeTxt}</span>${who}${dt}`;
        };

        const comments = [
          cont?.comment ? `پیمانکار: ${cont.comment}` : '',
          cons?.comment ? `مشاور: ${cons.comment}` : '',
        ]
          .filter(Boolean)
          .join(' | ');

        return `
          <tr>
            <td class="desc-cell">
              <div class="strong">${escapeHtml(d.label)}</div>
              <div class="row-subnote">${escapeHtml(d.engRole)}</div>
            </td>
            <td class="center-cell">${fmtCell(cont)}</td>
            <td class="center-cell">${fmtCell(cons)}</td>
            <td class="desc-cell">${escapeHtml(comments || '—')}</td>
          </tr>
        `;
      })
      .join('');

    sections.push(`
      <section class="block-gap keep-together">
        <div class="section-bar">${formatFaNumber(secNum++)}. جدول تاییدات تخصصی ۶ دیسیپلین الزامی کارگاه (پیمانکار و مهندس مشاور)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:26%;">دیسیپلین تخصصی (حضور ۶ از ۶ الزامی)</th>
              <th style="width:22%;">کارشناس و وضعیت تایید پیمانکار</th>
              <th style="width:22%;">ناظر و وضعیت تایید مهندس مشاور</th>
              <th>شروط و ملاحظات فنی دیسیپلین</th>
            </tr>
          </thead>
          <tbody>${discRows}</tbody>
        </table>
      </section>
    `);
  }

  // 4. Supervisor Conditions & Final Site Manager / Supervision Head Approvals
  if (cfg.includeTechnicalSpecs) {
    const contMgr = p.contractorSiteManagerApproval;
    const consMgr = p.consultantSiteManagerApproval;
    sections.push(`
      <section class="block-gap keep-together">
        <div class="section-bar">${formatFaNumber(secNum++)}. شروط اجرایی دستگاه نظارت و تایید نهایی مدیریت کارگاه / نظارت</div>
        ${
          p.supervisorConditions
            ? `<div class="resolution-box" style="margin-bottom:8px;"><strong>شروط و دستورات اجرایی دستگاه نظارت (مهندس مشاور):</strong> ${escapeHtml(p.supervisorConditions)}</div>`
            : ''
        }
        <table class="formal-table compact-table">
          <tr>
            <td class="spec-lbl" style="width:22%;">تایید و ارسال سرپرست کارگاه / مدیر پروژه پیمانکار</td>
            <td class="spec-val" style="width:28%;">
              ${
                contMgr?.isApproved
                  ? `<strong style="color:#065f46;">تایید و ارسال شده به مشاور ✓</strong><div class="row-subnote">${escapeHtml(contMgr.userName || '')} ${contMgr.date ? `(${escapeHtml(contMgr.date)})` : ''}</div>`
                  : '<span style="color:#64748b;">در انتظار تکمیل ۶ دیسیپلین و ارسال</span>'
              }
            </td>
            <td class="spec-lbl" style="width:22%;">تصویب و صدور نهایی سرپرست دستگاه نظارت (مشاور)</td>
            <td class="spec-val" style="width:28%;">
              ${
                consMgr?.isApproved
                  ? `<strong style="color:#065f46;">مجوز کار صادر شده ✓</strong><div class="row-subnote">${escapeHtml(consMgr.userName || '')} ${consMgr.date ? `(${escapeHtml(consMgr.date)})` : ''}</div>`
                  : '<span style="color:#64748b;">در انتظار تایید نهایی دستگاه نظارت</span>'
              }
            </td>
          </tr>
        </table>
      </section>
    `);
  }

  // 4b. Extension History (if extended by Consultant)
  if (Array.isArray(p.extensionHistory) && p.extensionHistory.length > 0) {
    const extRows = p.extensionHistory
      .map(
        (ex, idx) => `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell num-inline">${escapeHtml(ex.previousEndDate || p.date || '—')} (${escapeHtml(ex.previousEndTime || '17:00')})</td>
          <td class="center-cell num-inline">${escapeHtml(ex.requestedEndDate || ex.newDate)} (${escapeHtml(ex.requestedEndTime || ex.newEndTime)})</td>
          <td class="center-cell num-inline strong highlight-col">${escapeHtml(ex.newDate)} (${escapeHtml(ex.newEndTime)})${ex.isDateModifiedByConsultant ? ' <span style="color:#0284c7;">(اصلاح‌شده توسط مشاور)</span>' : ''}</td>
          <td class="desc-cell">${escapeHtml(ex.reason || '—')}${ex.consultantComment ? `<div class="row-subnote">نظر مشاور: ${escapeHtml(ex.consultantComment)}</div>` : ''}</td>
          <td class="center-cell">${escapeHtml(ex.extendedBy || 'مهندس مشاور')}</td>
        </tr>
      `,
      )
      .join('');
    sections.push(`
      <section class="block-gap keep-together">
        <div class="section-bar">${formatFaNumber(secNum++)}. سوابق تمدید بازه اعتبار مجوز کار (درخواست پیمانکار و تایید/اصلاح مهندس مشاور)</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:6%;">نوبت</th>
              <th style="width:16%;">پایان قبلی</th>
              <th style="width:16%;">درخواستی پیمانکار</th>
              <th style="width:20%;">تاریخ مصوب مشاور</th>
              <th>علت تمدید و ملاحظات نظارت</th>
              <th style="width:15%;">تاییدکننده (مشاور)</th>
            </tr>
          </thead>
          <tbody>${extRows}</tbody>
        </table>
      </section>
    `);
  }

  // 5. Close-Out & Metre Handover
  if (cfg.includeCloseOut && p.closeOut) {
    const co = p.closeOut;
    sections.push(`
      <section class="block-gap keep-together">
        <div class="section-bar">${formatFaNumber(secNum++)}. وضعیت اختتام مجوز کار (مخصوص مهندس مشاور) و اتصال به صورت‌جلسه / ریزمتره</div>
        <table class="formal-table compact-table center-cells">
          <thead>
            <tr>
              <th>وضعیت اختتام</th>
              <th>تاریخ بسته شدن مجوز</th>
              <th>اجرا منطبق با نقشه IFC</th>
              <th>رعایت شروط QC و نظارت</th>
              <th>مجاز به درج در صورت‌جلسه و متره</th>
              <th>شماره صورت‌جلسه متصل</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="strong">${co.isClosed ? 'مختومه و بسته شده ✓' : 'در حال اجرا'}</td>
              <td class="num-inline strong">${escapeHtml(co.closedDate || (co.isClosed ? p.endDate : '') || '—')}${co.closedTime ? ` (${escapeHtml(co.closedTime)})` : ''}</td>
              <td>${co.executedPerIfc ? 'بله ✓' : 'خیر / نامشخص'}</td>
              <td>${co.qcInspectionPassed ? 'بله ✓' : 'خیر / نامشخص'}</td>
              <td class="strong highlight-col">${co.readyForMetre ? 'آماده متره ✓' : 'غیرمجاز / منتظر'}</td>
              <td class="mono-code">${escapeHtml(p.linkedMinuteNumber || '—')}</td>
            </tr>
          </tbody>
        </table>
        <div class="sub-note-bar">
          ${co.closedBy ? `<strong>ثبت‌کننده اختتام (مشاور):</strong> ${escapeHtml(co.closedBy)} ` : ''}
          ${co.closedAt ? `| <strong>زمان ثبت اختتام:</strong> ${escapeHtml(co.closedAt)} ` : ''}
          ${co.originalEndDate && co.originalEndDate !== co.closedDate ? `| <strong>تاریخ انقضای اولیه پیش از اختتام:</strong> ${escapeHtml(co.originalEndDate)} ` : ''}
          ${co.remarks ? `| <strong>توضیحات اختتام:</strong> ${escapeHtml(co.remarks)}` : ''}
        </div>
      </section>
    `);
  }

  return {
    title: 'برگه رسمی مجوز شروع و اجرای کار مهندسی (Engineering Work Permit)',
    subTitle: `شماره مجوز: ${p.number} | نوع عملیات: ${operationTitle} | موقعیت: ${p.location}`,
    docCode: `PMIS-EWP-${String(p.number || '001').replace(/\s+/g, '-')}`,
    scopeText: `مجوز ${p.number}`,
    html: sections.join(''),
  };
};

// --- Report 2: Summary Registry of All Work Permits ---
const renderSummaryAllReport = (
  ws: ComputedWorkPermitWorkspace,
  cfg: WorkPermitsReportConfig,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const s = ws.summaryStats;
  const kpiHtml = renderKpiStrip([
    { label: 'کل مجوزهای دامنه', value: formatFaNumber(s.total), highlight: true },
    { label: 'صادرشده توسط نظارت', value: formatFaNumber(s.finalized) },
    { label: 'فعال امروز در کارگاه', value: formatFaNumber(s.activeToday) },
    { label: 'منتظر پیش‌نیاز / هشداردار', value: formatFaNumber(s.attentionCount) },
    { label: 'مختومه (آماده متره)', value: `${formatFaNumber(s.closedCount)} (${formatFaNumber(s.readyForMetreCount)})` },
  ]);

  const rowsHtml = ws.scopedItems
    .map((e, idx) => {
      const p = e.permit;
      const opTitle = (p.operationTypeCustom || '').trim() || e.catShortLabel;
      const riskInfo = RISK_META[p.riskLevel || 'MEDIUM'] || RISK_META.MEDIUM;
      const valStyle = VALIDITY_STYLE[e.effectiveValidity] || VALIDITY_STYLE.VALID;
      const contCnt =
        e.contractorApprovedCount ??
        ws.input.disciplines.filter(
          (d) => !!(p[`contractor${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined)?.isApproved,
        ).length;
      const consCnt =
        e.consultantApprovedCount ??
        ws.input.disciplines.filter(
          (d) => !!(p[`consultant${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined)?.isApproved,
        ).length;
      const prereqNo = e.prerequisiteNumber || p.prerequisitePermitNumber;

      return `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell">
            <div class="mono-code">${escapeHtml(p.number)}</div>
            <div style="margin-top:2px;">${renderInlinePill(riskInfo.label, riskInfo.style)}</div>
          </td>
          <td class="desc-cell">
            <div class="strong">${escapeHtml(opTitle)}</div>
            <div class="row-subnote">${escapeHtml(p.description.slice(0, 72))}${p.description.length > 72 ? '...' : ''}</div>
          </td>
          <td class="center-cell">
            <div class="num-inline strong">${escapeHtml(p.date)}${p.endDate && p.endDate !== p.date ? ` تا ${escapeHtml(p.endDate)}` : ''}</div>
            <div class="row-subnote num-inline">${escapeHtml(p.startTime || '08:00')}–${escapeHtml(p.endTime || '17:00')}</div>
          </td>
          <td class="desc-cell">
            <div class="strong">${escapeHtml(p.location)}</div>
            <div class="row-subnote">${escapeHtml([p.axisRange, p.elevationLevel].filter(Boolean).join(' · ') || '—')}</div>
          </td>
          <td class="desc-cell">
            <div>IFC: ${escapeHtml(p.linkedDrawingNumber || '—')} ${p.drawingRevision ? `(${escapeHtml(p.drawingRevision)})` : ''}</div>
            ${getPermitScopeCode(p) ? `<div class="row-subnote">${escapeHtml(getContractScopeLabel(ws.input.project))}: ${escapeHtml(getPermitScopeCode(p))}${p.estimatedVolume ? ` (${formatFaNumber(p.estimatedVolume)} ${escapeHtml(p.volumeUnit || '')})` : ''}${p.linkedMaterialRef ? ` · MIV: ${escapeHtml(p.linkedMaterialRef)}` : ''}</div>` : p.linkedMaterialRef ? `<div class="row-subnote">حواله MIV: ${escapeHtml(p.linkedMaterialRef)}</div>` : ''}
            <div class="row-subnote">${prereqNo ? `پیش‌نیاز: ${escapeHtml(prereqNo)} (${e.prerequisiteCleared === false ? 'ناقص ✕' : 'تایید ✓'})` : 'اولین مرحله (بدون پیش‌نیاز)'}</div>
          </td>
          <td class="center-cell">${formatFaNumber(e.passedChecklistCount)} / ${formatFaNumber(e.checklistTotal)}</td>
          <td class="center-cell">
            <div class="strong">پیمانکار: ${formatFaNumber(contCnt)}/۶</div>
            <div class="row-subnote">مشاور: ${formatFaNumber(consCnt)}/۶</div>
          </td>
          <td class="center-cell">
            <div>${renderInlinePill(e.validityLabel, valStyle)}</div>
            <div class="row-subnote">${escapeHtml(WorkflowService.getStatusLabel(p))}</div>
          </td>
        </tr>
      `;
    })
    .join('');

  const scopeText =
    cfg.scopeMode === 'ACTIVE_FILTERS'
      ? `مطابق فیلترهای فعال${cfg.activeFiltersSummary ? ` (${cfg.activeFiltersSummary})` : ''}`
      : 'کل مجوزهای کار پروژه';

  return {
    title: 'دفتر جامع و گزارش کلی مجوزهای کار مهندسی (EWP Registry)',
    subTitle: `${formatFaNumber(s.total)} پرونده مجوز کار مهندسی | ${formatFaNumber(s.finalized)} مجوز صادرشده توسط نظارت | ${formatFaNumber(s.activeToday)} فعال امروز`,
    docCode: `PMIS-EWP-REG-${(ws.input.project?.contractNumber || ws.input.project?.id || '001').replace(/\s+/g, '-')}`,
    scopeText,
    html: `
      ${kpiHtml}
      <section class="block-gap">
        <div class="section-bar">فهرست تجمعی مجوزهای کار مهندسی ثبت و صادرشده در پروژه</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:4%;">ردیف</th>
              <th style="width:10%;">شماره / ریسک</th>
              <th style="width:17%;">نوع و شرح عملیات مهندسی</th>
              <th style="width:11%;">بازه تاریخ و ساعت</th>
              <th style="width:14%;">موقعیت / آکس / تراز</th>
              <th style="width:14%;">نقشه IFC و مجوز پیش‌نیاز</th>
              <th style="width:7%;">چک‌لیست</th>
              <th style="width:10%;">تایید ۶ دیسیپلین</th>
              <th style="width:13%;">اعتبار و گردش کار</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="9" class="empty-cell">مجوز کاری در محدوده انتخاب‌شده یافت نشد.</td></tr>'}
          </tbody>
        </table>
      </section>
    `,
  };
};

// --- Report 3: Prerequisite Gate, Suspensions, Checklist Defects & Risk Compliance ---
const renderRiskSimopsHseReport = (
  ws: ComputedWorkPermitWorkspace,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const s = ws.summaryStats;
  const kpiHtml = renderKpiStrip([
    { label: 'جبهه‌های دارای مانع/هشدار', value: formatFaNumber(ws.riskItems.length), highlight: true },
    { label: 'منتظر تایید مجوز مرحله قبل', value: formatFaNumber(s.prereqBlockedCount) },
    { label: 'متوقف (Hold) یا منقضی', value: formatFaNumber(s.suspendedOrExpiredCount) },
    { label: 'متصل و مجاز ایمنی HSE', value: formatFaNumber(s.hseCleared) },
  ]);

  const rowsHtml = ws.riskItems
    .map((e, idx) => {
      const p = e.permit;
      const opTitle = (p.operationTypeCustom || '').trim() || e.catShortLabel;
      const riskInfo = RISK_META[p.riskLevel || 'MEDIUM'] || RISK_META.MEDIUM;
      const drivers: string[] = [];
      if (e.prerequisiteCleared === false) {
        drivers.push(`مانع پیش‌نیاز مرحله قبلی: ${e.prerequisiteReason || 'مجوز مرحله قبل تایید نشده است'}`);
      }
      if (e.effectiveValidity === 'SUSPENDED') {
        drivers.push(`توقف کار (Hold): ${p.suspensionReason || 'ثبت دستور توقف'}`);
      }
      if (e.effectiveValidity === 'EXPIRED' || e.effectiveValidity === 'EXPIRING_SOON') {
        drivers.push(`وضعیت اعتبار زمانی: ${e.validityLabel}`);
      }
      if (e.failedChecklistCount > 0) {
        drivers.push(`${formatFaNumber(e.failedChecklistCount)} بند نقص در چک‌لیست مهندس مشاور`);
      }
      if (e.hseStatus === 'MISSING_LINK' || e.hseStatus === 'HSE_BLOCKED') {
        drivers.push(`گیت ایمنی HSE: ${e.hseLabel}`);
      }

      return `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell">
            <div class="mono-code">${escapeHtml(p.number)}</div>
            <div style="margin-top:2px;">${renderInlinePill(riskInfo.label, riskInfo.style)}</div>
          </td>
          <td class="desc-cell">
            <div class="strong">${escapeHtml(opTitle)} — ${escapeHtml(p.location)}</div>
            <div class="row-subnote">${escapeHtml(p.date)} | مجری: ${escapeHtml(p.subcontractorName || 'مستقیم')}</div>
          </td>
          <td class="center-cell">${
            e.prerequisiteNumber || p.prerequisitePermitNumber
              ? `${escapeHtml(e.prerequisiteNumber || p.prerequisitePermitNumber || '')} (${e.prerequisiteCleared === false ? 'ناقص ✕' : 'تایید ✓'})`
              : 'ندارد'
          }</td>
          <td class="center-cell">${formatFaNumber(e.passedChecklistCount)} / ${formatFaNumber(e.checklistTotal)}</td>
          <td class="desc-cell">${escapeHtml(drivers.join('  |  ') || 'پایش دوره‌ای')}</td>
        </tr>
      `;
    })
    .join('');

  return {
    title: 'گزارش کنترل پیش‌نیاز مراحل قبلی، نواقص چک‌لیست نظارت، توقف‌ها (Hold) و ریسک جبهه‌های کار',
    subTitle: `${formatFaNumber(ws.riskItems.length)} مجوز نیازمند رفع نقص پیش‌نیاز، تکمیل چک‌لیست مشاور یا رفع توقف اجرایی`,
    docCode: `PMIS-EWP-RSK-${(ws.input.project?.contractNumber || ws.input.project?.id || '001').replace(/\s+/g, '-')}`,
    scopeText: 'پایش پیش‌نیازها، توقف و نواقص چک‌لیست',
    html: `
      ${kpiHtml}
      <section class="block-gap">
        <div class="section-bar">فهرست مجوزهای دارای مانع پیش‌نیاز مرحله قبل، دستور توقف یا نقص چک‌لیست مهندس مشاور</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:5%;">ردیف</th>
              <th style="width:12%;">شماره و سطح ریسک</th>
              <th style="width:22%;">نوع عملیات، موقعیت و مجری</th>
              <th style="width:15%;">مجوز مرحله پیش‌نیاز</th>
              <th style="width:10%;">چک‌لیست مشاور</th>
              <th>شرح موانع و اقدام اصلاحی مورد نیاز</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="6" class="empty-cell">هیچ مجوز دارای مانع پیش‌نیاز، توقف یا نقص چک‌لیست یافت نشد.</td></tr>'}
          </tbody>
        </table>
      </section>
    `,
  };
};

// --- Report 4: 6-Discipline Readiness Matrix (Contractor & Consultant) ---
const renderDisciplineMatrixReport = (
  ws: ComputedWorkPermitWorkspace,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const discs = ws.input.disciplines;

  // Bottleneck statistics per discipline across scoped permits (2-tier: Contractor & Consultant)
  const statRows = discs
    .map((d) => {
      const reqTotal = ws.scopedItems.length;
      let contDone = 0;
      let consDone = 0;
      ws.scopedItems.forEach((e) => {
        const p = e.permit;
        if ((p[`contractor${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined)?.isApproved) contDone += 1;
        if ((p[`consultant${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined)?.isApproved) consDone += 1;
      });
      const pct = reqTotal > 0 ? Math.round(((contDone + consDone) / (reqTotal * 2)) * 100) : 100;
      return `
        <tr>
          <td class="desc-cell strong">${escapeHtml(d.label)} <span class="row-subnote">(${escapeHtml(d.engRole)})</span></td>
          <td class="center-cell strong">${formatFaNumber(reqTotal)}</td>
          <td class="center-cell">${formatFaNumber(contDone)} / ${formatFaNumber(reqTotal)}</td>
          <td class="center-cell">${formatFaNumber(consDone)} / ${formatFaNumber(reqTotal)}</td>
          <td class="center-cell strong highlight-col">${formatFaNumber(pct)}٪</td>
        </tr>
      `;
    })
    .join('');

  const permitRows = ws.scopedItems
    .map((e, idx) => {
      const p = e.permit;
      const opTitle = (p.operationTypeCustom || '').trim() || e.catShortLabel;
      let doneSlots = 0;
      const totalSlots = discs.length * 2; // 6 Contractor + 6 Consultant = 12 slots

      const discCells = discs
        .map((d) => {
          const cDetail = p[`contractor${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
          const sDetail = p[`consultant${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
          const cAp = Boolean(cDetail?.isApproved);
          const sAp = Boolean(sDetail?.isApproved);
          doneSlots += (cAp ? 1 : 0) + (sAp ? 1 : 0);
          const badge = `پ:${cAp ? '✓' : '—'} | م:${sAp ? '✓' : '—'}`;
          return `<td class="center-cell" style="font-size:7.5pt;white-space:nowrap;">${badge}</td>`;
        })
        .join('');

      const pct = totalSlots > 0 ? Math.round((doneSlots / totalSlots) * 100) : 0;
      return `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="desc-cell">
            <div class="mono-code">${escapeHtml(p.number)}</div>
            <div class="row-subnote">${escapeHtml(opTitle)} — ${escapeHtml(p.location)}</div>
          </td>
          ${discCells}
          <td class="center-cell strong highlight-col">${formatFaNumber(pct)}٪</td>
        </tr>
      `;
    })
    .join('');

  return {
    title: 'ماتریس پیشرفت تاییدیه‌های دیسیپلین‌های ۶گانه مهندسی (پیمانکار و مهندس مشاور)',
    subTitle: `تحلیل وضعیت تایید ۶ دیسیپلین الزامی در ${formatFaNumber(ws.scopedItems.length)} مجوز کار | راهنما: پ=پیمانکار، م=مهندس مشاور`,
    docCode: `PMIS-EWP-DSC-${(ws.input.project?.contractNumber || ws.input.project?.id || '001').replace(/\s+/g, '-')}`,
    scopeText: 'ماتریس تاییدیه‌های ۶ دیسیپلین (پیمانکار و مشاور)',
    html: `
      <section class="keep-together">
        <div class="section-bar">۱. خلاصه وضعیت تایید هر دیسیپلین تخصصی در سازمان پیمانکار و مهندس مشاور</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th>دیسیپلین تخصصی (حضور در تمامی مجوزها الزامی)</th>
              <th style="width:13%;">کل مجوزها</th>
              <th style="width:18%;">تایید دیسیپلین پیمانکار (پ)</th>
              <th style="width:18%;">تایید دیسیپلین مشاور (م)</th>
              <th style="width:14%;">درصد تکمیل</th>
            </tr>
          </thead>
          <tbody>${statRows}</tbody>
        </table>
      </section>
      <section class="block-gap">
        <div class="section-bar">۲. ماتریس تفکیکی تایید هر مجوز به ازای ۶ دیسیپلین پیمانکار و مشاور</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:4%;">ردیف</th>
              <th style="width:20%;">شماره، نوع عملیات و موقعیت مجوز</th>
              ${discs.map((d) => `<th>${escapeHtml(d.short)}</th>`).join('')}
              <th style="width:9%;">پیشرفت کل</th>
            </tr>
          </thead>
          <tbody>
            ${permitRows || `<tr><td colspan="${discs.length + 3}" class="empty-cell">داده‌ای برای نمایش وجود ندارد.</td></tr>`}
          </tbody>
        </table>
      </section>
    `,
  };
};

// --- Report 5: Engineering Operations Breakdown & Close-Out (Ready for Minute / Metre) ---
const renderWbsCloseOutReport = (
  ws: ComputedWorkPermitWorkspace,
): { title: string; subTitle: string; docCode: string; scopeText: string; html: string } => {
  const catRows = ws.categoryStats
    .map(
      (c, idx) => `
      <tr>
        <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
        <td class="desc-cell strong">${escapeHtml(c.catLabel)}</td>
        <td class="center-cell strong">${formatFaNumber(c.totalCount)}</td>
        <td class="center-cell">${formatFaNumber(c.finalizedCount)}</td>
        <td class="center-cell">${formatFaNumber(c.activeTodayCount)}</td>
        <td class="center-cell">${formatFaNumber(c.closedCount)}</td>
        <td class="center-cell strong highlight-col">${formatFaNumber(c.readyForMetreCount)}</td>
      </tr>
    `,
    )
    .join('');

  const closeRows = ws.closedOutItems
    .map((e, idx) => {
      const p = e.permit;
      const opTitle = (p.operationTypeCustom || '').trim() || e.catShortLabel;
      const co = p.closeOut;
      return `
        <tr>
          <td class="center-cell strong">${formatFaNumber(idx + 1)}</td>
          <td class="center-cell mono-code">${escapeHtml(p.number)}</td>
          <td class="desc-cell">
            <div class="strong">${escapeHtml(opTitle)} — ${escapeHtml(p.location)}</div>
            <div class="row-subnote">${escapeHtml(p.description.slice(0, 65))}</div>
          </td>
          <td class="center-cell">${co?.executedPerIfc ? '✓' : '—'}</td>
          <td class="center-cell">${co?.qcInspectionPassed ? '✓' : '—'}</td>
          <td class="center-cell strong highlight-col">${co?.readyForMetre ? 'بله ✓' : 'خیر'}</td>
          <td class="center-cell mono-code">${escapeHtml(p.linkedMinuteNumber || '—')}</td>
          <td class="desc-cell">${escapeHtml(co?.closedBy || '—')}${co?.closedAt ? ` (${escapeHtml(co.closedAt)})` : ''}${co?.remarks ? `<div class="row-subnote">${escapeHtml(co.remarks)}</div>` : ''}</td>
        </tr>
      `;
    })
    .join('');

  return {
    title: 'گزارش تفکیکی انواع عملیات مهندسی، اختتام مجوزها و اتصال به صورت‌جلسات و ریزمتره',
    subTitle: `${formatFaNumber(ws.summaryStats.closedCount)} مجوز مختومه | ${formatFaNumber(ws.summaryStats.readyForMetreCount)} مجوز آماده ثبت در صورت‌جلسه و ریزمتره`,
    docCode: `PMIS-EWP-CLS-${(ws.input.project?.contractNumber || ws.input.project?.id || '001').replace(/\s+/g, '-')}`,
    scopeText: 'تحلیل عملیات و اختتام آماده صورت‌جلسه/متره',
    html: `
      <section class="keep-together">
        <div class="section-bar">۱. خلاصه آماری مجوزهای کار به تفکیک نوع عملیات مهندسی</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:6%;">ردیف</th>
              <th>نوع عملیات مهندسی</th>
              <th style="width:12%;">کل مجوزها</th>
              <th style="width:14%;">صادرشده توسط نظارت</th>
              <th style="width:12%;">فعال امروز</th>
              <th style="width:12%;">مختومه</th>
              <th style="width:14%;">آماده صورت‌جلسه/متره</th>
            </tr>
          </thead>
          <tbody>
            ${catRows || '<tr><td colspan="7" class="empty-cell">داده‌ای یافت نشد.</td></tr>'}
          </tbody>
        </table>
      </section>

      <section class="block-gap">
        <div class="section-bar">۲. فهرست پرونده‌های اختتام مهندسی (Close-Out) و صورت‌جلسات کارگاهی متصل</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width:5%;">ردیف</th>
              <th style="width:11%;">شماره مجوز</th>
              <th style="width:27%;">نوع عملیات و موقعیت اجرا</th>
              <th style="width:9%;">انطباق IFC</th>
              <th style="width:9%;">تایید نظارت/QC</th>
              <th style="width:10%;">آماده متره</th>
              <th style="width:11%;">صورت‌جلسه متصل</th>
              <th>ثبت‌کننده و ملاحظات اختتام</th>
            </tr>
          </thead>
          <tbody>
            ${closeRows || '<tr><td colspan="8" class="empty-cell">هنوز پرونده مختومه یا آماده متره‌ای در دامنه انتخاب‌شده ثبت نشده است.</td></tr>'}
          </tbody>
        </table>
      </section>
    `,
  };
};

// --- Master Assembler ---
export const buildOfficialWorkPermitsReportParts = (
  project: Project | undefined,
  ws: ComputedWorkPermitWorkspace,
  config: WorkPermitsReportConfig,
): OfficialEstimateReportParts => {
  let rendered: { title: string; subTitle: string; docCode: string; scopeText: string; html: string };
  if (config.kind === 'SINGLE_PERMIT') {
    rendered = renderSinglePermitReport(ws, config);
  } else if (config.kind === 'RISK_SIMOPS_HSE') {
    rendered = renderRiskSimopsHseReport(ws);
  } else if (config.kind === 'DISCIPLINE_MATRIX') {
    rendered = renderDisciplineMatrixReport(ws);
  } else if (config.kind === 'WBS_CLOSEOUT') {
    rendered = renderWbsCloseOutReport(ws);
  } else {
    rendered = renderSummaryAllReport(ws, config);
  }

  return assembleOfficialReportParts({
    project,
    reportTitle: rendered.title,
    subTitle: rendered.subTitle,
    docCode: rendered.docCode,
    scopeText: rendered.scopeText,
    orientation: config.orientation,
    innerSectionsHtml: rendered.html,
    signatories: ws.signatories,
  });
};

// --- Tailored CSV / Excel Exporter ---
export const exportWorkPermitsReportCsv = (
  project: Project | undefined,
  ws: ComputedWorkPermitWorkspace,
  config: WorkPermitsReportConfig,
): void => {
  const escapeCsvCell = (val: unknown) => {
    const raw = String(val ?? '');
    // Neutralize spreadsheet formula injection (=, +, -, @, tab, carriage return)
    const str = /^[\s\uFEFF]*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  let headers: string[] = [];
  const rows: (string | number)[][] = [];
  let filePrefix = 'WorkPermits_Report';

  if (config.kind === 'SINGLE_PERMIT' && ws.targetItem) {
    const e = ws.targetItem;
    const p = e.permit;
    const opTitle = (p.operationTypeCustom || '').trim() || e.catLabel;
    filePrefix = `EWP_${p.number}`;
    headers = ['بخش / عنوان', 'مقدار / شرح', 'وضعیت / ملاحظات'];
    rows.push(['شماره مجوز کار (سیستمی)', p.number, e.validityLabel]);
    rows.push(['نوع عملیات مهندسی', opTitle, WorkflowService.getStatusLabel(p)]);
    rows.push(['بازه تاریخ و ساعت اعتبار', `${p.date} تا ${p.endDate || p.date}`, `${p.startTime || '08:00'} تا ${p.endTime || '17:00'}`]);
    rows.push(['موقعیت / آکس / تراز', p.location, [p.axisRange, p.elevationLevel].filter(Boolean).join(' · ')]);
    rows.push(['نقشه اجرایی مرجع (IFC)', p.linkedDrawingNumber || '', p.drawingRevision || '']);
    rows.push([`${getContractScopeLabel(ws.input.project)} و حجم برآوردی`, getPermitScopeCode(p), p.estimatedVolume ? `${p.estimatedVolume} ${p.volumeUnit || ''}`.trim() : '']);
    rows.push(['کد WBS و حواله مصالح (MIV)', p.wbsCode || '', p.linkedMaterialRef || '']);
    rows.push(['مجوز ایمنی (HSE) و صورت‌جلسه متصل', e.hsePermitNumber || p.linkedHsePermitNumber || '', p.linkedMinuteNumber || e.hseLabel]);
    rows.push([
      'مجوز کار مرحله پیش‌نیاز',
      e.prerequisiteNumber || p.prerequisitePermitNumber || 'اولین مرحله (ندارد)',
      e.prerequisiteCleared === false ? 'در انتظار تایید مرحله قبل' : 'تایید شده ✓',
    ]);
    rows.push(['شرح عملیات', p.description, p.supervisorConditions || '']);
    (p.checklistResponses || []).forEach((c, idx) => {
      rows.push([
        `چک‌لیست مشاور ${idx + 1}`,
        c.question,
        `${c.status === 'YES' ? 'تایید' : c.status === 'NO' ? 'رد / نقص' : 'N/A'}${c.comment ? ` - ${c.comment}` : ''}`,
      ]);
    });
    ws.input.disciplines.forEach((d) => {
      const cont = p[`contractor${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
      const cons = p[`consultant${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined;
      rows.push([
        `دیسیپلین ${d.label}`,
        `پیمانکار: ${cont?.isApproved ? 'تایید ✓' : 'در انتظار'} (${cont?.userName || cont?.assignedUserName || '—'})`,
        `مشاور: ${cons?.isApproved ? 'تایید ✓' : 'در انتظار'} (${cons?.userName || cons?.assignedUserName || '—'})`,
      ]);
    });
  } else if (config.kind === 'RISK_SIMOPS_HSE') {
    filePrefix = 'WorkPermits_Prerequisites_And_Risks';
    headers = ['ردیف', 'شماره مجوز', 'سطح ریسک', 'نوع عملیات', 'موقعیت', 'تاریخ', 'مجوز پیش‌نیاز', 'وضعیت پیش‌نیاز', 'نواقص چک‌لیست مشاور', 'علت توقف (Hold)'];
    ws.riskItems.forEach((e, idx) => {
      const p = e.permit;
      const opTitle = (p.operationTypeCustom || '').trim() || e.catShortLabel;
      rows.push([
        idx + 1,
        p.number,
        (RISK_META[p.riskLevel || 'MEDIUM'] || RISK_META.MEDIUM).label,
        opTitle,
        p.location,
        p.date,
        e.prerequisiteNumber || p.prerequisitePermitNumber || 'ندارد',
        e.prerequisiteCleared === false ? 'ناقص' : 'تایید',
        e.failedChecklistCount,
        p.suspensionReason || '',
      ]);
    });
  } else if (config.kind === 'DISCIPLINE_MATRIX') {
    filePrefix = 'WorkPermits_6Disciplines_Matrix';
    headers = [
      'ردیف',
      'شماره مجوز',
      'نوع عملیات مهندسی',
      'موقعیت',
      ...ws.input.disciplines.map((d) => `${d.short} (پیمانکار/مشاور)`),
    ];
    ws.scopedItems.forEach((e, idx) => {
      const p = e.permit;
      const opTitle = (p.operationTypeCustom || '').trim() || e.catShortLabel;
      const cells = ws.input.disciplines.map((d) => {
        const c = (p[`contractor${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined)?.isApproved ? '✓' : '-';
        const s = (p[`consultant${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined)?.isApproved ? '✓' : '-';
        return `${c}/${s}`;
      });
      rows.push([idx + 1, p.number, opTitle, p.location, ...cells]);
    });
  } else if (config.kind === 'WBS_CLOSEOUT') {
    filePrefix = 'WorkPermits_Operations_CloseOut';
    headers = ['ردیف', 'شماره مجوز', 'نوع عملیات مهندسی', 'موقعیت', 'مختومه', 'انطباق IFC', 'تایید نظارت/QC', 'آماده متره', 'شماره صورت‌جلسه متصل', 'ثبت‌کننده اختتام'];
    ws.scopedItems.forEach((e, idx) => {
      const p = e.permit;
      const opTitle = (p.operationTypeCustom || '').trim() || e.catShortLabel;
      const co = p.closeOut;
      rows.push([
        idx + 1,
        p.number,
        opTitle,
        p.location,
        co?.isClosed ? 'بله' : 'خیر',
        co?.executedPerIfc ? 'بله' : 'خیر',
        co?.qcInspectionPassed ? 'بله' : 'خیر',
        co?.readyForMetre ? 'بله' : 'خیر',
        p.linkedMinuteNumber || '',
        co?.closedBy || '',
      ]);
    });
  } else {
    filePrefix = 'WorkPermits_Registry';
    headers = ['ردیف', 'شماره مجوز', 'نوع عملیات مهندسی', 'تاریخ شروع اعتبار', 'تاریخ پایان اعتبار', 'ساعت مجاز', 'وضعیت اعتبار', 'موقعیت', 'آکس و تراز', 'نقشه IFC', getContractScopeLabel(ws.input.project), 'حجم برآوردی', 'کد WBS', 'حواله مصالح (MIV)', 'مجوز ایمنی HSE', 'شماره صورت‌جلسه', 'مجوز مرحله پیش‌نیاز', 'چک‌لیست مشاور', 'دیسیپلین‌های پیمانکار', 'دیسیپلین‌های مشاور', 'وضعیت گردش کار'];
    ws.scopedItems.forEach((e, idx) => {
      const p = e.permit;
      const opTitle = (p.operationTypeCustom || '').trim() || e.catLabel;
      const contCnt =
        e.contractorApprovedCount ??
        ws.input.disciplines.filter(
          (d) => !!(p[`contractor${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined)?.isApproved,
        ).length;
      const consCnt =
        e.consultantApprovedCount ??
        ws.input.disciplines.filter(
          (d) => !!(p[`consultant${d.key}` as keyof WorkPermit] as ApprovalDetail | undefined)?.isApproved,
        ).length;
      rows.push([
        idx + 1,
        p.number,
        opTitle,
        p.date,
        p.endDate || p.date,
        `${p.startTime || '08:00'} تا ${p.endTime || '17:00'}`,
        e.validityLabel,
        p.location,
        [p.axisRange, p.elevationLevel].filter(Boolean).join(' · '),
        [p.linkedDrawingNumber, p.drawingRevision].filter(Boolean).join(' '),
        getPermitScopeCode(p),
        p.estimatedVolume ? `${p.estimatedVolume} ${p.volumeUnit || ''}`.trim() : '',
        p.wbsCode || '',
        p.linkedMaterialRef || '',
        e.hsePermitNumber || p.linkedHsePermitNumber || '',
        p.linkedMinuteNumber || '',
        e.prerequisiteNumber || p.prerequisitePermitNumber || 'ندارد',
        `${e.passedChecklistCount} از ${e.checklistTotal}`,
        `${contCnt} از 6`,
        `${consCnt} از 6`,
        WorkflowService.getStatusLabel(p),
      ]);
    });
  }

  const lines = [headers.map(escapeCsvCell).join(',')];
  rows.forEach((r) => lines.push(r.map(escapeCsvCell).join(',')));

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeProj = (project?.title || 'project').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  link.href = url;
  link.download = `${filePrefix}_${safeProj}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
