import {
  AdjustmentRecord,
  DailyReport,
  DelayClaim,
  EstimateItem,
  ItemType,
  LossClaim,
  MaterialCatalogSetting,
  MetreRow,
  MivRecord,
  MrsRecord,
  MrvRecord,
  OfficialLetter,
  PeriodicComparisonItem,
  PlanningActivity,
  PlanningDelayLog,
  PlanningProgressReport,
  PriceListItem,
  Project,
  ProjectMinute,
  Statement,
  StocktakingRecord,
  VariationOrder,
  WorkPermit,
} from '../types';
import { DccDocument } from '../types/dcc';
import {
  EnvironmentalReport,
  HseEquipmentAndMedicalCert,
  HseNcrAndSwoRecord,
  HsePlan,
  IncidentReport,
  WeeklyMonthlyHseReport,
  WorkPermit as HseWorkPermit,
} from '../types/hse';
import {
  NonConformanceReport,
  QCInspection,
  QCLabTest,
} from '../src/types/qc';
import { SystemAdminService } from './systemAdminService';
import { HRService } from './hrService';
import { QCContractType } from './qcService';
import { EvmEngineService } from './evmEngineService';
import {
  OfficialEstimateReportParts,
  OfficialPrintOrientation,
  assembleOfficialReportParts,
  escapeHtml,
  resolveAggregatedSignatories,
} from './officialReportTemplate';
import { DccReportConfig } from './dccReportTemplate';
import {
  MultiplierResolver,
  SingleMinuteReportConfig,
  buildOfficialSingleMinuteReportParts,
  computeSingleMinuteReportData,
} from './minutesReportTemplate';
import {
  StatementsReportConfig,
  buildOfficialStatementReportParts,
  computeStatementWorkspace,
} from './statementsReportTemplate';
import {
  CbsReportNode,
  CbsReportStatement,
  CbsStatementsReportConfig,
  buildOfficialCbsStatementReportParts,
} from './cbsReportTemplate';
import {
  VariationsReportConfig,
  buildOfficialVariationReportParts,
  computeVariationWorkspace,
} from './variationsReportTemplate';
import {
  AdjustmentsReportConfig,
  buildOfficialAdjustmentReportParts,
  computeAdjustmentWorkspace,
} from './adjustmentsReportTemplate';
import {
  MaterialsPrintBalanceRow,
  MaterialsReportConfig,
  MaterialsWorkspaceInput,
  buildOfficialMaterialsReportParts,
  computeMaterialsWorkspace,
} from './materialsReportTemplate';
import {
  WorkPermitPrintDisciplineInfo,
  WorkPermitPrintEnrichedItem,
  WorkPermitsReportConfig,
  buildOfficialWorkPermitsReportParts,
  computeWorkPermitsWorkspace,
} from './workPermitsReportTemplate';
import {
  QcReportConfig,
  buildOfficialQcReportParts,
  computeQcWorkspace,
} from './qcReportTemplate';
import {
  HseReportConfig,
  buildOfficialHseReportParts,
  computeHseWorkspace,
} from './hseReportTemplate';
import {
  ExecutionContractKind,
  ExecutionReportConfig,
  buildOfficialExecutionReportParts,
  computeExecutionWorkspace,
} from './executionReportTemplate';
import {
  PlanningReportConfig,
  buildOfficialPlanningReportParts,
  computePlanningWorkspace,
} from './planningReportTemplate';
import {
  formatSignatureDate,
  resolveFullUserIdentity,
} from '../src/utils/userFormatter';
import {
  addDaysToShamsiDate,
  calculateShamsiDayDiff,
  getTodayShamsi,
} from '../utils/dateUtils';
import type {
  MeetingAttendeeItem,
  MeetingDecisionItem,
  MeetingPartiesStructure,
  PrintableMeetingData,
} from '../src/components/communications/MeetingMinutePrint';

const readJsonArray = <T = any>(key: string): T[] => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const toEngDigits = (s?: string): string =>
  String(s || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

export const extractChapterFromRowCode = (itemCode?: string): string => {
  const rawCleaned = toEngDigits(itemCode).replace(/\*/g, '').trim();
  if (!rawCleaned) return '';
  if (rawCleaned.includes('.') || rawCleaned.includes('-')) {
    const firstSeg = rawCleaned.split(/[.-]/)[0].replace(/\D/g, '');
    if (firstSeg) {
      return firstSeg.length === 1 ? `0${firstSeg}` : firstSeg.substring(0, 2);
    }
  } else {
    const digitsOnly = rawCleaned.replace(/\D/g, '');
    if (digitsOnly.length === 5) {
      return digitsOnly.padStart(6, '0').substring(0, 2);
    } else if (digitsOnly.length >= 2) {
      return digitsOnly.substring(0, 2);
    } else if (digitsOnly.length === 1) {
      return `0${digitsOnly}`;
    }
  }
  return '';
};

const buildProjectCalculators = (
  project: Project | undefined,
  projectId: string,
  estimates: EstimateItem[],
  cbsNodes: any[],
) => {
  const cleanCode = (val?: string) =>
    toEngDigits(val)
      .replace(/[\s*\-_./]/g, '')
      .trim()
      .toUpperCase();

  const findPriceListItem = (code: string, priceListId?: string): PriceListItem | undefined => {
    const cClean = cleanCode(code);
    if (!cClean) return undefined;
    if (project?.priceLists && project.priceLists.length > 0) {
      if (priceListId && priceListId !== 'default') {
        const pl = project.priceLists.find((p) => p.id === priceListId);
        const found = pl?.items?.find((it) => cleanCode(it.code) === cClean);
        if (found) return found;
      }
      for (const pl of project.priceLists) {
        const found = pl.items?.find((it) => cleanCode(it.code) === cClean);
        if (found) return found;
      }
    }
    return undefined;
  };

  const getMultipliers: MultiplierResolver = (
    itemCode: string,
    itemType: ItemType = 'NORMAL',
    independentCoef: number = 1,
  ) => {
    const chapterPart = extractChapterFromRowCode(itemCode);
    if (itemType === 'STARRED' || itemType === 'INVOICE') {
      const ind = independentCoef || 1;
      return {
        total: ind,
        base: ind,
        chapterCoeff: 1,
        chapterCode: chapterPart,
        regional: 1,
        overhead: 1,
        contractor: ind,
        equipment: 1,
        others: 1,
      };
    }
    if (!project) {
      return {
        total: 1,
        base: 1,
        chapterCoeff: 1,
        chapterCode: chapterPart,
        regional: 1,
        overhead: 1,
        contractor: 1,
        equipment: 1,
        others: 1,
      };
    }
    if (project.contractType === 'CBS') {
      return {
        total: 1,
        base: 1,
        chapterCoeff: 1,
        chapterCode: chapterPart,
        regional: 1,
        overhead: 1,
        contractor: 1,
        equipment: 1,
        others: 1,
      };
    }
    if (project.contractType === 'LUMP_SUM') {
      const plusMinus =
        project.lumpSumTerms?.variationPlusMinusPercent !== undefined
          ? 1 + Number(project.lumpSumTerms.variationPlusMinusPercent) / 100
          : 1;
      const varCoef = Number(project.lumpSumTerms?.variationCoefficient || plusMinus || 1);
      const eff =
        independentCoef && independentCoef !== 1
          ? independentCoef
          : varCoef > 0
            ? varCoef
            : 1;
      return {
        total: eff,
        base: eff,
        chapterCoeff: 1,
        chapterCode: chapterPart,
        regional: 1,
        overhead: 1,
        contractor: eff,
        equipment: 1,
        others: 1,
      };
    }
    if (project.contractType === 'COST_PLUS') {
      const wbsRow = (project.wbsScheduleMapping || []).find(
        (r) => String(r.cbsCode || '').trim() === String(itemCode || '').trim(),
      );
      if (wbsRow?.costPlusFeePercent !== undefined && wbsRow.costPlusFeePercent >= 0) {
        const eff = Number((1 + Number(wbsRow.costPlusFeePercent) / 100).toFixed(4));
        return {
          total: eff,
          base: eff,
          chapterCoeff: 1,
          chapterCode: chapterPart,
          regional: 1,
          overhead: 1,
          contractor: eff,
          equipment: 1,
          others: 1,
        };
      }
      const feePct =
        project.costPlusTerms?.baseManagementFeePercent !== undefined
          ? Number(project.costPlusTerms.baseManagementFeePercent)
          : 12;
      const eff = Number((1 + feePct / 100).toFixed(4));
      return {
        total: eff,
        base: eff,
        chapterCoeff: 1,
        chapterCode: chapterPart,
        regional: 1,
        overhead: 1,
        contractor: eff,
        equipment: 1,
        others: 1,
      };
    }
    if (!project.coefficients) {
      return {
        total: 1,
        base: 1,
        chapterCoeff: 1,
        chapterCode: chapterPart,
        regional: 1,
        overhead: 1,
        contractor: 1,
        equipment: 1,
        others: 1,
      };
    }
    const c = project.coefficients;
    const regional = c.regional || 1;
    const overhead = c.overhead || 1;
    const contractor = c.contractor || 1;
    const equipment = c.equipment || 1;
    const others = c.others || 1;
    let base = regional * overhead * contractor * equipment * others;
    c.generalCoefficients?.forEach((gc) => {
      base *= gc.value || 1;
    });
    const normChapCode = (val?: string) => {
      const d = toEngDigits(val).replace(/\D/g, '');
      if (!d) return '';
      return d.length === 1 ? `0${d}` : d.substring(0, 2);
    };
    const chapterMatch = chapterPart
      ? c.chapterCoefficients?.find(
          (cc) =>
            normChapCode(cc.chapterCode) === chapterPart ||
            normChapCode((cc as any).chapterTitle) === chapterPart,
        )
      : undefined;
    const chapterCoeff = chapterMatch ? Number(chapterMatch.multiplier) || 1 : 1;
    return {
      total: base * chapterCoeff,
      base,
      chapterCoeff,
      chapterCode: chapterPart,
      regional,
      overhead,
      contractor,
      equipment,
      others,
    };
  };

  const projEstimates = estimates.filter(
    (e) => String(e.projectId) === String(projectId) && !(e as any).isArchived,
  );
  const projCbsNodes = cbsNodes.filter(
    (n) => !n.projectId || String(n.projectId) === String(projectId),
  );

  const getRowEffectivePrice = (row: any): number => {
    const direct = Number(row?.unitPrice);
    if (Number.isFinite(direct) && direct > 0) return direct;
    const code = String(row?.itemCode || row?.code || '').trim();
    const cClean = cleanCode(code);
    if (cClean) {
      const est = projEstimates.find(
        (e) =>
          cleanCode(e.code) === cClean &&
          (!row?.priceListId ||
            row.priceListId === 'default' ||
            !e.priceListId ||
            e.priceListId === row.priceListId),
      );
      if (est && Number(est.unitPrice) > 0) return Number(est.unitPrice);

      const cbsMatch = projCbsNodes.find((n) => cleanCode(n.code) === cClean);
      if (cbsMatch) {
        if (Number(cbsMatch.unitPrice) > 0) return Number(cbsMatch.unitPrice);
        if (Number(cbsMatch.budget) > 0) return Number(cbsMatch.budget);
      }

      const wbsMatch = (project?.wbsScheduleMapping || project?.cbsMapping || []).find(
        (w) => cleanCode(w.cbsCode) === cClean,
      );
      if (wbsMatch) {
        if (Number(wbsMatch.unitPrice) > 0) return Number(wbsMatch.unitPrice);
        if (Number(wbsMatch.allocatedAmount) > 0) return Number(wbsMatch.allocatedAmount);
      }

      const plItem = findPriceListItem(code, row?.priceListId) as any;
      if (plItem && Number(plItem.unitPrice || plItem.price) > 0) {
        return Number(plItem.unitPrice || plItem.price);
      }
    }
    return 0;
  };

  return {
    findPriceListItem,
    getMultipliers,
    getRowEffectivePrice,
    projEstimates,
    projCbsNodes,
  };
};

export const getDefaultOrientationForDccDoc = (
  doc?: DccDocument,
): OfficialPrintOrientation => {
  if (!doc) return 'portrait';
  switch (doc.documentType) {
    case 'MINUTE':
    case 'VARIATION_ORDER':
    case 'ADJUSTMENT':
    case 'LOSS_CLAIM':
      return 'landscape';
    default:
      return 'portrait';
  }
};

// ---------------------------------------------------------------------------
// 1. Official Letter Print Builder (Authentic A4 Official Letterhead Engine)
// ---------------------------------------------------------------------------
export const buildOfficialLetterReportParts = (
  letter: OfficialLetter,
  project: Project | undefined,
  _orientation: OfficialPrintOrientation = 'portrait',
  includeDigitalSignatures: boolean = true,
): OfficialEstimateReportParts => {
  const senderOrg = SystemAdminService.getOrganization(letter.senderOrgId);
  const allUsers = SystemAdminService.getUsers();

  const priorityLabel =
    letter.priority === 'INSTANT'
      ? 'آنی'
      : letter.priority === 'VERY_URGENT'
        ? 'خیلی فوری'
        : letter.priority === 'URGENT'
          ? 'فوری'
          : 'عادی';

  const confidentialityLabel =
    letter.confidentiality === 'HIGHLY_CONFIDENTIAL'
      ? 'به کلی سری'
      : letter.confidentiality === 'CONFIDENTIAL'
        ? 'محرمانه'
        : 'عادی';

  const letterTypeLabel =
    letter.letterType === 'TECHNICAL'
      ? 'نامه فنی و مهندسی'
      : letter.letterType === 'ADMINISTRATIVE'
        ? 'نامه اداری'
        : letter.letterType === 'FINANCIAL'
          ? 'نامه مالی و صورت‌وضعیت'
          : letter.letterType === 'CONTRACTUAL'
            ? 'نامه قراردادی و حقوقی'
            : letter.letterType === 'WORK_PERMIT_REQUEST'
              ? 'درخواست مجوز کارگاهی'
              : letter.letterType === 'SAFETY'
                ? 'نامه ایمنی و بهداشت (HSE)'
                : 'سایر مکاتبات';

  const senderOrgDisplay =
    letter.senderOrgName || senderOrg?.name || 'سازمان صادرکننده';

  const receiverOrgDisplay =
    letter.receiverOrgName ||
    (letter.receiverOrgId
      ? SystemAdminService.getOrganization(letter.receiverOrgId)?.name
      : '') ||
    (letter.scope === 'INTERNAL' ? senderOrgDisplay : '');

  const receiverJobDisplay =
    letter.receiverJobTitle || letter.receiverTitle || 'مقام محترم گیرنده';
  const receiverNameDisplay = letter.receiverNameTitle || '';

  const projectTitle = project?.title || 'پروژه عمرانی';
  const employerName =
    project?.employerName || (project as any)?.employer || 'کارفرما';
  const contractorName =
    project?.contractorName || (project as any)?.contractor || 'پیمانکار';

  // Extract official sender signature from workflowHistory
  const signEvents = (letter.workflowHistory || []).filter(
    (ev) =>
      ev.action === 'APPROVE' ||
      ev.action === 'FINAL_APPROVE' ||
      ev.action === 'SIGN' ||
      ev.action === 'SUBMIT' ||
      ev.action === 'SEND_TO_CONSULTANT' ||
      ev.action === 'SEND_TO_EMPLOYER' ||
      ev.action === 'SEND_TO_CONTRACTOR' ||
      ev.action === 'RESUBMIT' ||
      Boolean(ev.signature),
  );

  interface LetterSignatoryEntry {
    name: string;
    title: string;
    orgName: string;
    signature?: string;
    date: string;
    isAuthorizedManager: boolean;
  }

  const distinctSignatories: LetterSignatoryEntry[] = [];
  const seenActorKeys = new Set<string>();

  for (const ev of [...signEvents].reverse()) {
    const key = ev.actorUserId || ev.actorName;
    if (!key || seenActorKeys.has(key)) continue;
    seenActorKeys.add(key);

    const matchedUser = allUsers.find(
      (u) =>
        u.id === ev.actorUserId ||
        u.fullName === ev.actorName ||
        u.username === ev.actorName,
    );
    const titleStr =
      ev.actorTitle ||
      matchedUser?.jobTitle ||
      matchedUser?.jobLevel ||
      'مقام مسئول';
    const tLower = titleStr.toLowerCase();
    const isAuthorizedManager =
      tLower.includes('مدیر پروژه') ||
      tLower.includes('سرپرست کارگاه') ||
      tLower.includes('مدیر طرح') ||
      tLower.includes('سرپرست نظارت') ||
      tLower.includes('مدیر عامل') ||
      tLower.includes('رئیس کارگاه') ||
      tLower.includes('مدیر کارگاه') ||
      matchedUser?.role === 'ORG_ADMIN' ||
      matchedUser?.role === 'ORG_MANAGER' ||
      matchedUser?.role === 'SYSTEM_ADMIN';

    const sigImg =
      includeDigitalSignatures
        ? ev.signature ||
          (matchedUser
            ? HRService.getUserSignature(matchedUser) ||
              matchedUser.signature ||
              HRService.generateDefaultSignature(matchedUser)
            : undefined)
        : undefined;

    distinctSignatories.push({
      name: matchedUser?.fullName || ev.actorName || letter.senderUserFullName || '',
      title: titleStr,
      orgName: ev.actorOrgName || senderOrgDisplay,
      signature: sigImg,
      date:
        typeof ev.signatureDate === 'string' && ev.signatureDate
          ? ev.signatureDate
          : ev.timestamp
            ? new Date(ev.timestamp).toLocaleDateString('fa-IR')
            : letter.date || '',
      isAuthorizedManager,
    });
  }

  const primarySignatories =
    letter.scope === 'EXTERNAL'
      ? distinctSignatories.filter((s) => s.isAuthorizedManager).length > 0
        ? distinctSignatories.filter((s) => s.isAuthorizedManager).slice(0, 1)
        : distinctSignatories.slice(0, 1)
      : distinctSignatories.slice(0, 2);

  const signatureBlockHtml =
    primarySignatories.length > 0
      ? `
      <div class="letter-sig-row keep-together">
        ${primarySignatories
          .map(
            (sig) => `
          <div class="letter-sig-box">
            <div class="letter-sig-title">${escapeHtml(sig.title)}</div>
            <div class="letter-sig-name">${escapeHtml(sig.name)}</div>
            <div class="letter-sig-org">${escapeHtml(sig.orgName)}</div>
            <div class="letter-sig-img-wrap">
              ${
                sig.signature
                  ? `<img src="${sig.signature}" alt="امضای دیجیتال" class="letter-sig-img" />`
                  : `<span class="letter-sig-placeholder">محل امضا و مهر رسمی</span>`
              }
            </div>
            <div class="letter-sig-date">تاریخ امضا: ${escapeHtml(sig.date)}</div>
          </div>
        `,
          )
          .join('')}
      </div>
    `
      : `
      <div class="letter-sig-row keep-together">
        <div class="letter-sig-box">
          <div class="letter-sig-title">${escapeHtml(letter.senderUserJobTitle || 'سرپرست کارگاه / مدیر پروژه')}</div>
          <div class="letter-sig-name">${escapeHtml(letter.senderUserFullName || 'مقام صادرکننده')}</div>
          <div class="letter-sig-org">${escapeHtml(senderOrgDisplay)}</div>
          <div class="letter-sig-img-wrap">
            <span class="letter-sig-placeholder">محل امضا و مهر رسمی</span>
          </div>
          <div class="letter-sig-date">تاریخ: ${escapeHtml(letter.date || '---')}</div>
        </div>
      </div>
    `;

  const incomingStampHtml = letter.incomingIndicatorNumber
    ? `
      <div class="incoming-secretariat-stamp keep-together">
        <div class="stamp-head">مهر ثبت دبیرخانه مقصد (نامه وارده)</div>
        <div class="stamp-grid">
          <div><span>شماره ثبت وارده:</span> <strong class="dir-ltr">${escapeHtml(letter.incomingIndicatorNumber)}</strong></div>
          <div><span>تاریخ ثبت ورود:</span> <strong>${escapeHtml(letter.incomingRegistrationDate || letter.date || '---')}</strong></div>
        </div>
      </div>
    `
    : '';

  const transcriptsHtml =
    letter.transcripts && letter.transcripts.length > 0
      ? `
      <div class="letter-transcripts keep-together">
        <div class="letter-transcripts-title">رونوشت:</div>
        <ul class="letter-transcripts-list">
          ${letter.transcripts
            .map(
              (t) => `
            <li>
              <strong>${escapeHtml(t.recipientName)}</strong>
              ${t.roleOrJobTitle ? ` - ${escapeHtml(t.roleOrJobTitle)}` : ''}
              ${t.orgName ? ` (${escapeHtml(t.orgName)})` : ''}
              ${t.note ? ` — ${escapeHtml(t.note)}` : ''}
            </li>
          `,
            )
            .join('')}
        </ul>
      </div>
    `
      : '';

  const attachmentsHtml =
    letter.attachments && letter.attachments.length > 0
      ? `
      <div class="letter-attachments keep-together">
        <strong>فایل‌های پیوست (${letter.attachments.length} مورد):</strong>
        <span>${letter.attachments.map((a) => escapeHtml(a.name)).join(' ، ')}</span>
      </div>
    `
      : '';

  const docCode = `LTR-${(letter.letterNumber || letter.id || '001').replace(/\s+/g, '-')}`;
  const title = `نامه رسمی ${letter.letterNumber || ''} - ${letter.subject || ''}`.trim();

  const portalCss = `
    @page {
      size: A4 portrait;
      margin: 10mm;
    }
    @media screen {
      #hamyar-official-print-root {
        display: none !important;
      }
    }
    @media print {
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: #0f172a !important;
        font-family: 'Vazirmatn', Tahoma, sans-serif !important;
        direction: rtl !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      body > *:not(#hamyar-official-print-root) {
        display: none !important;
      }
      #hamyar-official-print-root {
        display: block !important;
        position: static !important;
        width: 100% !important;
        background: #ffffff !important;
      }
    }
    .sheet-container.a4-letterhead-sheet {
      width: 100%;
      max-width: 194mm;
      margin: 0 auto;
      padding: 10px 14px;
      box-sizing: border-box;
      background: #ffffff;
      font-family: 'Vazirmatn', Tahoma, sans-serif;
      color: #0f172a;
      direction: rtl;
    }
    .a4-letterhead-frame {
      width: 100%;
      min-height: 242mm;
      padding: 14px 18px;
      box-sizing: border-box;
      background: #ffffff;
      border: 2.5px solid #0f172a !important;
      border-radius: 10px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      font-family: 'Vazirmatn', Tahoma, sans-serif;
      color: #0f172a;
      direction: rtl;
    }
    .letter-top-banner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #0f172a;
      color: #ffffff;
      padding: 6px 12px;
      border-radius: 6px 6px 0 0;
      font-size: 10px;
      font-weight: 800;
      margin-bottom: 10px;
    }
    .letter-head-box {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border: 1.5px solid #0f172a;
      border-radius: 8px;
      padding: 12px 14px;
      background: #f8fafc;
      margin-bottom: 10px;
      gap: 12px;
    }
    .letter-head-right {
      flex: 1.25;
      text-align: right;
    }
    .letter-org-title {
      font-size: 15px;
      font-weight: 900;
      color: #0f172a;
    }
    .letter-org-sub {
      font-size: 11px;
      font-weight: 700;
      color: #475569;
      margin-top: 3px;
    }
    .letter-head-center {
      flex: 0.9;
      text-align: center;
      font-size: 14px;
      font-weight: 900;
      color: #0f172a;
    }
    .letter-head-left {
      flex: 1.15;
      border-right: 1px solid #cbd5e1;
      padding-right: 12px;
      font-size: 11px;
      line-height: 1.65;
    }
    .letter-meta-row {
      display: flex;
      justify-content: flex-start;
      gap: 6px;
    }
    .letter-meta-lbl {
      color: #64748b;
      font-weight: 700;
    }
    .letter-meta-val {
      color: #0f172a;
      font-weight: 900;
    }
    .dir-ltr {
      direction: ltr;
      display: inline-block;
    }
    .incoming-secretariat-stamp {
      border: 1.5px dashed #047857;
      background: #ecfdf5;
      border-radius: 8px;
      padding: 7px 12px;
      margin-bottom: 10px;
      font-size: 11px;
      color: #065f46;
    }
    .incoming-secretariat-stamp .stamp-head {
      font-weight: 900;
      font-size: 10.5px;
      margin-bottom: 3px;
    }
    .incoming-secretariat-stamp .stamp-grid {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
    }
    .letter-project-bar {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 7px 10px;
      font-size: 11px;
      margin-bottom: 12px;
    }
    .letter-recipient-block {
      border-bottom: 1.5px solid #0f172a;
      padding-bottom: 10px;
      margin-bottom: 12px;
      line-height: 1.75;
    }
    .letter-recv-org {
      font-size: 13.5px;
      font-weight: 900;
      color: #0f172a;
    }
    .letter-recv-job {
      font-size: 13.5px;
      font-weight: 900;
      color: #0f172a;
    }
    .letter-recv-name {
      font-size: 13px;
      font-weight: 800;
      color: #1e293b;
    }
    .letter-subject-line {
      font-size: 13.5px;
      font-weight: 900;
      color: #0f172a;
      margin-top: 6px;
    }
    .letter-attention-line {
      font-size: 11.5px;
      font-weight: 700;
      color: #475569;
      margin-top: 2px;
    }
    .letter-body-content {
      min-height: 195px;
      line-height: 2.1;
      text-align: justify;
      color: #0f172a;
      font-family: '${letter.fontFamily || 'Vazirmatn'}', 'Vazirmatn', Tahoma, sans-serif;
      font-size: ${letter.fontSize || '14px'};
    }
    .letter-body-content p {
      margin: 0 0 10px 0;
    }
    .letter-sig-row {
      display: flex;
      justify-content: flex-end;
      gap: 24px;
      margin-top: 22px;
      padding-top: 8px;
      page-break-inside: avoid;
    }
    .letter-sig-box {
      min-width: 215px;
      text-align: center;
      padding: 10px 14px;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      background: #f8fafc;
    }
    .letter-sig-title {
      font-size: 12.5px;
      font-weight: 900;
      color: #0f172a;
    }
    .letter-sig-name {
      font-size: 11.5px;
      font-weight: 800;
      color: #334155;
      margin-top: 2px;
    }
    .letter-sig-org {
      font-size: 10px;
      font-weight: 700;
      color: #64748b;
    }
    .letter-sig-img-wrap {
      height: 52px;
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 5px 0;
    }
    .letter-sig-img {
      max-height: 48px;
      max-width: 140px;
      object-fit: contain;
    }
    .letter-sig-placeholder {
      font-size: 10px;
      color: #94a3b8;
      border-bottom: 1px dotted #94a3b8;
      padding: 2px 12px;
    }
    .letter-sig-date {
      font-size: 10px;
      color: #64748b;
    }
    .letter-transcripts {
      margin-top: 14px;
      padding-top: 8px;
      border-top: 1px dashed #94a3b8;
      font-size: 11px;
      color: #334155;
      page-break-inside: avoid;
    }
    .letter-transcripts-title {
      font-weight: 900;
      color: #0f172a;
      margin-bottom: 4px;
    }
    .letter-transcripts-list {
      margin: 0;
      padding-right: 18px;
      line-height: 1.7;
    }
    .letter-attachments {
      margin-top: 8px;
      font-size: 11px;
      color: #475569;
    }
    .letter-bottom-footer {
      margin-top: 16px;
      padding-top: 8px;
      border-top: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 9.5px;
      color: #64748b;
    }
  `;

  const bodyHtml = `
    <div class="sheet-container a4-letterhead-sheet" dir="rtl">
      <div class="a4-letterhead-frame keep-together">
        <div>
          <div class="letter-top-banner">
            <span>سامانه جامع مدیریت و کنترل پروژه‌های عمرانی (همیار پروژه)</span>
            <span>سربرگ رسمی مکاتبات و دبیرخانه فنی و اداری (A4)</span>
          </div>

          <div class="letter-head-box keep-together">
            <div class="letter-head-right">
              <div class="letter-org-title">${escapeHtml(senderOrgDisplay)}</div>
              <div class="letter-org-sub">
                ${letter.scope === 'INTERNAL' ? 'مکاتبه رسمی درون‌سازمانی' : 'مکاتبه رسمی برون‌سازمانی'} (${letterTypeLabel})
              </div>
            </div>

            <div class="letter-head-center">بسمه تعالی</div>

            <div class="letter-head-left">
              <div class="letter-meta-row">
                <span class="letter-meta-lbl">شماره نامه:</span>
                <span class="letter-meta-val dir-ltr">${escapeHtml(letter.letterNumber || '---')}</span>
              </div>
              <div class="letter-meta-row">
                <span class="letter-meta-lbl">تاریخ:</span>
                <span class="letter-meta-val">${escapeHtml(letter.date || '---')}</span>
              </div>
              ${
                letter.indicatorNumber
                  ? `<div class="letter-meta-row">
                      <span class="letter-meta-lbl">اندیکاتور صادره:</span>
                      <span class="letter-meta-val dir-ltr">${escapeHtml(letter.indicatorNumber)}</span>
                    </div>`
                  : ''
              }
              ${
                letter.incomingIndicatorNumber
                  ? `<div class="letter-meta-row">
                      <span class="letter-meta-lbl">اندیکاتور وارده:</span>
                      <span class="letter-meta-val dir-ltr">${escapeHtml(letter.incomingIndicatorNumber)}</span>
                    </div>`
                  : ''
              }
              <div class="letter-meta-row">
                <span class="letter-meta-lbl">پیوست:</span>
                <span class="letter-meta-val">${
                  letter.hasAttachment || (letter.attachments && letter.attachments.length > 0)
                    ? `دارد (${letter.attachments?.length || 1} فایل)`
                    : 'ندارد'
                }</span>
              </div>
              <div class="letter-meta-row">
                <span class="letter-meta-lbl">اولویت / طبقه:</span>
                <span class="letter-meta-val">${priorityLabel} / ${confidentialityLabel}</span>
              </div>
            </div>
          </div>

          ${incomingStampHtml}

          <div class="letter-project-bar keep-together">
            <div><strong>پروژه:</strong> ${escapeHtml(projectTitle)}</div>
            <div><strong>کارفرما:</strong> ${escapeHtml(employerName)}</div>
            <div><strong>پیمانکار/مشاور:</strong> ${escapeHtml(contractorName)}</div>
          </div>

          <div class="letter-recipient-block keep-together">
            ${receiverOrgDisplay ? `<div class="letter-recv-org">${escapeHtml(receiverOrgDisplay)}</div>` : ''}
            <div class="letter-recv-job">${escapeHtml(receiverJobDisplay)}</div>
            ${receiverNameDisplay ? `<div class="letter-recv-name">${escapeHtml(receiverNameDisplay)}</div>` : ''}
            <div class="letter-subject-line">موضوع: ${escapeHtml(letter.subject || 'بدون موضوع')}</div>
            ${
              letter.attentionTo
                ? `<div class="letter-attention-line">(عطف به / پیرو: ${escapeHtml(letter.attentionTo)})</div>`
                : ''
            }
          </div>

          <div class="letter-body-content">${letter.content || '---'}</div>

          ${signatureBlockHtml}
          ${transcriptsHtml}
          ${attachmentsHtml}
        </div>

        <div class="letter-bottom-footer">
          <span>این سند به‌صورت دیجیتالی در دبیرخانه الکترونیک سامانه مدیریت پروژه‌های عمرانی صادر و ثبت گردیده است.</span>
          <span>قالب رسمی سربرگ A4</span>
        </div>
      </div>
    </div>
  `;

  const standaloneHtml = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800;900&display=swap" rel="stylesheet" />
  <style>
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: 'Vazirmatn', Tahoma, sans-serif;
      direction: rtl;
    }
    ${portalCss}
    @media screen {
      #hamyar-official-print-root {
        display: block !important;
      }
      .no-print-toolbar {
        position: sticky;
        top: 0;
        z-index: 9999;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 20px;
        background: #0f172a;
        color: #ffffff;
        font-family: 'Vazirmatn', Tahoma, sans-serif;
        border-bottom: 2px solid #f59e0b;
      }
      .no-print-toolbar-title {
        font-size: 13px;
        font-weight: 800;
      }
      .no-print-btn {
        background: #f59e0b;
        color: #0f172a;
        border: none;
        border-radius: 10px;
        padding: 7px 16px;
        font-family: 'Vazirmatn', Tahoma, sans-serif;
        font-size: 12px;
        font-weight: 900;
        cursor: pointer;
      }
    }
    @media print {
      .no-print-toolbar {
        display: none !important;
      }
    }
  </style>
</head>
<body>
  <div class="no-print-toolbar">
    <div class="no-print-toolbar-title">${escapeHtml(title)}</div>
    <button type="button" class="no-print-btn" onclick="window.focus(); window.print();">چاپ رسمی با مرورگر (Ctrl+P)</button>
  </div>
  <div id="hamyar-official-print-root" dir="rtl" style="display:block !important;">
    ${bodyHtml}
  </div>
</body>
</html>`;

  return {
    title,
    docCode,
    portalCss,
    bodyHtml,
    standaloneHtml,
    printableHtml: standaloneHtml,
  };
};

// ---------------------------------------------------------------------------
// 2. Meeting Minute Print Builder (Unified Official Report Engine)
// ---------------------------------------------------------------------------
export const buildMeetingMinuteReportParts = (
  meeting: PrintableMeetingData,
  activeProject: Project | undefined,
  orientation: OfficialPrintOrientation = 'portrait',
  includeDigitalSignatures: boolean = true,
): OfficialEstimateReportParts => {
  const projectTitle = activeProject?.title || 'پروژه عمرانی';
  const employerName =
    activeProject?.employerName ||
    (activeProject as any)?.employer ||
    'دستگاه اجرایی و کارفرما';
  const consultantName =
    activeProject?.consultantName ||
    (activeProject as any)?.consultant ||
    'دستگاه نظارت و مشاور';
  const contractorName =
    activeProject?.contractorName ||
    (activeProject as any)?.contractor ||
    'سازمان پیمانکار';

  const meetingTypeLabel =
    meeting.meetingType === 'SITE_COORDINATION'
      ? 'هماهنگی کارگاهی و اجرایی'
      : meeting.meetingType === 'TECHNICAL'
        ? 'فنی و مهندسی'
        : meeting.meetingType === 'EXECUTIVE'
          ? 'مدیریتی و کارفرمایی'
          : meeting.meetingType === 'HSE'
            ? 'کمیته ایمنی، بهداشت و محیط‌زیست (HSE)'
            : meeting.meetingType === 'CLAIM_DISPUTE'
              ? 'بررسی ادعا و حل اختلاف'
              : meeting.meetingType === 'HANDOVER'
                ? 'تحویل موقت / قطعی و راه‌اندازی'
                : meeting.meetingType || 'هماهنگی عمومی پروژه';

  const structuredItems: MeetingDecisionItem[] =
    meeting.structuredDecisions && meeting.structuredDecisions.length > 0
      ? meeting.structuredDecisions
      : (meeting.decisions || []).map((d, idx) => ({
          id: `item-${idx}`,
          itemNumber: idx + 1,
          description: d,
          actionParty: 'ارکان ذیربط پروژه',
          deadline: 'طبق برنامه زمان‌بندی',
          priority: 'MEDIUM',
          status: 'PENDING',
        }));

  const attendeesList: MeetingAttendeeItem[] =
    meeting.attendeeList && meeting.attendeeList.length > 0
      ? meeting.attendeeList
      : (meeting.attendees || []).map((att) => ({
          name: att,
          role: 'نماینده حاضر',
          organization: att.includes('کارفرما')
            ? employerName
            : att.includes('مشاور')
              ? consultantName
              : contractorName,
          attendanceStatus: 'PRESENT',
          requiresSignature: true,
        }));

  const minuteNum =
    meeting.minuteNumber ||
    `MOM-${String(meeting.id || '').replace('meet_', '').substring(0, 6)}`;

  const isLockedOrFinal =
    Boolean(meeting.isFinalFrozen) ||
    String(meeting.status) === 'APPROVED_FINAL';

  const getAttendeeOrgGroup = (
    att: MeetingAttendeeItem,
  ): 'CONTRACTOR' | 'CONSULTANT' | 'EMPLOYER' | 'OTHER' => {
    if (att.orgType === 'CONTRACTOR' || att.orgType === 'SUB_CONTRACTOR')
      return 'CONTRACTOR';
    if (att.orgType === 'CONSULTANT') return 'CONSULTANT';
    if (att.orgType === 'EMPLOYER') return 'EMPLOYER';
    if (att.orgType === 'GUEST') return 'OTHER';
    const org = (att.organization || '').toLowerCase();
    const role = (att.role || '').toLowerCase();
    if (
      org.includes('پیمانکار') ||
      (contractorName && org.includes(contractorName.toLowerCase())) ||
      role.includes('پیمانکار')
    )
      return 'CONTRACTOR';
    if (
      org.includes('مشاور') ||
      org.includes('نظارت') ||
      (consultantName && org.includes(consultantName.toLowerCase())) ||
      role.includes('مشاور') ||
      role.includes('ناظر')
    )
      return 'CONSULTANT';
    if (
      org.includes('کارفرما') ||
      (employerName && org.includes(employerName.toLowerCase())) ||
      role.includes('کارفرما')
    )
      return 'EMPLOYER';
    return 'OTHER';
  };

  const normalizePrintMatchText = (val?: string): string =>
    String(val || '')
      .replace(/[\u200C\u200B]/g, ' ')
      .replace(/[ي]/g, 'ی')
      .replace(/[ك]/g, 'ک')
      .replace(/[آأإ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/^(مهندس|دکتر|آقای|خانم|سرکار\s+خانم|استاد)\s+/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

  const formatPrintSigDateTime = (raw?: string | number): string => {
    if (!raw) return '';
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) return '';
      if (trimmed.includes('/')) return trimmed;
    }
    return formatSignatureDate(raw);
  };

  const resolvePrintOrgSignatureFallback = (
    att: MeetingAttendeeItem,
    group: 'CONTRACTOR' | 'CONSULTANT' | 'EMPLOYER' | 'OTHER',
    resolvedUserId?: string,
    resolvedName?: string,
    resolvedRole?: string,
  ): { signed?: boolean; signature?: string; signedAt?: string } | null => {
    const orgSigs: any = meeting.orgSignatures;
    if (!orgSigs || typeof orgSigs !== 'object') return null;

    const orgKey =
      group === 'EMPLOYER'
        ? 'employer'
        : group === 'CONSULTANT'
          ? 'consultant'
          : group === 'CONTRACTOR'
            ? 'contractor'
            : null;
    if (!orgKey || !orgSigs[orgKey]) return null;

    const slots = [
      { key: 'projectManager', data: orgSigs[orgKey]?.projectManager },
      { key: 'workshopManager', data: orgSigs[orgKey]?.workshopManager },
    ].filter((s) => s.data && (s.data.signed || s.data.signature));

    if (slots.length === 0) return null;

    const targetId = att.userId || resolvedUserId;
    const targetNormName = normalizePrintMatchText(resolvedName || att.name);
    const roleLower = `${att.role || ''} ${resolvedRole || ''}`.toLowerCase();

    for (const slot of slots) {
      if (targetId && slot.data.userId && slot.data.userId === targetId) {
        return slot.data;
      }
      const slotNormName = normalizePrintMatchText(slot.data.name);
      if (targetNormName && slotNormName && slotNormName === targetNormName) {
        return slot.data;
      }
      if (
        slot.key === 'projectManager' &&
        (roleLower.includes('مدیر پروژه') || roleLower.includes('مدیرپروژه'))
      ) {
        return slot.data;
      }
      if (
        slot.key === 'workshopManager' &&
        (roleLower.includes('سرپرست کارگاه') ||
          roleLower.includes('رئیس کارگاه') ||
          roleLower.includes('سرپرست نظارت') ||
          roleLower.includes('ناظر مقیم'))
      ) {
        return slot.data;
      }
    }
    return null;
  };

  const resolvePrintAttendeeInfo = (att: MeetingAttendeeItem) => {
    const isGuestNoSig =
      Boolean(att.isManualGuest) ||
      (!att.userId && att.requiresSignature === false);
    const orgGroup = getAttendeeOrgGroup(att);

    const identity = !isGuestNoSig
      ? resolveFullUserIdentity(
          {
            id: att.userId,
            userId: att.userId,
            personnelId: att.personnelId,
            fullName: att.name,
            jobTitle: att.role,
            orgName: att.organization,
          },
          {
            name: att.name,
            title: att.role,
            orgName: att.organization,
          },
        )
      : null;

    const name = isGuestNoSig
      ? att.name || 'مدعو جلسه'
      : identity?.fullName || att.name || 'نماینده حاضر';
    const role = isGuestNoSig
      ? att.role || 'مدعو / کارشناس مهمان'
      : identity?.jobTitle || att.role || 'نماینده رسمی';
    const organization = isGuestNoSig
      ? att.organization || 'مدعو خارج از چارت'
      : identity?.orgName ||
        att.organization ||
        (orgGroup === 'EMPLOYER'
          ? employerName
          : orgGroup === 'CONSULTANT'
            ? consultantName
            : orgGroup === 'CONTRACTOR'
              ? contractorName
              : 'ارکان پروژه');

    const orgSigMatch = !isGuestNoSig
      ? resolvePrintOrgSignatureFallback(
          att,
          orgGroup,
          identity?.userId,
          name,
          role,
        )
      : null;

    const signed =
      Boolean(att.signed) ||
      Boolean(orgSigMatch?.signed) ||
      (isLockedOrFinal && !isGuestNoSig);

    const signature = includeDigitalSignatures
      ? isGuestNoSig
        ? att.signed
          ? att.signature
          : undefined
        : att.signature ||
          orgSigMatch?.signature ||
          identity?.signature ||
          HRService.getUserSignature({
            id: att.userId || identity?.userId,
            personnelId: att.personnelId,
            fullName: name,
            signature: att.signature,
          })
      : undefined;

    const signedAt = formatPrintSigDateTime(
      att.signedAt || orgSigMatch?.signedAt,
    );

    return {
      isGuestNoSig,
      orgGroup,
      name,
      role,
      organization,
      signed,
      signature,
      signedAt,
    };
  };

  const renderSignatureCellHtml = (att: MeetingAttendeeItem) => {
    if (att.attendanceStatus === 'ABSENT') {
      return `<span class="mom-badge-absent">غایب (عدم حضور)</span>`;
    }
    const info = resolvePrintAttendeeInfo(att);

    if (info.isGuestNoSig) {
      if (info.signed) {
        return `
          <div class="mom-sig-cell">
            ${info.signature ? `<img src="${info.signature}" alt="امضا" class="mom-sig-thumb" />` : ''}
            <span class="mom-badge-signed">✓ امضا شده (در محل جلسه)${info.signedAt ? ` - ${escapeHtml(info.signedAt)}` : ''}</span>
          </div>
        `;
      }
      return `<span class="mom-badge-guest">امضای فیزیکی (نسخه چاپی)</span>`;
    }

    if (info.signed) {
      return `
        <div class="mom-sig-cell">
          ${info.signature ? `<img src="${info.signature}" alt="امضا" class="mom-sig-thumb" />` : ''}
          <span class="mom-badge-signed">✓ امضا شده${info.signedAt ? ` (${escapeHtml(info.signedAt)})` : ''}</span>
        </div>
      `;
    }
    return `<span class="mom-badge-pending">در انتظار امضا</span>`;
  };

  const contractorAtts = attendeesList.filter(
    (a) => getAttendeeOrgGroup(a) === 'CONTRACTOR' && a.attendanceStatus !== 'ABSENT',
  );
  const consultantAtts = attendeesList.filter(
    (a) => getAttendeeOrgGroup(a) === 'CONSULTANT' && a.attendanceStatus !== 'ABSENT',
  );
  const employerAtts = attendeesList.filter(
    (a) => getAttendeeOrgGroup(a) === 'EMPLOYER' && a.attendanceStatus !== 'ABSENT',
  );
  const otherAtts = attendeesList.filter(
    (a) => getAttendeeOrgGroup(a) === 'OTHER' && a.attendanceStatus !== 'ABSENT',
  );

  const participatingNames = [
    employerAtts.length > 0 ? 'کارفرما' : null,
    consultantAtts.length > 0 ? 'مشاور' : null,
    contractorAtts.length > 0 ? 'پیمانکار' : null,
  ].filter(Boolean) as string[];

  const structureTitle =
    participatingNames.length > 0
      ? `صورت‌جلسه رسمی کارگاهی (${participatingNames.join(' - ')})`
      : 'صورت‌جلسه رسمی کارگاهی و پیگیری مصوبات';

  const flatSignerEntries: {
    pillarLabel: string;
    att: MeetingAttendeeItem;
  }[] = [
    ...contractorAtts.map((att) => ({
      pillarLabel: 'نماینده پیمانکار',
      att,
    })),
    ...consultantAtts.map((att) => ({
      pillarLabel: 'نماینده مشاور و نظارت',
      att,
    })),
    ...employerAtts.map((att) => ({
      pillarLabel: 'نماینده کارفرما',
      att,
    })),
    ...otherAtts.map((att) => ({
      pillarLabel: 'مدعو جلسه',
      att,
    })),
  ];

  const signersGridColsCss =
    flatSignerEntries.length <= 1
      ? 'minmax(0, 220px)'
      : flatSignerEntries.length === 2
        ? 'repeat(2, minmax(0, 1fr))'
        : flatSignerEntries.length === 3
          ? 'repeat(3, minmax(0, 1fr))'
          : 'repeat(4, minmax(0, 1fr))';

  const pillarsHtmlList: string[] = flatSignerEntries.map(
    ({ pillarLabel, att }) => {
      const s = resolvePrintAttendeeInfo(att);
      const shortDate = s.signedAt ? formatSignatureDate(s.signedAt) : '';
      return `
        <div class="mom-signer-box keep-together">
          <div class="mom-signer-head">
            <div class="mom-signer-pillar">${escapeHtml(s.isGuestNoSig ? 'مدعو جلسه' : pillarLabel)}</div>
            <div class="mom-signer-org">${escapeHtml(s.organization)}</div>
          </div>
          <div class="mom-signer-role">${escapeHtml(s.role)}</div>
          <div class="mom-signer-body">
            ${
              s.signed
                ? s.signature
                  ? `<img src="${s.signature}" alt="امضا" class="mom-signer-img" />`
                  : `<div class="mom-signer-stamp">${s.isGuestNoSig ? '✓ امضا در جلسه' : '✓ امضای الکترونیک'}</div>`
                : s.isGuestNoSig
                  ? `<div class="mom-signer-empty mom-signer-physical">محل مهر و امضای فیزیکی</div>`
                  : `<div class="mom-signer-empty mom-signer-waiting">محل مهر و امضا</div>`
            }
          </div>
          <div class="mom-signer-foot">
            <div class="mom-signer-name">${escapeHtml(s.name)}</div>
            ${
              s.signed
                ? `<div class="mom-signer-status-ok">✓ ${escapeHtml(shortDate || 'امضا شده')}</div>`
                : `<div class="mom-signer-status-wait">${s.isGuestNoSig ? 'امضای فیزیکی' : 'در انتظار امضا'}</div>`
            }
          </div>
        </div>
      `;
    },
  );

  const docCode = `MOM-${minuteNum.replace(/\s+/g, '-')}`;
  const title = `${structureTitle} - ${meeting.title || minuteNum}`;

  const portalCss = `
    @page {
      size: A4 portrait;
      margin: 10mm;
    }
    @media print {
      body > *:not(#hamyar-official-print-root) {
        display: none !important;
      }
      #hamyar-official-print-root {
        display: block !important;
        position: static !important;
        width: 100% !important;
        background: #ffffff !important;
      }
    }
    .sheet-container.a4-mom-sheet {
      width: 100%;
      max-width: 194mm;
      margin: 0 auto;
      padding: 10px 14px;
      background: #ffffff;
      box-sizing: border-box;
      font-family: 'Vazirmatn', Tahoma, sans-serif;
      color: #0f172a;
      direction: rtl;
    }
    .a4-mom-frame {
      border: 2.5px solid #0f172a !important;
      border-radius: 6px;
      padding: 14px 18px;
      min-height: 242mm;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      background: #ffffff;
      box-sizing: border-box;
    }
    .block-gap {
      margin-bottom: 10px;
    }
    .keep-together {
      page-break-inside: avoid;
    }
    .section-bar {
      background: #0f172a;
      color: #ffffff;
      font-size: 10.5px;
      font-weight: 900;
      padding: 4px 10px;
      border-radius: 4px 4px 0 0;
    }
    .formal-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 10px;
      border: 1.5px solid #0f172a;
    }
    .formal-table th {
      background: #e2e8f0;
      color: #0f172a;
      font-weight: 900;
      padding: 5px 6px;
      border: 1px solid #0f172a;
      text-align: center;
    }
    .formal-table td {
      padding: 4px 6px;
      border: 1px solid #64748b;
      vertical-align: middle;
    }
    .spec-lbl {
      background: #f1f5f9;
      font-weight: 800;
      color: #334155;
      width: 16%;
    }
    .spec-val {
      color: #0f172a;
      width: 17%;
    }
    .center-cell {
      text-align: center;
    }
    .desc-cell {
      text-align: right;
    }
    .strong {
      font-weight: 800;
    }
    .mono-code {
      font-family: monospace;
      direction: ltr;
      display: inline-block;
    }
    .resolution-box {
      border: 1.5px solid #0f172a;
      border-top: none;
      padding: 7px 10px;
      font-size: 10px;
      line-height: 1.75;
      background: #f8fafc;
    }
    .mom-top-banner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 9.5px;
      font-weight: 700;
      color: #475569;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 5px;
      margin-bottom: 8px;
    }
    .mom-header-grid {
      display: grid;
      grid-template-columns: 1fr 1.25fr 1fr;
      border: 1.5px solid #0f172a;
      border-radius: 6px;
      background: #f8fafc;
      margin-bottom: 10px;
      overflow: hidden;
    }
    .mom-header-right {
      padding: 8px 10px;
      border-left: 1px solid #cbd5e1;
      font-size: 10px;
      line-height: 1.65;
    }
    .mom-header-center {
      padding: 8px 10px;
      text-align: center;
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      border-left: 1px solid #cbd5e1;
    }
    .mom-header-left {
      padding: 8px 10px;
      font-size: 10px;
      line-height: 1.65;
    }
    .mom-besm {
      font-size: 10px;
      font-weight: 800;
      color: #475569;
      margin-bottom: 2px;
    }
    .mom-main-title {
      font-size: 13px;
      font-weight: 900;
      color: #0f172a;
    }
    .mom-sub-title {
      font-size: 10.5px;
      font-weight: 800;
      color: #1e3a8a;
      margin-top: 3px;
    }
    .mom-meta-row {
      display: flex;
      justify-content: space-between;
      border-bottom: 1px dashed #cbd5e1;
      padding: 1px 0;
    }
    .mom-meta-row:last-child {
      border-bottom: none;
    }
    .mom-sig-cell {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
    }
    .mom-sig-thumb {
      max-height: 24px;
      max-width: 75px;
      object-fit: contain;
    }
    .mom-badge-signed {
      font-size: 9px;
      font-weight: 900;
      color: #065f46;
      background: #d1fae5;
      border: 1px solid #6ee7b7;
      padding: 1px 5px;
      border-radius: 4px;
    }
    .mom-badge-pending {
      font-size: 9px;
      font-weight: 800;
      color: #92400e;
      background: #fef3c7;
      border: 1px solid #fcd34d;
      padding: 1px 5px;
      border-radius: 4px;
    }
    .mom-badge-guest {
      font-size: 9px;
      font-weight: 700;
      color: #475569;
      background: #f1f5f9;
      border: 1px solid #cbd5e1;
      padding: 1px 5px;
      border-radius: 4px;
    }
    .mom-badge-absent {
      font-size: 9px;
      font-weight: 800;
      color: #991b1b;
      background: #fee2e2;
      border: 1px solid #fca5a5;
      padding: 1px 5px;
      border-radius: 4px;
    }
    .mom-pillars-grid {
      display: grid;
      grid-template-columns: ${signersGridColsCss};
      gap: 7px;
      margin-top: 7px;
    }
    .mom-signer-box {
      border: 1.5px solid #0f172a;
      border-radius: 5px;
      overflow: hidden;
      text-align: center;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 112px;
      background: #ffffff;
      page-break-inside: avoid;
    }
    .mom-signer-head {
      background: #f1f5f9;
      border-bottom: 1px solid #0f172a;
      padding: 4px 5px;
    }
    .mom-signer-pillar {
      font-size: 8.5px;
      font-weight: 900;
      color: #0f172a;
      line-height: 1.35;
      word-break: break-word;
    }
    .mom-signer-org {
      font-size: 7.5px;
      font-weight: 700;
      color: #334155;
      line-height: 1.35;
      word-break: break-word;
      margin-top: 1px;
    }
    .mom-signer-role {
      background: #f8fafc;
      font-size: 8px;
      font-weight: 800;
      color: #1e293b;
      border-bottom: 1px dotted #cbd5e1;
      padding: 3px 5px;
      line-height: 1.35;
      word-break: break-word;
    }
    .mom-signer-body {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 5px 6px;
      min-height: 48px;
      overflow: hidden;
      box-sizing: border-box;
    }
    .mom-signer-img {
      display: block;
      max-height: 44px;
      max-width: 100%;
      width: auto;
      height: auto;
      object-fit: contain;
      margin: 0 auto;
    }
    .mom-signer-stamp {
      font-size: 8px;
      font-weight: 900;
      color: #065f46;
      background: #ecfdf5;
      border: 1px solid #6ee7b7;
      padding: 2px 5px;
      border-radius: 4px;
    }
    .mom-signer-empty {
      font-size: 7.5px;
      font-weight: 700;
      color: #64748b;
      width: 94%;
      padding: 6px 4px;
      border-radius: 4px;
      text-align: center;
    }
    .mom-signer-physical {
      border: 1px dashed #64748b;
      background: #f8fafc;
      color: #475569;
    }
    .mom-signer-waiting {
      color: #94a3b8;
    }
    .mom-signer-foot {
      background: #f8fafc;
      border-top: 1px dotted #cbd5e1;
      padding: 3px 5px;
    }
    .mom-signer-name {
      font-size: 9px;
      font-weight: 900;
      color: #0f172a;
      line-height: 1.35;
      word-break: break-word;
    }
    .mom-signer-status-ok {
      font-family: monospace;
      font-size: 7.5px;
      font-weight: 800;
      color: #065f46;
      margin-top: 1px;
    }
    .mom-signer-status-wait {
      font-size: 7.5px;
      font-weight: 700;
      color: #64748b;
      margin-top: 1px;
    }
    .mom-bottom-footer {
      margin-top: 12px;
      padding-top: 6px;
      border-top: 1px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 9px;
      color: #64748b;
    }
  `;

  const bodyHtml = `
    <div class="sheet-container a4-mom-sheet" dir="rtl">
      <div class="a4-mom-frame">
        <div>
          <div class="mom-top-banner">
            <span>سامانه جامع مدیریت و کنترل پروژه‌های عمرانی (همیار پروژه)</span>
            <span>فرم رسمی صورت‌جلسه کارگاهی و پیگیری مصوبات (A4)</span>
          </div>

          <div class="mom-header-grid keep-together">
            <div class="mom-header-right">
              <div><strong>پروژه:</strong> ${escapeHtml(projectTitle)}</div>
              <div><strong>کارفرما:</strong> ${escapeHtml(employerName)}</div>
              <div><strong>مشاور:</strong> ${escapeHtml(consultantName)}</div>
              <div><strong>پیمانکار:</strong> ${escapeHtml(contractorName)}</div>
            </div>
            <div class="mom-header-center">
              <div class="mom-besm">بسمه تعالی</div>
              <div class="mom-main-title">${escapeHtml(structureTitle)}</div>
              <div class="mom-sub-title">موضوع: ${escapeHtml(meeting.title || 'جلسه هماهنگی کارگاهی')}</div>
            </div>
            <div class="mom-header-left">
              <div class="mom-meta-row">
                <span>شماره صورت‌جلسه:</span>
                <strong class="mono-code">${escapeHtml(minuteNum)}</strong>
              </div>
              <div class="mom-meta-row">
                <span>تاریخ و ساعت:</span>
                <strong>${escapeHtml(meeting.date || '---')} (${escapeHtml(meeting.time || '۰۹:۳۰')})</strong>
              </div>
              <div class="mom-meta-row">
                <span>محل تشکیل:</span>
                <strong>${escapeHtml(meeting.location || 'کارگاه پروژه')}</strong>
              </div>
              <div class="mom-meta-row">
                <span>نوع جلسه:</span>
                <strong>${escapeHtml(meetingTypeLabel)}</strong>
              </div>
            </div>
          </div>

          <section class="keep-together block-gap">
            <div class="section-bar">۱. ارکان اداره جلسه و وضعیت سند</div>
            <table class="formal-table compact-table">
              <tbody>
                <tr>
                  <td class="spec-lbl">رئیس / مدیر جلسه</td>
                  <td class="spec-val strong">${escapeHtml(meeting.chairperson || 'نماینده کارفرما / مشاور')}</td>
                  <td class="spec-lbl">دبیر / تنظیم‌کننده</td>
                  <td class="spec-val strong">${escapeHtml(meeting.secretary || meeting.recordedBy || 'دفتر فنی پروژه')}</td>
                  <td class="spec-lbl">وضعیت نهایی سند</td>
                  <td class="spec-val strong">${isLockedOrFinal ? 'مصوب قطعی و قفل‌شده' : 'در جریان امضا و تایید'}</td>
                </tr>
              </tbody>
            </table>
          </section>

          ${
            meeting.agenda && meeting.agenda.length > 0
              ? `
            <section class="keep-together block-gap">
              <div class="section-bar">۲. دستور کار و محورهای مورد بحث جلسه (${meeting.agenda.length} بند)</div>
              <div class="resolution-box">
                ${meeting.agenda.map((ag, idx) => `${idx + 1}. ${escapeHtml(ag)}`).join('<br/>')}
              </div>
            </section>
          `
              : ''
          }

          <section class="keep-together block-gap">
            <div class="section-bar">۳. فهرست حاضرین در جلسه و وضعیت امضا (${attendeesList.filter((a) => a.attendanceStatus !== 'ABSENT').length} نفر حاضر)</div>
            <table class="formal-table compact-table">
              <thead>
                <tr>
                  <th style="width:32px;">ردیف</th>
                  <th>نام و نام خانوادگی</th>
                  <th>سمت سازمانی / نقش در جلسه</th>
                  <th>سازمان / رکن</th>
                  <th style="width:68px;">وضعیت حضور</th>
                  <th style="width:115px;">امضای دیجیتال</th>
                </tr>
              </thead>
              <tbody>
                ${
                  attendeesList.length === 0
                    ? `<tr><td colspan="6" class="center-cell">حاضرین ثبت نشده‌اند</td></tr>`
                    : attendeesList
                        .map((att, idx) => {
                          const info = resolvePrintAttendeeInfo(att);
                          return `
                    <tr>
                      <td class="center-cell">${(idx + 1).toLocaleString('fa-IR')}</td>
                      <td class="desc-cell strong">${escapeHtml(info.name)}</td>
                      <td class="center-cell">${escapeHtml(info.role)}</td>
                      <td class="center-cell">${escapeHtml(info.organization)}</td>
                      <td class="center-cell strong">${att.attendanceStatus === 'ABSENT' ? 'غایب' : att.attendanceStatus === 'EXCUSED' ? 'غیبت موجه' : 'حاضر'}</td>
                      <td class="center-cell">${renderSignatureCellHtml(att)}</td>
                    </tr>
                  `;
                        })
                        .join('')
                }
              </tbody>
            </table>
          </section>

          <section class="block-gap">
            <div class="section-bar">۴. تصمیمات، تکالیف و مصوبات لازم‌الاجرا (${structuredItems.length} بند)</div>
            <table class="formal-table compact-table">
              <thead>
                <tr>
                  <th style="width:34px;">بند</th>
                  <th>شرح مصوبه و اقدام توافق‌شده</th>
                  <th style="width:125px;">مسئول پیگیری / اقدام</th>
                  <th style="width:82px;">مهلت اقدام</th>
                  <th style="width:62px;">اولویت</th>
                  <th style="width:74px;">وضعیت</th>
                </tr>
              </thead>
              <tbody>
                ${
                  structuredItems.length === 0
                    ? `<tr><td colspan="6" class="center-cell">مصوبه‌ای ثبت نشده است</td></tr>`
                    : structuredItems
                        .map(
                          (item, idx) => `
                    <tr>
                      <td class="center-cell strong">${item.itemNumber || (idx + 1).toLocaleString('fa-IR')}</td>
                      <td class="desc-cell">${escapeHtml(item.description)}</td>
                      <td class="center-cell strong">${escapeHtml(item.actionParty || 'ارکان پروژه')}</td>
                      <td class="center-cell">${escapeHtml(item.deadline || 'طبق برنامه')}</td>
                      <td class="center-cell">${item.priority === 'CRITICAL' ? 'بحرانی' : item.priority === 'HIGH' ? 'فوری' : item.priority === 'LOW' ? 'عادی' : 'متوسط'}</td>
                      <td class="center-cell strong">${item.status === 'COMPLETED' ? 'انجام شد' : item.status === 'IN_PROGRESS' ? 'در حال انجام' : 'در دست اقدام'}</td>
                    </tr>
                  `,
                        )
                        .join('')
                }
              </tbody>
            </table>
          </section>

          ${
            meeting.nextMeetingDate ||
            meeting.notes ||
            meeting.nextMeetingAgendas?.length ||
            meeting.nextMeetingAgenda
              ? `
            <section class="keep-together block-gap">
              <div class="section-bar">۵. برنامه جلسه آتی و ملاحظات تکمیلی</div>
              <div class="resolution-box">
                ${meeting.nextMeetingDate ? `<div><strong>تاریخ جلسه آتی:</strong> ${escapeHtml(meeting.nextMeetingDate)}${meeting.nextMeetingLocation ? ` — محل تشکیل: ${escapeHtml(meeting.nextMeetingLocation)}` : ''}</div>` : ''}
                ${
                  meeting.nextMeetingAgendas && meeting.nextMeetingAgendas.length > 0
                    ? `<div><strong>دستور کار جلسه آتی:</strong> ${meeting.nextMeetingAgendas.map((ag, idx) => `${idx + 1}. ${escapeHtml(ag)}`).join(' | ')}</div>`
                    : meeting.nextMeetingAgenda
                      ? `<div><strong>دستور کار جلسه آتی:</strong> ${escapeHtml(meeting.nextMeetingAgenda)}</div>`
                      : ''
                }
                ${meeting.notes ? `<div><strong>ملاحظات دبیرخانه:</strong> ${escapeHtml(meeting.notes)}</div>` : ''}
              </div>
            </section>
          `
              : ''
          }

          <section class="keep-together block-gap">
            <div class="section-bar">۶. تاییدات و امضای رسمی نمایندگان ارکان جلسه (${escapeHtml(structureTitle)})</div>
            <div class="mom-pillars-grid">
              ${pillarsHtmlList.join('')}
            </div>
          </section>
        </div>

        <div class="mom-bottom-footer">
          <span>این صورت‌جلسه در دبیرخانه فنی و سامانه مدیریت پروژه‌های عمرانی ثبت و امضاهای دیجیتال آن راستی‌آزمایی گردیده است.</span>
          <span>کد سند: ${escapeHtml(docCode)}</span>
        </div>
      </div>
    </div>
  `;

  const standaloneHtml = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800;900&display=swap" rel="stylesheet" />
  <style>
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: 'Vazirmatn', Tahoma, sans-serif;
      direction: rtl;
    }
    ${portalCss}
    @media screen {
      #hamyar-official-print-root {
        display: block !important;
      }
      .no-print-toolbar {
        position: sticky;
        top: 0;
        z-index: 9999;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 20px;
        background: #0f172a;
        color: #ffffff;
        font-family: 'Vazirmatn', Tahoma, sans-serif;
        border-bottom: 2px solid #f59e0b;
      }
      .no-print-toolbar-title {
        font-size: 13px;
        font-weight: 800;
      }
      .no-print-btn {
        background: #f59e0b;
        color: #0f172a;
        border: none;
        border-radius: 10px;
        padding: 7px 16px;
        font-family: 'Vazirmatn', Tahoma, sans-serif;
        font-size: 12px;
        font-weight: 900;
        cursor: pointer;
      }
    }
    @media print {
      .no-print-toolbar {
        display: none !important;
      }
    }
  </style>
</head>
<body>
  <div class="no-print-toolbar">
    <div class="no-print-toolbar-title">${escapeHtml(title)}</div>
    <button type="button" class="no-print-btn" onclick="window.focus(); window.print();">چاپ رسمی با مرورگر (Ctrl+P)</button>
  </div>
  <div id="hamyar-official-print-root" dir="rtl" style="display:block !important;">
    ${bodyHtml}
  </div>
</body>
</html>`;

  return {
    title,
    docCode,
    portalCss,
    bodyHtml,
    standaloneHtml,
    printableHtml: standaloneHtml,
  };
};

// ---------------------------------------------------------------------------
// 3. Contract Datasheet Print Builder (Unified Official Report Engine)
// ---------------------------------------------------------------------------
export const buildContractDatasheetReportParts = (
  p: Project,
  orientation: OfficialPrintOrientation = 'portrait',
  includeDigitalSignatures: boolean = true,
): OfficialEstimateReportParts => {
  const initialBudget = Number(p.initialBudget || 0);
  const revisionsDelta = (p.revisions || []).reduce(
    (s, r) => s + Number(r.amountDifference || 0),
    0,
  );
  const positiveRevs = (p.revisions || []).reduce(
    (s, r) => s + Math.max(0, Number(r.amountDifference || 0)),
    0,
  );
  const negativeRevs = (p.revisions || []).reduce(
    (s, r) => s + Math.min(0, Number(r.amountDifference || 0)),
    0,
  );
  const currentCeiling = initialBudget + revisionsDelta;
  const baseBudget = initialBudget || 1;
  const positivePct = Number(((positiveRevs / baseBudget) * 100).toFixed(1));
  const negativePct = Number(((Math.abs(negativeRevs) / baseBudget) * 100).toFixed(1));
  const maxCeiling25 = Math.round(initialBudget * 1.25);

  let certifiedWork = 0;
  const cbsStmts = readJsonArray<any>('hamyar_cbs_statements').filter(
    (s) => String(s.projectId) === String(p.id),
  );
  if (cbsStmts.length > 0) {
    certifiedWork = Math.max(
      ...cbsStmts.map((s) => Number(s.cumulativeAmount || s.grossAmount || 0)),
      0,
    );
  }
  if (certifiedWork === 0) {
    const regStmts = readJsonArray<any>('hamyar_statements').filter(
      (s) => String(s.projectId) === String(p.id),
    );
    if (regStmts.length > 0) {
      certifiedWork = Math.max(
        ...regStmts.map((s) => Number(s.netAmount || s.grossAmount || 0)),
        0,
      );
    }
  }

  const remainingBacklog = Math.max(0, currentCeiling - certifiedWork);
  const advancePct =
    p.advancePaymentPercent !== undefined ? Number(p.advancePaymentPercent) : 20;
  const retentionPct =
    p.performanceBondPercent !== undefined
      ? Number(p.performanceBondPercent)
      : p.goodPerformanceRetentionPercent !== undefined
        ? Number(p.goodPerformanceRetentionPercent)
        : 10;
  const insurancePct =
    p.insurancePercent !== undefined ? Number(p.insurancePercent) : 5;
  const taxPct = p.isTaxExempt
    ? 0
    : p.taxPercent !== undefined
      ? Number(p.taxPercent)
      : 10;

  const advanceAmount = Math.round((initialBudget * advancePct) / 100);
  const retentionAmount = Math.round((currentCeiling * retentionPct) / 100);
  const insuranceAmount = Math.round((currentCeiling * insurancePct) / 100);
  const taxAmount = Math.round((currentCeiling * taxPct) / 100);

  const today = getTodayShamsi();
  const startDate = p.startDate || today;
  const initialEndDate = p.endDate || addDaysToShamsiDate(startDate, 365);
  const initialDuration = calculateShamsiDayDiff(startDate, initialEndDate) || 365;
  const extensionDays = (p.revisions || []).reduce(
    (s, r) => s + Number(r.durationDifference || 0),
    0,
  );
  const totalDuration = Math.max(1, initialDuration + extensionDays);
  const currentEndDate =
    extensionDays !== 0 && p.endDate
      ? addDaysToShamsiDate(p.endDate, extensionDays)
      : initialEndDate;

  let plannedProgress = 0;
  let actualProgress = 0;
  const projActs = readJsonArray<any>('hamyar_planning_activities').filter(
    (a) => String(a.projectId) === String(p.id),
  );
  if (projActs.length > 0) {
    const totalW =
      projActs.reduce((s, a) => s + (Number(a.weightPercent) || 0), 0) || 100;
    plannedProgress = Number(
      (
        projActs.reduce(
          (s, a) =>
            s + (Number(a.plannedProgress) || 0) * (Number(a.weightPercent) || 0),
          0,
        ) / totalW
      ).toFixed(1),
    );
    actualProgress = Number(
      (
        projActs.reduce(
          (s, a) =>
            s + (Number(a.actualProgress) || 0) * (Number(a.weightPercent) || 0),
          0,
        ) / totalW
      ).toFixed(1),
    );
  }
  const spi =
    plannedProgress > 0
      ? Number((actualProgress / plannedProgress).toFixed(2))
      : 1.0;

  const cur = p.currency || 'ریال';
  const wbsList =
    p.wbsScheduleMapping && p.wbsScheduleMapping.length > 0
      ? p.wbsScheduleMapping
      : p.cbsMapping || [];

  const innerSectionsHtml = `
    <section class="keep-together block-gap">
      <div class="section-bar">۱. ارکان ذینفع و نقاط عطف زمانی پیمان (Contract Stakeholders & Milestones)</div>
      <table class="formal-table compact-table">
        <tbody>
          <tr>
            <td class="spec-lbl">تاریخ ابلاغ / تحویل کارگاه</td>
            <td class="spec-val">${escapeHtml(p.issueDate || p.startDate || '—')} / ${escapeHtml(p.siteDeliveryDate || '—')}</td>
            <td class="spec-lbl">تاریخ شروع و پایان اولیه</td>
            <td class="spec-val">${escapeHtml(p.startDate || '—')} الی ${escapeHtml(p.endDate || '—')} (${initialDuration.toLocaleString('fa-IR')} روز)</td>
          </tr>
          <tr>
            <td class="spec-lbl">پایان جاری (با تمدید)</td>
            <td class="spec-val">${escapeHtml(currentEndDate)} (مدت کل: ${totalDuration.toLocaleString('fa-IR')} روز | تمدید: +${extensionDays.toLocaleString('fa-IR')} روز)</td>
            <td class="spec-lbl">تحویل موقت / قطعی</td>
            <td class="spec-val">${escapeHtml(p.tempDeliveryDate || 'در جریان')} / ${escapeHtml(p.finalDeliveryDate || 'در جریان')} (تضمین: ${p.guaranteePeriodMonths || 12} ماه)</td>
          </tr>
          <tr>
            <td class="spec-lbl">الگوی قراردادی / محل اجرا</td>
            <td class="spec-val">${escapeHtml(String(p.contractType || 'فهرست بهایی'))} — ${escapeHtml(p.location || '—')}</td>
            <td class="spec-lbl">پیشرفت برنامه‌ای / واقعی (SPI)</td>
            <td class="spec-val strong">برنامه: ${plannedProgress}٪ | واقعی: ${actualProgress}٪ (SPI: ${spi})</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="keep-together block-gap">
      <div class="section-bar">۲. تراز مالی، کسورات قانونی و کنترل سقف ۲۵٪ (ماده ۲۹ شرایط عمومی پیمان)</div>
      <table class="formal-table compact-table">
        <tbody>
          <tr>
            <td class="spec-lbl">مبلغ اولیه پیمان</td>
            <td class="spec-val strong">${initialBudget.toLocaleString('fa-IR')} ${cur}</td>
            <td class="spec-lbl">خالص تغییرات الحاقیه‌ها</td>
            <td class="spec-val">${revisionsDelta.toLocaleString('fa-IR')} ${cur} (+${positivePct}٪ / -${negativePct}٪)</td>
          </tr>
          <tr>
            <td class="spec-lbl">سقف مبلغ جاری پیمان</td>
            <td class="spec-val strong">${currentCeiling.toLocaleString('fa-IR')} ${cur}</td>
            <td class="spec-lbl">سقف مجاز ۱۲۵٪ (ماده ۲۹)</td>
            <td class="spec-val">${maxCeiling25.toLocaleString('fa-IR')} ${cur}</td>
          </tr>
          <tr>
            <td class="spec-lbl">کارکرد تاییدشده تجمعی</td>
            <td class="spec-val">${certifiedWork.toLocaleString('fa-IR')} ${cur}</td>
            <td class="spec-lbl">مانده تعهدات (Backlog)</td>
            <td class="spec-val">${remainingBacklog.toLocaleString('fa-IR')} ${cur}</td>
          </tr>
          <tr>
            <td class="spec-lbl">پیش‌پرداخت (${advancePct}٪) / حسن انجام کار (${retentionPct}٪)</td>
            <td class="spec-val">${advanceAmount.toLocaleString('fa-IR')} / ${retentionAmount.toLocaleString('fa-IR')} ${cur}</td>
            <td class="spec-lbl">بیمه (${insurancePct}٪) / مالیات (${taxPct}٪)</td>
            <td class="spec-val">${insuranceAmount.toLocaleString('fa-IR')} / ${p.isTaxExempt ? 'معاف' : `${taxAmount.toLocaleString('fa-IR')} ${cur}`}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="block-gap">
      <div class="section-bar">۳. خلاصه ساختار شکست کار و زمان‌بندی مبنا (WBS / CBS Baseline — ${wbsList.length.toLocaleString('fa-IR')} فعالیت)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width:72px;">کد WBS/CBS</th>
            <th>شرح فعالیت / فصل</th>
            <th style="width:55px;">واحد</th>
            <th style="width:65px;">مقدار</th>
            <th style="width:65px;">وزن (٪)</th>
            <th style="width:110px;">مبلغ برآورد (${cur})</th>
            <th style="width:125px;">شروع الی پایان مبنا</th>
          </tr>
        </thead>
        <tbody>
          ${wbsList
            .slice(0, 25)
            .map(
              (w) => `
            <tr>
              <td class="center-cell mono-code">${escapeHtml(w.cbsCode || '—')}</td>
              <td class="desc-cell">${escapeHtml(w.description || '—')}</td>
              <td class="center-cell">${escapeHtml(w.unit || 'پروژه')}</td>
              <td class="num-cell">${Number(w.quantity || 1).toLocaleString('fa-IR')}</td>
              <td class="num-cell">${Number(w.weightPercent || 0)}٪</td>
              <td class="num-cell strong">${Number(w.allocatedAmount || 0).toLocaleString('fa-IR')}</td>
              <td class="center-cell">${escapeHtml(w.baselineStartDate || '—')} الی ${escapeHtml(w.baselineEndDate || '—')}</td>
            </tr>
          `,
            )
            .join('')}
          ${wbsList.length === 0 ? '<tr><td colspan="7" class="center-cell">فاقد ردیف ساختار شکست ثبت‌شده</td></tr>' : ''}
        </tbody>
      </table>
    </section>

    <section class="keep-together block-gap">
      <div class="section-bar">۴. فهرست الحاقیه‌ها، دستورکارها و تمدیدهای پیمان (${(p.revisions || []).length.toLocaleString('fa-IR')} مورد)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width:55px;">نسخه</th>
            <th style="width:110px;">شماره ابلاغ / مستند</th>
            <th style="width:85px;">نوع تغییر</th>
            <th style="width:75px;">تاریخ ابلاغ</th>
            <th style="width:110px;">تغییر مبلغ (${cur})</th>
            <th style="width:65px;">تمدید (روز)</th>
            <th>شرح تغییرات</th>
          </tr>
        </thead>
        <tbody>
          ${(p.revisions || [])
            .map(
              (r) => `
            <tr>
              <td class="center-cell">${r.version}</td>
              <td class="center-cell">${escapeHtml(r.orderNumber || '—')} (${escapeHtml(r.clauseRef || 'ماده ۲۹')})</td>
              <td class="center-cell">${r.type === 'TIME_EXTENSION' ? 'تمدید مدت' : r.type === 'AMENDMENT' ? 'الحاقیه مبلغ' : r.type === 'PRICE_ADJUSTMENT' ? 'تعدیل' : 'تغییر مشخصات'}</td>
              <td class="center-cell">${escapeHtml(r.date || '—')}</td>
              <td class="num-cell strong">${Number(r.amountDifference || 0).toLocaleString('fa-IR')}</td>
              <td class="num-cell">${r.durationDifference || 0}</td>
              <td class="desc-cell">${escapeHtml(r.changesDescription || '—')}</td>
            </tr>
          `,
            )
            .join('')}
          ${(p.revisions || []).length === 0 ? '<tr><td colspan="7" class="center-cell">فاقد الحاقیه ثبت‌شده</td></tr>' : ''}
        </tbody>
      </table>
    </section>

    <section class="keep-together block-gap">
      <div class="section-bar">۵. فهرست تضامین بانکی و بیمه‌نامه‌های پیمان (${(p.warranties || []).length.toLocaleString('fa-IR')} مورد)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th>نوع تضمین / بیمه‌نامه</th>
            <th>شماره سند</th>
            <th>بانک / بیمه‌گر</th>
            <th>مبلغ (${cur})</th>
            <th>تاریخ صدور</th>
            <th>تاریخ انقضا</th>
            <th>وضعیت</th>
          </tr>
        </thead>
        <tbody>
          ${(p.warranties || [])
            .map(
              (w) => `
            <tr>
              <td class="desc-cell strong">${w.type === 'PERFORMANCE_BOND' ? 'حسن انجام تعهدات' : w.type === 'ADVANCE_PAYMENT' ? 'پیش‌پرداخت' : w.type === 'INSURANCE_CAR' ? 'بیمه تمام‌خطر (CAR)' : w.type === 'THIRD_PARTY_INSURANCE' ? 'بیمه مسئولیت مدنی' : w.type === 'BID_BOND' ? 'شرکت در مناقصه' : 'استرداد کسورات'}</td>
              <td class="center-cell mono-code">${escapeHtml(w.referenceNumber || (w as any).number || '—')}</td>
              <td class="center-cell">${escapeHtml(w.issuerBank || (w as any).bankName || '—')}</td>
              <td class="num-cell strong">${Number(w.amount || 0).toLocaleString('fa-IR')}</td>
              <td class="center-cell">${escapeHtml(w.issueDate || '—')}</td>
              <td class="center-cell">${escapeHtml(w.expiryDate || '—')}</td>
              <td class="center-cell">${w.status === 'ACTIVE' ? 'معتبر و فعال' : w.status === 'RELEASED' ? 'آزاد شده' : 'منقضی'}</td>
            </tr>
          `,
            )
            .join('')}
          ${(p.warranties || []).length === 0 ? '<tr><td colspan="7" class="center-cell">فاقد تضمین یا بیمه‌نامه ثبت‌شده</td></tr>' : ''}
        </tbody>
      </table>
    </section>
  `;

  const docCode = `CTR-${(p.contractNumber || String(p.id)).replace(/\s+/g, '-')}`;
  const signatories = resolveAggregatedSignatories(
    [p as any],
    p,
    includeDigitalSignatures,
  );

  return assembleOfficialReportParts({
    project: p,
    reportTitle: 'شناسنامه رسمی و خلاصه مدیریتی پیمان (PMO & Contract Datasheet)',
    subTitle: `عنوان پیمان: ${p.title || '—'} | الگوی قراردادی: ${p.contractType || 'فهرست بهایی'}`,
    docCode,
    scopeText: 'شناسنامه جامع قراردادی',
    orientation,
    innerSectionsHtml,
    signatories,
  });
};

// ---------------------------------------------------------------------------
// 4. Master Origin Module Print Dispatcher for DCC Single Documents
// ---------------------------------------------------------------------------
export const buildOriginModuleSingleDocumentParts = (
  doc: DccDocument,
  project: Project | undefined,
  config: DccReportConfig,
): OfficialEstimateReportParts | null => {
  const projectId = String(doc.projectId || project?.id || '1');
  const raw = doc.rawItem;
  if (!raw) return null;

  const orientation = config.orientation;
  // In DCC Archive, printing is strictly read-only: only already-committed signatures in workflowHistory are rendered;
  // live signing / auto-injecting the viewer's uncommitted signature is disabled.
  const includeDigitalSignatures = false;

  try {
    switch (doc.documentType) {
      // =====================================================================
      // MINUTE (صورتمجلس کارگاهی و ریزمتره — دفتر فنی)
      // =====================================================================
      case 'MINUTE': {
        const minute = raw as ProjectMinute;
        const metres = readJsonArray<MetreRow>('hamyar_metres');
        const regularStmts = readJsonArray<Statement>('hamyar_statements');
        const cbsStmts = readJsonArray<Statement>('hamyar_cbs_statements');
        const allStmts = [...regularStmts];
        cbsStmts.forEach((cs) => {
          if (!allStmts.some((s) => s.id === cs.id)) allStmts.push(cs);
        });
        const workPermits = readJsonArray<WorkPermit>('hamyar_permits');
        const estimates = readJsonArray<EstimateItem>('hamyar_estimates');
        const cbsNodes = readJsonArray<any>('hamyar_cbs_nodes');

        const calc = buildProjectCalculators(project, projectId, estimates, cbsNodes);
        const minConfig: SingleMinuteReportConfig = {
          mode: 'FULL',
          orientation,
          includeDimensions: true,
          includeAuditComparison: true,
          includeCoefficientsTable: true,
          includeDigitalSignatures,
        };
        const minData = computeSingleMinuteReportData({
          minute,
          metres,
          statements: allStmts,
          workPermits,
          project,
          selectedProjectId: projectId,
          config: minConfig,
          cbsNodes: calc.projCbsNodes,
          getRowEffectivePrice: calc.getRowEffectivePrice,
          getMultipliers: calc.getMultipliers,
          extractChapterFromRowCode,
          findPriceListItem: calc.findPriceListItem,
        });
        return buildOfficialSingleMinuteReportParts(project, minData, minConfig);
      }

      // =====================================================================
      // STATEMENT (صورت‌وضعیت موقت / قطعی / CBS)
      // =====================================================================
      case 'STATEMENT': {
        if (
          doc.sourceKey === 'hamyar_cbs_statements' &&
          Array.isArray(raw.values)
        ) {
          const allCbsStmts = readJsonArray<CbsReportStatement>(
            'hamyar_cbs_statements',
          ).filter((s) => String(s.projectId) === projectId);
          const allCbsNodes = readJsonArray<CbsReportNode>(
            'hamyar_cbs_nodes',
          ).filter((n) => !n.projectId || String(n.projectId) === projectId);
          const cbsConfig: CbsStatementsReportConfig = {
            kind: 'COVER_SHEET',
            orientation,
            allWorkflowFilter: 'ALL',
            onlyActiveRows: false,
            includeContractTermsBox: true,
            includeDigitalSignatures,
          };
          return buildOfficialCbsStatementReportParts({
            project,
            targetStatement: raw as CbsReportStatement,
            allProjectStatements:
              allCbsStmts.length > 0 ? allCbsStmts : [raw as CbsReportStatement],
            nodes: allCbsNodes,
            config: cbsConfig,
          });
        }

        const regularStmts = readJsonArray<Statement>('hamyar_statements');
        const cbsStmts = readJsonArray<Statement>('hamyar_cbs_statements');
        const allStmts = [...regularStmts];
        cbsStmts.forEach((cs) => {
          if (!allStmts.some((s) => s.id === cs.id)) allStmts.push(cs);
        });
        const minutes = readJsonArray<ProjectMinute>('hamyar_minutes');
        const metres = readJsonArray<MetreRow>('hamyar_metres');
        const estimates = readJsonArray<EstimateItem>('hamyar_estimates');
        const adjustments = readJsonArray<AdjustmentRecord>('hamyar_adjustments');
        const cbsNodes = readJsonArray<any>('hamyar_cbs_nodes');
        const calc = buildProjectCalculators(project, projectId, estimates, cbsNodes);

        const stmtConfig: StatementsReportConfig = {
          kind: 'SINGLE_COVER',
          orientation,
          allScopeMode: 'ALL_PROJECT',
          allWorkflowFilter: 'ALL',
          includeDeductionsColumns: true,
          includeAdjustmentColumns: true,
          teksaViewStyle: 'TEKSA_STANDARD',
          teksaPeriodScope: 'CUMULATIVE',
          includeEstimateComparison: true,
          includeItemSubtotals: true,
          includeCoefficientsTable: true,
          includeMinutesList: true,
          includeStatutorySettlement: true,
          compareBaseStatementId: 'AUTO_PREV',
          comparisonChangeFilter: 'ALL',
          includeDigitalSignatures,
        };
        const ws = computeStatementWorkspace({
          targetStatement: raw as Statement,
          project,
          selectedProjectId: projectId,
          statements: allStmts,
          minutes,
          metres,
          estimates: calc.projEstimates,
          adjustments,
          cbsNodes: calc.projCbsNodes,
          config: stmtConfig,
          checkItemVisibility: () => true,
          getRowEffectivePrice: calc.getRowEffectivePrice,
          getMultipliers: calc.getMultipliers,
          findPriceListItem: calc.findPriceListItem,
        });
        return buildOfficialStatementReportParts(project, ws, stmtConfig);
      }

      // =====================================================================
      // VARIATION_ORDER (تغییر مقادیر و قیمت‌های جدید — ماده ۲۹)
      // =====================================================================
      case 'VARIATION_ORDER': {
        const variations = readJsonArray<VariationOrder>('hamyar_variations');
        const estimates = readJsonArray<EstimateItem>('hamyar_estimates');
        const cbsNodes = readJsonArray<any>('hamyar_cbs_nodes');
        const calc = buildProjectCalculators(project, projectId, estimates, cbsNodes);

        const voConfig: VariationsReportConfig = {
          kind: 'SINGLE_WORKSHEET',
          orientation,
          allScopeMode: 'ALL_PROJECT',
          allWorkflowFilter: 'ALL',
          includeArticle29Box: true,
          includePartyComparisonColumns: true,
          perspective: 'EFFECTIVE',
          itemsEffectFilter: 'MODIFIED_ONLY',
          includeChapterSummaryInWorksheet: true,
          includeCbsWeights: true,
          includeDigitalSignatures,
        };
        const ws = computeVariationWorkspace({
          targetVariation: raw as VariationOrder,
          project,
          selectedProjectId: projectId,
          variations:
            variations.length > 0 ? variations : [raw as VariationOrder],
          estimates: calc.projEstimates,
          cbsNodes: calc.projCbsNodes,
          config: voConfig,
          checkItemVisibility: () => true,
          getMultipliers: calc.getMultipliers,
          extractChapterFromRowCode,
          findPriceListItem: calc.findPriceListItem,
          activeFilters: {
            varStatusFilter: 'ALL',
            varEffectFilter: 'ALL',
            searchTerm: '',
          },
        });
        return buildOfficialVariationReportParts(project, ws, voConfig);
      }

      // =====================================================================
      // ADJUSTMENT (صورت‌وضعیت تعدیل آحاد بها)
      // =====================================================================
      case 'ADJUSTMENT': {
        const adjustments = readJsonArray<AdjustmentRecord>('hamyar_adjustments');
        const statements = readJsonArray<Statement>('hamyar_statements');
        const minutes = readJsonArray<ProjectMinute>('hamyar_minutes');
        const metres = readJsonArray<MetreRow>('hamyar_metres');
        const estimates = readJsonArray<EstimateItem>('hamyar_estimates');
        const cbsNodes = readJsonArray<any>('hamyar_cbs_nodes');
        const calc = buildProjectCalculators(project, projectId, estimates, cbsNodes);

        const adjConfig: AdjustmentsReportConfig = {
          kind: 'SINGLE_CALCULATION',
          orientation,
          allScopeMode: 'ALL_PROJECT',
          allWorkflowFilter: 'ALL',
          includeCoverageMatrix: true,
          includeDelayAndCapInfo: true,
          includeCumulativeChainCols: true,
          includeStarredBreakdown: true,
          compareBaseAdjustmentId: 'AUTO_PREV_OR_PROV',
          comparisonChangeFilter: 'ALL',
          includeDigitalSignatures,
        };
        const ws = computeAdjustmentWorkspace({
          targetAdjustment: raw as AdjustmentRecord,
          project,
          selectedProjectId: projectId,
          adjustments:
            adjustments.length > 0 ? adjustments : [raw as AdjustmentRecord],
          statements,
          minutes,
          metres,
          estimates: calc.projEstimates,
          cbsNodes: calc.projCbsNodes,
          config: adjConfig,
          getRowEffectivePrice: calc.getRowEffectivePrice,
          getMultipliers: calc.getMultipliers,
          activeFilters: {
            searchQuery: '',
            statusFilter: 'ALL',
            typeFilter: 'ALL',
          },
        });
        return buildOfficialAdjustmentReportParts(project, ws, adjConfig);
      }

      // =====================================================================
      // MRS / MIV / MRV (مدیریت انبار و مصالح کارگاهی)
      // =====================================================================
      case 'MRS':
      case 'MIV':
      case 'MRV': {
        const projectMrs = readJsonArray<MrsRecord>('hamyar_mrs').filter(
          (m) => String(m.projectId) === projectId && !(m as any).isArchived,
        );
        const projectMiv = readJsonArray<MivRecord>('hamyar_miv').filter(
          (m) => String(m.projectId) === projectId && !(m as any).isArchived,
        );
        const projectMrv = readJsonArray<MrvRecord>('hamyar_mrv').filter(
          (m) => String(m.projectId) === projectId && !(m as any).isArchived,
        );
        const projectStocktaking = readJsonArray<StocktakingRecord>(
          'hamyar_material_stocktaking',
        ).filter((m) => String(m.projectId) === projectId);
        const projectCatalog = readJsonArray<MaterialCatalogSetting>(
          'hamyar_material_catalog',
        ).filter((m) => String(m.projectId) === projectId);
        const workPermits = readJsonArray<WorkPermit>('hamyar_permits').filter(
          (p) => String(p.projectId) === projectId,
        );
        const cbsNodes = readJsonArray<any>('hamyar_cbs_nodes').filter(
          (n) => !n.projectId || String(n.projectId) === projectId,
        );

        const balanceMap = new Map<string, MaterialsPrintBalanceRow>();
        const ensureItem = (name: string, type = 'عمومی', unit = 'واحد') => {
          const k = (name || 'مصالح').trim().toLowerCase();
          if (!balanceMap.has(k)) {
            balanceMap.set(k, {
              key: k,
              materialName: name || 'مصالح',
              materialType: type || 'عمومی',
              unit: unit || 'واحد',
              approvedIn: 0,
              quarantineIn: 0,
              rejectedIn: 0,
              totalOut: 0,
              pendingMivOut: 0,
              totalReturned: 0,
              stocktakingNet: 0,
              remaining: 0,
              wastageQty: 0,
              weightedAvgPrice: 0,
              inventoryValue: 0,
              onSiteValue: 0,
              totalInValue: 0,
              minStockLevel: 0,
              wastageLimitPercent: 5,
              estimatedBoqQty: 0,
              onSiteEligible: true,
              healthStatus: 'OK',
              kardex: [],
            });
          }
          return balanceMap.get(k)!;
        };

        projectMrs.forEach((m) => {
          (m.items || []).forEach((it) => {
            const row = ensureItem(it.materialName, it.materialType, it.unit);
            const q = Number(it.quantity) || 0;
            const uPrice = Number(it.unitPrice) || 0;
            if (it.qcStatus === 'REJECTED') row.rejectedIn += q;
            else if (it.qcStatus === 'PENDING_LAB') row.quarantineIn += q;
            else row.approvedIn += q;
            row.totalInValue += Number(it.totalPrice) || q * uPrice;
            if (row.approvedIn > 0) {
              row.weightedAvgPrice = row.totalInValue / row.approvedIn;
            }
          });
        });

        projectMiv.forEach((m) => {
          (m.items || []).forEach((it) => {
            const row = ensureItem(it.materialName, it.materialType, it.unit);
            row.totalOut += Number(it.quantity) || 0;
            row.wastageQty += Number(it.wastageQty) || 0;
          });
        });

        projectMrv.forEach((m) => {
          (m.items || []).forEach((it) => {
            const row = ensureItem(it.materialName, it.materialType, it.unit);
            row.totalReturned += Number(it.quantity) || 0;
          });
        });

        balanceMap.forEach((r) => {
          r.remaining = r.approvedIn - r.totalOut + r.totalReturned + r.stocktakingNet;
          r.inventoryValue = Math.max(0, r.remaining) * r.weightedAvgPrice;
        });

        const balanceRows = Array.from(balanceMap.values());
        const matInput: MaterialsWorkspaceInput = {
          project,
          balanceRows,
          filteredBalanceRows: balanceRows,
          projectMrs:
            doc.documentType === 'MRS' && !projectMrs.some((x) => x.id === raw.id)
              ? [raw as MrsRecord, ...projectMrs]
              : projectMrs,
          filteredMrs: projectMrs,
          projectMiv:
            doc.documentType === 'MIV' && !projectMiv.some((x) => x.id === raw.id)
              ? [raw as MivRecord, ...projectMiv]
              : projectMiv,
          filteredMiv: projectMiv,
          projectMrv:
            doc.documentType === 'MRV' && !projectMrv.some((x) => x.id === raw.id)
              ? [raw as MrvRecord, ...projectMrv]
              : projectMrv,
          projectStocktaking,
          projectCatalog,
          workPermits,
          cbsNodes,
          financialStats: {
            totalInboundValue: balanceRows.reduce((s, r) => s + r.totalInValue, 0),
            invoicedInboundValue: balanceRows.reduce((s, r) => s + r.totalInValue, 0),
            nonInvoicedInboundValue: 0,
            totalInventoryValue: balanceRows.reduce((s, r) => s + r.inventoryValue, 0),
            totalOnSiteRemainingValue: balanceRows.reduce((s, r) => s + r.inventoryValue, 0),
          },
          qcStats: {
            approvedQcCount: projectMrs.length,
            conditionalQcCount: 0,
            pendingLabQcCount: 0,
            rejectedQcCount: 0,
          },
          healthStats: {
            totalItemsCount: balanceRows.length,
            lowStockCount: 0,
            outOfStockCount: 0,
            mrvCount: projectMrv.length,
            stocktakingCount: projectStocktaking.length,
          },
        };

        const matConfig: MaterialsReportConfig = {
          kind:
            doc.documentType === 'MRS'
              ? 'MRS_SINGLE'
              : doc.documentType === 'MIV'
                ? 'MIV_SINGLE'
                : 'LEDGER_ALL',
          orientation,
          selectedMrsId: doc.documentType === 'MRS' ? raw.id : '',
          selectedMivId: doc.documentType === 'MIV' ? raw.id : '',
          selectedMaterialKey: '',
          ledgerSubMode: 'MRV_SINGLE',
          selectedMrvId: doc.documentType === 'MRV' ? raw.id : '',
          selectedStocktakingId: '',
          balanceScopeMode: 'ALL_PROJECT',
          includeQcDetails: true,
          includeFinancialColumns: true,
          includeOnSiteSection: true,
          includeWbsAndPtw: true,
          includeAnalyticBoqTable: true,
          includeAnalyticWbsTable: true,
          includeAnalyticOnSiteTable: true,
          includeDigitalSignatures,
        };
        const ws = computeMaterialsWorkspace(matInput, matConfig);
        return buildOfficialMaterialsReportParts(project, ws, matConfig);
      }

      // =====================================================================
      // PERMIT (مجوز کار مهندسی — دفتر فنی)
      // =====================================================================
      case 'PERMIT': {
        const permit = raw as WorkPermit;
        const allPermits = readJsonArray<WorkPermit>('hamyar_permits').filter(
          (p) => String(p.projectId) === projectId && !(p as any).isArchived,
        );
        const list = allPermits.some((p) => p.id === permit.id)
          ? allPermits
          : [permit, ...allPermits];

        const CAT_MAP: Record<
          string,
          { label: string; shortLabel: string; enLabel: string; reqDiscs: string[] }
        > = {
          CONCRETING: {
            label: 'بتن‌ریزی سازه‌ای و فونداسیون',
            shortLabel: 'بتن‌ریزی',
            enLabel: 'Structural Concreting',
            reqDiscs: ['Dcc', 'Surveyor', 'Civil', 'Electrical', 'Mechanical', 'Hse'],
          },
          REBAR_FORMWORK: {
            label: 'آرماتوربندی، قالب‌بندی و پیش‌تنیدگی',
            shortLabel: 'آرماتور و قالب',
            enLabel: 'Rebar & Formwork',
            reqDiscs: ['Dcc', 'Surveyor', 'Civil', 'Hse'],
          },
          STEEL_STRUCTURE: {
            label: 'نصب اسکلت فلزی، پیچ و جوش سازه‌ای',
            shortLabel: 'اسکلت فلزی',
            enLabel: 'Steel Structure Erection',
            reqDiscs: ['Dcc', 'Surveyor', 'Civil', 'Hse'],
          },
          EXCAVATION: {
            label: 'خاکبرداری، گودبرداری و تثبیت بستر',
            shortLabel: 'خاکبرداری / گود',
            enLabel: 'Excavation & Earthwork',
            reqDiscs: ['Dcc', 'Surveyor', 'Civil', 'Electrical', 'Mechanical', 'Hse'],
          },
          PIPING_MECHANICAL: {
            label: 'لوله‌گذاری، پایپینگ و تاسیسات مکانیکی',
            shortLabel: 'مکانیک و پایپینگ',
            enLabel: 'Piping & Mechanical',
            reqDiscs: ['Dcc', 'Surveyor', 'Mechanical', 'Civil', 'Hse'],
          },
          ELECTRICAL: {
            label: 'کابل‌کشی، ارتینگ و تجهیزات برقی',
            shortLabel: 'برق و ابزاردقیق',
            enLabel: 'Electrical & Instrumentation',
            reqDiscs: ['Dcc', 'Electrical', 'Civil', 'Hse'],
          },
          ASPHALT_ROAD: {
            label: 'زیرسازی، روسازی، جدول‌گذاری و آسفالت',
            shortLabel: 'روسازی و آسفالت',
            enLabel: 'Pavement & Asphalt',
            reqDiscs: ['Dcc', 'Surveyor', 'Civil', 'Hse'],
          },
          FINISHING_INSULATION: {
            label: 'عایق‌کاری، آب‌بندی و عملیات نازک‌کاری',
            shortLabel: 'عایق و نازک‌کاری',
            enLabel: 'Finishing & Waterproofing',
            reqDiscs: ['Dcc', 'Civil', 'Mechanical', 'Hse'],
          },
          COMMISSIONING: {
            label: 'تست‌های فنی، پیش‌راه‌اندازی و تحویل',
            shortLabel: 'تست و پیش‌راه‌اندازی',
            enLabel: 'Testing & Commissioning',
            reqDiscs: ['Dcc', 'Civil', 'Electrical', 'Mechanical', 'Hse'],
          },
          GENERAL: {
            label: 'عملیات عمومی مهندسی و ساخت',
            shortLabel: 'عمومی مهندسی',
            enLabel: 'General Engineering Work',
            reqDiscs: ['Dcc', 'Civil', 'Hse'],
          },
        };

        const disciplines: WorkPermitPrintDisciplineInfo[] = [
          {
            key: 'Dcc',
            short: 'DCC',
            label: 'کنترل مدارک و نقشه‌ها (DCC)',
            engRole: 'تایید آخرین ویرایش IFC و Shop Drawing',
          },
          {
            key: 'Surveyor',
            short: 'نقشه‌برداری',
            label: 'نقشه‌برداری و حدود (Survey)',
            engRole: 'تحویل آکس، بنچ‌مارک و کنترل کد ارتفاعی',
          },
          {
            key: 'Civil',
            short: 'عمران',
            label: 'عمران / سازه (Civil)',
            engRole: 'تایید محاسبات، قالب‌بندی، بستر و اجرای سازه',
          },
          {
            key: 'Electrical',
            short: 'برق',
            label: 'تاسیسات برق و ابزاردقیق',
            engRole: 'آزادسازی اقلام مدفون، کابل‌کشی و ارتینگ',
          },
          {
            key: 'Mechanical',
            short: 'مکانیک',
            label: 'تاسیسات مکانیک و پایپینگ',
            engRole: 'آزادسازی اسلیوها، لوله‌کشی و متریال مکانیکی',
          },
          {
            key: 'Hse',
            short: 'HSE',
            label: 'تطبیق مجوز کار ایمن (HSE)',
            engRole: 'تایید اتصال و اعتبار مجوز ایمنی کارگاهی HSE',
          },
        ];

        const enrichedPermits: WorkPermitPrintEnrichedItem[] = list.map((p) => {
          const cat = CAT_MAP[p.category || 'GENERAL'] || CAT_MAP.GENERAL;
          const chk = p.checklistResponses || [];
          const isClosed = Boolean(p.closeOut?.isClosed || p.validityStatus === 'CLOSED');
          const isSuspended = Boolean(
            p.validityStatus === 'SUSPENDED' || p.suspensionReason,
          );
          const effectiveValidity = isClosed
            ? 'CLOSED'
            : isSuspended
              ? 'SUSPENDED'
              : p.validityStatus || 'VALID';
          const validityLabel =
            effectiveValidity === 'CLOSED'
              ? 'تحویل و مختومه'
              : effectiveValidity === 'SUSPENDED'
                ? 'متوقف (SWO)'
                : effectiveValidity === 'EXPIRED'
                  ? 'منقضی‌شده'
                  : effectiveValidity === 'EXTENDED'
                    ? 'تمدیدشده'
                    : 'معتبر و فعال';
          return {
            permit: p,
            catLabel: cat.label,
            catShortLabel: cat.shortLabel,
            catEnLabel: cat.enLabel,
            effectiveValidity,
            validityLabel,
            isActiveToday: effectiveValidity === 'VALID',
            hseStatus: p.linkedHsePermitNumber ? 'HSE_CLEARED' : 'NOT_REQUIRED',
            hseLabel: p.linkedHsePermitNumber
              ? `متصل به ${p.linkedHsePermitNumber}`
              : 'ایمنی عمومی کارگاه',
            hsePermitNumber: p.linkedHsePermitNumber,
            simopsConflictsCount: 0,
            simopsConflictNumbers: [],
            relatedNcrsCount: 0,
            relatedNcrNumbers: [],
            failedChecklistCount: chk.filter((c) => c.status === 'NO').length,
            passedChecklistCount: chk.filter((c) => c.status === 'YES').length,
            checklistTotal: chk.length,
            reqDiscs:
              p.requiredDisciplines && p.requiredDisciplines.length > 0
                ? p.requiredDisciplines
                : cat.reqDiscs,
            needsMyAction: false,
            hasAttentionIssue: false,
          };
        });

        const ewpConfig: WorkPermitsReportConfig = {
          kind: 'SINGLE_PERMIT',
          orientation,
          selectedPermitId: permit.id,
          scopeMode: 'ALL_PROJECT',
          workflowFilter: 'ALL',
          includeChecklist: true,
          includeDisciplineMatrix: true,
          includeTechnicalSpecs: true,
          includeCloseOut: true,
          includeDigitalSignatures,
        };
        const ws = computeWorkPermitsWorkspace(
          {
            project,
            enrichedPermits,
            filteredEnrichedPermits: enrichedPermits,
            disciplines,
            wbsNodes: project?.wbsScheduleMapping || project?.cbsMapping || [],
          },
          ewpConfig,
        );
        return buildOfficialWorkPermitsReportParts(project, ws, ewpConfig);
      }

      // =====================================================================
      // QC: RFI, NCR, LAB_TEST (کنترل کیفیت و آزمایشگاه)
      // =====================================================================
      case 'RFI':
      case 'NCR':
      case 'LAB_TEST': {
        const allInspections = readJsonArray<QCInspection>(
          'hamyar_qc_inspections',
        ).filter((r) => String(r.projectId) === projectId && !(r as any).isArchived);
        const allNcrs = readJsonArray<NonConformanceReport>('hamyar_qc_ncrs').filter(
          (r) => String(r.projectId) === projectId && !(r as any).isArchived,
        );
        const allLabTests = readJsonArray<QCLabTest>('hamyar_qc_lab_tests').filter(
          (r) => String(r.projectId) === projectId && !(r as any).isArchived,
        );
        const mrsRecords = readJsonArray<MrsRecord>('hamyar_mrs').filter(
          (m) => String(m.projectId) === projectId,
        );
        const cTypeUpper = String(project?.contractType || '').toUpperCase();
        const contractType: QCContractType =
          cTypeUpper === 'LUMP_SUM'
            ? 'LUMP_SUM'
            : cTypeUpper === 'COST_PLUS'
              ? 'COST_PLUS'
              : cTypeUpper === 'CBS'
                ? 'CBS'
                : 'FEHREST_BAHA';

        const qcConfig: QcReportConfig = {
          kind:
            doc.documentType === 'RFI'
              ? 'SINGLE_RFI'
              : doc.documentType === 'NCR'
                ? 'SINGLE_NCR'
                : 'SINGLE_LAB',
          orientation,
          scopeMode: 'ALL_PROJECT',
          workflowFilter: 'ALL',
          selectedRfiId: doc.documentType === 'RFI' ? raw.id : undefined,
          selectedNcrId: doc.documentType === 'NCR' ? raw.id : undefined,
          selectedLabId: doc.documentType === 'LAB_TEST' ? raw.id : undefined,
          includeChecklists: true,
          includeContractualImpact: true,
          includeWorkflowHistory: config.includeWorkflowHistory,
          includeDigitalSignatures,
        };

        const ws = computeQcWorkspace(
          {
            contractType,
            allInspections:
              doc.documentType === 'RFI' &&
              !allInspections.some((x) => x.id === raw.id)
                ? [raw as QCInspection, ...allInspections]
                : allInspections,
            filteredInspections: allInspections,
            allNcrs:
              doc.documentType === 'NCR' && !allNcrs.some((x) => x.id === raw.id)
                ? [raw as NonConformanceReport, ...allNcrs]
                : allNcrs,
            filteredNcrs: allNcrs,
            allLabTests:
              doc.documentType === 'LAB_TEST' &&
              !allLabTests.some((x) => x.id === raw.id)
                ? [raw as QCLabTest, ...allLabTests]
                : allLabTests,
            filteredLabTests: allLabTests,
            mrsRecords,
            wbsOptions: [],
          },
          qcConfig,
          project,
        );
        return buildOfficialQcReportParts(project, ws, qcConfig);
      }

      // =====================================================================
      // QC_CHECKLIST (چک‌لیست کنترل کیفیت / ITP — کنترل کیفیت)
      // =====================================================================
      case 'QC_CHECKLIST': {
        const items: any[] = Array.isArray(raw.items) ? raw.items : [];
        const itemsRowsHtml =
          items.length === 0
            ? '<tr><td colspan="5" class="center-cell">آیتم کنترلی ثبت نشده است</td></tr>'
            : items
                .map(
                  (it, idx) => `
              <tr>
                <td class="center-cell mono-code">${(idx + 1).toLocaleString('fa-IR')}</td>
                <td class="desc-cell strong">${escapeHtml(it.title || it.question || it.description || 'بند کنترلی')}</td>
                <td class="center-cell">${escapeHtml(it.standardRef || it.acceptanceCriteria || 'مقررات ملی / نشریه ۵۵')}</td>
                <td class="center-cell strong">${it.status === 'PASS' || it.result === 'OK' || it.checked ? 'مورد تایید (OK)' : it.status === 'FAIL' ? 'مردود (NOK)' : 'کنترل و بازرسی'}</td>
                <td class="desc-cell">${escapeHtml(it.note || it.comment || '—')}</td>
              </tr>
            `,
                )
                .join('');

        const innerSectionsHtml = `
          <section class="keep-together block-gap">
            <div class="section-bar">۱. مشخصات چک‌لیست کنترل کیفیت و برنامه بازرسی و تست (QC Checklist / ITP)</div>
            <table class="formal-table compact-table">
              <tbody>
                <tr>
                  <td class="spec-lbl">کد چک‌لیست / ITP</td>
                  <td class="spec-val mono-code strong" dir="ltr">${escapeHtml(doc.documentNumber)}</td>
                  <td class="spec-lbl">ویرایش / تاریخ</td>
                  <td class="spec-val mono-code">${escapeHtml(doc.revision)} — ${escapeHtml(doc.documentDate)}</td>
                </tr>
                <tr>
                  <td class="spec-lbl">عنوان چک‌لیست</td>
                  <td class="spec-val strong">${escapeHtml(doc.title)}</td>
                  <td class="spec-lbl">دیسیپلین تخصصی</td>
                  <td class="spec-val">${escapeHtml(doc.discipline || 'کنترل کیفیت')}</td>
                </tr>
                <tr>
                  <td class="spec-lbl">تهیه‌کننده / بازرس</td>
                  <td class="spec-val">${escapeHtml(doc.authorName)}</td>
                  <td class="spec-lbl">وضعیت مصوب</td>
                  <td class="spec-val strong">${escapeHtml(doc.statusLabel)}</td>
                </tr>
              </tbody>
            </table>
          </section>
          <section class="block-gap">
            <div class="section-bar">۲. جدول بندهای کنترلی و معیارهای پذیرش (${items.length.toLocaleString('fa-IR')} بند)</div>
            <table class="formal-table compact-table">
              <thead>
                <tr>
                  <th style="width:38px;">ردیف</th>
                  <th>شرح بند کنترلی و آیتم بازرسی</th>
                  <th style="width:155px;">استاندارد / معیار پذیرش</th>
                  <th style="width:105px;">نتیجه بازرسی</th>
                  <th style="width:150px;">ملاحظات فنی</th>
                </tr>
              </thead>
              <tbody>
                ${itemsRowsHtml}
              </tbody>
            </table>
          </section>
        `;

        const signatories = resolveAggregatedSignatories([raw as any], project, false);
        return assembleOfficialReportParts({
          project,
          reportTitle: 'فرم رسمی چک‌لیست کنترل کیفیت و برنامه بازرسی (QC Checklist / ITP)',
          subTitle: `${doc.title} — دیسیپلین: ${doc.discipline || 'کنترل کیفیت'}`,
          docCode: doc.documentNumber,
          scopeText: 'کنترل کیفیت (QC)',
          orientation,
          innerSectionsHtml,
          signatories,
        });
      }

      // =====================================================================
      // HSE Documents (ایمنی، بهداشت و محیط زیست)
      // =====================================================================
      case 'WORK_PERMIT':
      case 'INCIDENT_REPORT':
      case 'ENVIRONMENTAL_REPORT':
      case 'HSE_PERIODIC_REPORT':
      case 'HSE_PLAN':
      case 'HSE_NCR_SWO':
      case 'HSE_CERTIFICATE': {
        const allPermits = readJsonArray<HseWorkPermit>(
          'hamyar_hse_work_permits',
        ).filter((r) => String(r.projectId) === projectId && !(r as any).isArchived);
        const allIncidents = readJsonArray<IncidentReport>(
          'hamyar_hse_incidents',
        ).filter((r) => String(r.projectId) === projectId && !(r as any).isArchived);
        const allEnvironmental = readJsonArray<EnvironmentalReport>(
          'hamyar_hse_environmental',
        ).filter((r) => String(r.projectId) === projectId && !(r as any).isArchived);
        const allPeriodic = readJsonArray<WeeklyMonthlyHseReport>(
          'hamyar_hse_periodic_reports',
        ).filter((r) => String(r.projectId) === projectId && !(r as any).isArchived);
        const allPlans = readJsonArray<HsePlan>('hamyar_hse_plans').filter(
          (r) => String(r.projectId) === projectId && !(r as any).isArchived,
        );
        const allNcrs = readJsonArray<HseNcrAndSwoRecord>('hamyar_hse_ncrs').filter(
          (r) => String(r.projectId) === projectId && !(r as any).isArchived,
        );
        const allCerts = readJsonArray<HseEquipmentAndMedicalCert>(
          'hamyar_hse_certificates',
        ).filter((r) => String(r.projectId) === projectId && !(r as any).isArchived);

        const kindMap: Record<string, HseReportConfig['kind']> = {
          WORK_PERMIT: 'SINGLE_PERMIT',
          INCIDENT_REPORT: 'SINGLE_INCIDENT',
          ENVIRONMENTAL_REPORT: 'SINGLE_ENVIRONMENTAL',
          HSE_PERIODIC_REPORT: 'SINGLE_PERIODIC',
          HSE_PLAN: 'SINGLE_PLAN',
          HSE_NCR_SWO: 'SINGLE_NCR',
          HSE_CERTIFICATE: 'SINGLE_CERT',
        };

        const hseConfig: HseReportConfig = {
          kind: kindMap[doc.documentType] || 'SINGLE_PERMIT',
          orientation,
          scopeMode: 'ALL_PROJECT',
          workflowFilter: 'ALL',
          selectedPermitId:
            doc.documentType === 'WORK_PERMIT' ? raw.id : undefined,
          selectedIncidentId:
            doc.documentType === 'INCIDENT_REPORT' ? raw.id : undefined,
          selectedEnvId:
            doc.documentType === 'ENVIRONMENTAL_REPORT' ? raw.id : undefined,
          selectedPeriodicId:
            doc.documentType === 'HSE_PERIODIC_REPORT' ? raw.id : undefined,
          selectedPlanId: doc.documentType === 'HSE_PLAN' ? raw.id : undefined,
          selectedNcrId:
            doc.documentType === 'HSE_NCR_SWO' ? raw.id : undefined,
          selectedCertId:
            doc.documentType === 'HSE_CERTIFICATE' ? raw.id : undefined,
          includeChecklists: true,
          includeContractualImpact: true,
          includeWorkflowHistory: config.includeWorkflowHistory,
          includeDigitalSignatures,
        };

        const ws = computeHseWorkspace(
          {
            allPermits:
              doc.documentType === 'WORK_PERMIT' &&
              !allPermits.some((x) => x.id === raw.id)
                ? [raw as HseWorkPermit, ...allPermits]
                : allPermits,
            filteredPermits: allPermits,
            allIncidents:
              doc.documentType === 'INCIDENT_REPORT' &&
              !allIncidents.some((x) => x.id === raw.id)
                ? [raw as IncidentReport, ...allIncidents]
                : allIncidents,
            filteredIncidents: allIncidents,
            allEnvironmental:
              doc.documentType === 'ENVIRONMENTAL_REPORT' &&
              !allEnvironmental.some((x) => x.id === raw.id)
                ? [raw as EnvironmentalReport, ...allEnvironmental]
                : allEnvironmental,
            filteredEnvironmental: allEnvironmental,
            allPeriodic:
              doc.documentType === 'HSE_PERIODIC_REPORT' &&
              !allPeriodic.some((x) => x.id === raw.id)
                ? [raw as WeeklyMonthlyHseReport, ...allPeriodic]
                : allPeriodic,
            filteredPeriodic: allPeriodic,
            allPlans:
              doc.documentType === 'HSE_PLAN' &&
              !allPlans.some((x) => x.id === raw.id)
                ? [raw as HsePlan, ...allPlans]
                : allPlans,
            filteredPlans: allPlans,
            allNcrs:
              doc.documentType === 'HSE_NCR_SWO' &&
              !allNcrs.some((x) => x.id === raw.id)
                ? [raw as HseNcrAndSwoRecord, ...allNcrs]
                : allNcrs,
            filteredNcrs: allNcrs,
            allCerts:
              doc.documentType === 'HSE_CERTIFICATE' &&
              !allCerts.some((x) => x.id === raw.id)
                ? [raw as HseEquipmentAndMedicalCert, ...allCerts]
                : allCerts,
            filteredCerts: allCerts,
          },
          hseConfig,
          project,
        );
        return buildOfficialHseReportParts(project, ws, hseConfig);
      }

      // =====================================================================
      // DAILY_REPORT (گزارش روزانه کارگاه — عملیات اجرایی)
      // =====================================================================
      case 'DAILY_REPORT': {
        const allReports = readJsonArray<DailyReport>('hamyar_daily_reports').filter(
          (r) => String(r.projectId) === projectId && !(r as any).isArchived,
        );
        const list = allReports.some((r) => r.id === raw.id)
          ? allReports
          : [raw as DailyReport, ...allReports];
        const estimates = readJsonArray<EstimateItem>('hamyar_estimates').filter(
          (e) => String(e.projectId) === projectId,
        );
        const cbsNodes = readJsonArray<any>('hamyar_cbs_nodes').filter(
          (n) => !n.projectId || String(n.projectId) === projectId,
        );
        const projectPermits = readJsonArray<WorkPermit>('hamyar_permits').filter(
          (p) => String(p.projectId) === projectId,
        );

        const cTypeUpper = String(project?.contractType || '').toUpperCase();
        const contractType: ExecutionContractKind =
          cTypeUpper === 'LUMP_SUM'
            ? 'LUMP_SUM'
            : cTypeUpper === 'COST_PLUS'
              ? 'COST_PLUS'
              : cTypeUpper === 'CBS'
                ? 'CBS'
                : 'FEHREST_BAHA';

        const exeConfig: ExecutionReportConfig = {
          kind: 'SINGLE_REPORT',
          orientation,
          selectedReportId: raw.id,
          scopeMode: 'ALL_PROJECT',
          workflowFilter: 'ALL',
          includeLabor: true,
          includeMachinery: true,
          includeWorkItems: true,
          includeMaterials: true,
          includeProblems: true,
          includePhotos: true,
          includeCostPlusFinancials: true,
          includeDigitalSignatures,
        };

        const ws = computeExecutionWorkspace(
          {
            allProjectReports: list,
            filteredProjectReports: list,
            contractType,
            mivConsumptionSummary: [],
            approvedMrsMaterials: [],
            materialsGeneralReport: [],
            materialLedgerRows: [],
            progressMetrics: [],
            cbsNodes,
            estimates,
            projectPermits,
          },
          exeConfig,
          project,
        );
        return buildOfficialExecutionReportParts(project, ws, exeConfig);
      }

      // =====================================================================
      // PLANNING: DELAY_CLAIM, LOSS_CLAIM, PROGRESS_REPORT, PLANNING_SNAPSHOT, SCHEDULE_REPLAN
      // =====================================================================
      case 'DELAY_CLAIM':
      case 'LOSS_CLAIM':
      case 'PROGRESS_REPORT':
      case 'PLANNING_SNAPSHOT':
      case 'SCHEDULE_REPLAN': {
        const activities = readJsonArray<PlanningActivity>(
          'hamyar_planning_activities',
        ).filter((a) => String(a.projectId) === projectId);
        const comparisonItems = readJsonArray<PeriodicComparisonItem>(
          'hamyar_periodic_comparison',
        ).filter((c: any) => !c.projectId || String(c.projectId) === projectId);
        const progressReports = readJsonArray<PlanningProgressReport>(
          'hamyar_planning_progress_reports',
        ).filter((r) => String(r.projectId) === projectId);
        const delayLogs = readJsonArray<PlanningDelayLog>(
          'hamyar_planning_delays',
        ).filter((d) => String(d.projectId) === projectId);
        const delayClaims = readJsonArray<DelayClaim>(
          'hamyar_delay_claims',
        ).filter((c) => String(c.projectId) === projectId);
        const lossClaims = readJsonArray<LossClaim>(
          'hamyar_loss_claims',
        ).filter((c) => String(c.projectId) === projectId);

        const kindMap: Record<string, PlanningReportConfig['kind']> = {
          DELAY_CLAIM: 'SINGLE_DELAY_CLAIM',
          LOSS_CLAIM: 'SINGLE_LOSS_CLAIM',
          PROGRESS_REPORT: 'PROGRESS_REPORT',
          PLANNING_SNAPSHOT: 'PERIODIC_COMPARISON',
          SCHEDULE_REPLAN: 'OVERALL_STATUS',
        };

        const plnConfig: PlanningReportConfig = {
          kind: kindMap[doc.documentType] || 'OVERALL_STATUS',
          orientation,
          scopeMode: 'ALL_PROJECT',
          workflowFilter: 'ALL',
          selectedDelayClaimId:
            doc.documentType === 'DELAY_CLAIM' ? raw.id : undefined,
          selectedLossClaimId:
            doc.documentType === 'LOSS_CLAIM' ? raw.id : undefined,
          selectedProgressReportId:
            doc.documentType === 'PROGRESS_REPORT' ? raw.id : undefined,
          selectedComparisonId:
            doc.documentType === 'PLANNING_SNAPSHOT' ? raw.id : undefined,
          includeWbsTable: true,
          includePeriodicHistory: true,
          includeEvmFinancials: true,
          includeWorkflowHistory: config.includeWorkflowHistory,
          includeDigitalSignatures,
        };

        const ws = computePlanningWorkspace(
          {
            activities,
            filteredActivities: activities,
            comparisonItems,
            progressReports,
            delayLogs,
            filteredDelayLogs: delayLogs,
            delayClaims,
            lossClaims,
            directDelayClaim:
              doc.documentType === 'DELAY_CLAIM' ? (raw as DelayClaim) : null,
            directLossClaim:
              doc.documentType === 'LOSS_CLAIM' ? (raw as LossClaim) : null,
            directProgressReport:
              doc.documentType === 'PROGRESS_REPORT'
                ? (raw as PlanningProgressReport)
                : null,
            directComparisonItem:
              doc.documentType === 'PLANNING_SNAPSHOT'
                ? (raw as PeriodicComparisonItem)
                : null,
            contractState:
              EvmEngineService.calculateEffectiveProjectContractState(
                projectId,
                project,
              ),
          },
          plnConfig,
          project,
        );
        return buildOfficialPlanningReportParts(project, ws, plnConfig);
      }

      // =====================================================================
      // OFFICIAL_LETTER (مکاتبه رسمی — مدیریت مکاتبات)
      // =====================================================================
      case 'OFFICIAL_LETTER': {
        return buildOfficialLetterReportParts(
          raw as OfficialLetter,
          project,
          orientation,
          false,
        );
      }

      // =====================================================================
      // MEETING_MINUTE (صورت‌جلسه هماهنگی — مدیریت مکاتبات)
      // =====================================================================
      case 'MEETING_MINUTE': {
        return buildMeetingMinuteReportParts(
          raw as PrintableMeetingData,
          project,
          orientation,
          false,
        );
      }

      // =====================================================================
      // CONTRACT / SUBCONTRACT (شناسنامه رسمی پیمان — مدیریت قراردادها)
      // =====================================================================
      case 'CONTRACT':
      case 'SUBCONTRACT': {
        const targetProj = (raw && raw.title ? raw : project) as Project | undefined;
        if (!targetProj) return null;
        return buildContractDatasheetReportParts(targetProj, orientation, false);
      }

      default:
        return null;
    }
  } catch (err) {
    console.error('Error building origin module report parts from DCC:', err);
    return null;
  }
};
