import { Project, WorkflowEvent } from '../types';
import {
  DCC_REVIEW_CODE_LABELS,
  DccDocument,
  DccKpis,
  DccTransmittal,
} from '../types/dcc';
import {
  OfficialEstimateReportParts,
  OfficialPrintOrientation,
  OfficialSignatoryBox,
  assembleOfficialReportParts,
  escapeHtml,
  formatFaNumber,
  resolveAggregatedSignatories,
} from './officialReportTemplate';
import { WorkflowService } from './workflowService';
import { DccService } from './dccService';
import { buildOriginModuleSingleDocumentParts } from './dccOriginPrintDispatcher';

export type DccReportKind =
  | 'SINGLE_DOCUMENT'
  | 'SINGLE_TRANSMITTAL'
  | 'MDR_REGISTER'
  | 'TRANSMITTAL_REGISTER'
  | 'SLA_DELAY_REPORT'
  | 'AS_BUILT_HANDOVER_REPORT';

export type DccPrintScopeMode = 'ACTIVE_FILTERS' | 'ALL_VISIBLE';

export interface DccReportConfig {
  kind: DccReportKind;
  orientation: OfficialPrintOrientation;
  scopeMode: DccPrintScopeMode;
  selectedDocId?: string;
  selectedTransmittalId?: string;
  includeWorkflowHistory: boolean;
  includeAttachmentsList: boolean;
  includeDigitalSignatures: boolean;
  activeFiltersSummary?: string;
}

const formatActionLabel = (action: string): string => {
  try {
    return WorkflowService.getActionLabel(action as any) || action;
  } catch {
    return action;
  }
};

const renderWorkflowTimelineHtml = (history: WorkflowEvent[]): string => {
  if (!Array.isArray(history) || history.length === 0) {
    return `<div class="section-box"><p class="empty-note">سابقه‌ای در تاریخچه گردش کار این مدرک ثبت نشده است.</p></div>`;
  }
  const rows = history
    .map((ev, i) => {
      const dt =
        ev.timestamp && ev.timestamp > 0
          ? new Date(ev.timestamp).toLocaleDateString('fa-IR')
          : '---';
      return `
        <tr>
          <td class="center-cell">${formatFaNumber(i + 1)}</td>
          <td><strong>${escapeHtml(ev.actorName || 'کاربر سامانه')}</strong><div class="sub-txt">${escapeHtml(ev.actorTitle || '')}</div></td>
          <td>${escapeHtml(ev.actorOrgName || '---')}</td>
          <td class="center-cell">${escapeHtml(formatActionLabel(String(ev.action || '')))}</td>
          <td class="center-cell">${escapeHtml(WorkflowService.getStatusLabel(ev.toStatus) || String(ev.toStatus || '---'))}</td>
          <td class="center-cell">${escapeHtml(dt)}</td>
          <td>${escapeHtml(ev.comment || '---')}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <div class="section-block">
      <h3 class="section-title">تاریخچه گردش کار و زنجیره تاییدات الکترونیک</h3>
      <table class="data-table">
        <thead>
          <tr>
            <th style="width:36px;">ردیف</th>
            <th>اقدام‌کننده و سمت</th>
            <th>سازمان</th>
            <th style="width:110px;">نوع اقدام</th>
            <th style="width:120px;">وضعیت مقصد</th>
            <th style="width:85px;">تاریخ</th>
            <th>شرح و دستور</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
};

const renderAttachmentsTableHtml = (doc: DccDocument): string => {
  if (!Array.isArray(doc.attachments) || doc.attachments.length === 0) {
    return '';
  }
  const rows = doc.attachments
    .map(
      (att, idx) => `
      <tr>
        <td class="center-cell">${formatFaNumber(idx + 1)}</td>
        <td dir="ltr" style="text-align:right;">${escapeHtml(att.name)}</td>
        <td class="center-cell">${escapeHtml(att.size || '---')}</td>
        <td class="center-cell">${escapeHtml(att.uploadDate || doc.documentDate || '---')}</td>
        <td>${escapeHtml(att.uploadedBy || doc.authorName || '---')}</td>
      </tr>
    `,
    )
    .join('');

  return `
    <div class="section-block">
      <h3 class="section-title">فهرست پیوست‌ها و مدارک منضم</h3>
      <table class="data-table">
        <thead>
          <tr>
            <th style="width:36px;">ردیف</th>
            <th>نام فایل پیوست</th>
            <th style="width:90px;">حجم</th>
            <th style="width:90px;">تاریخ ثبت</th>
            <th>بارگذاری توسط</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
};

const renderSingleDocumentHtml = (
  doc: DccDocument,
  config: DccReportConfig,
): string => {
  const reviewLabel = doc.reviewCode
    ? DCC_REVIEW_CODE_LABELS[doc.reviewCode] || doc.reviewCode
    : 'تعیین نشده';
  const revBadge = doc.isSuperseded
    ? `منسوخ شده (جایگزین: ${doc.supersededByRev || 'نسخه جدید'})`
    : doc.isIfcApproved
    ? 'معتبر جهت اجرا (IFC)'
    : 'نسخه جاری';

  const slaRow =
    doc.elapsedReviewDays !== undefined
      ? `<tr>
          <td class="spec-lbl">پایش مهلت ماده ۲۰ پیمان</td>
          <td class="spec-val">${formatFaNumber(doc.elapsedReviewDays)} روز سپری‌شده از سقف ${formatFaNumber(doc.slaAllowedDays || 14)} روز ${doc.isOverdueSla ? '<strong>(تاخیر از مهلت قانونی)</strong>' : '(در مهلت مجاز)'}</td>
          <td class="spec-lbl">وضعیت گردش کار</td>
          <td class="spec-val"><strong>${escapeHtml(doc.statusLabel)}</strong></td>
        </tr>`
      : `<tr>
          <td class="spec-lbl">وضعیت گردش کار</td>
          <td class="spec-val"><strong>${escapeHtml(doc.statusLabel)}</strong></td>
          <td class="spec-lbl">نوع مدرک و دیسیپلین</td>
          <td class="spec-val">${escapeHtml(doc.documentTypeLabel)} / ${escapeHtml(doc.discipline)}</td>
        </tr>`;

  return `
    <div class="section-block">
      <h3 class="section-title">شناسنامه و مشخصات مهندسی مدرک</h3>
      <table class="project-spec-table">
        <tr>
          <td class="spec-lbl">کد و شماره مدرک</td>
          <td class="spec-val" dir="ltr" style="text-align:right;"><strong>${escapeHtml(doc.documentNumber)}</strong></td>
          <td class="spec-lbl">شماره ویرایش (Rev)</td>
          <td class="spec-val">${escapeHtml(doc.revision)} — ${escapeHtml(revBadge)}</td>
        </tr>
        <tr>
          <td class="spec-lbl">عنوان مدرک</td>
          <td class="spec-val" colspan="3"><strong>${escapeHtml(doc.title)}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">بخش / واحد صادرکننده</td>
          <td class="spec-val">${escapeHtml(doc.moduleLabel)}</td>
          <td class="spec-lbl">تاریخ صدور / ثبت</td>
          <td class="spec-val">${escapeHtml(doc.documentDate)} (ثبت: ${escapeHtml(doc.registrationDate)})</td>
        </tr>
        <tr>
          <td class="spec-lbl">کد فعالیت WBS</td>
          <td class="spec-val">${escapeHtml(doc.wbsCode || '---')} ${doc.wbsTitle ? `(${escapeHtml(doc.wbsTitle)})` : ''}</td>
          <td class="spec-lbl">کد بررسی مشاور</td>
          <td class="spec-val"><strong>${escapeHtml(reviewLabel)}</strong></td>
        </tr>
        <tr>
          <td class="spec-lbl">شماره ترانسمیتال مرتبط</td>
          <td class="spec-val">${escapeHtml(doc.transmittalNumber || '---')}</td>
          <td class="spec-lbl">تنظیم‌کننده</td>
          <td class="spec-val">${escapeHtml(doc.authorName)}</td>
        </tr>
        ${slaRow}
      </table>
    </div>
    ${
      doc.description
        ? `<div class="section-block">
            <h3 class="section-title">شرح فنی و خلاصه محتوای مدرک</h3>
            <div class="note-box">${escapeHtml(doc.description)}</div>
          </div>`
        : ''
    }
    ${config.includeAttachmentsList ? renderAttachmentsTableHtml(doc) : ''}
    ${config.includeWorkflowHistory ? renderWorkflowTimelineHtml(doc.workflowHistory || []) : ''}
  `;
};

const renderSingleTransmittalHtml = (
  trn: DccTransmittal,
  allDocs: DccDocument[],
): string => {
  const attachedDocs = (trn.documentNumbers || []).map((num) => {
    const found = allDocs.find(
      (d) =>
        String(d.projectId) === String(trn.projectId) &&
        String(d.documentNumber).trim().toUpperCase() === String(num).trim().toUpperCase(),
    );
    return { num, found };
  });

  const statusText =
    trn.replyStatus === 'REPLIED_APPROVED'
      ? 'تایید و مختومه‌شده'
      : trn.replyStatus === 'REPLIED_WITH_COMMENTS'
      ? 'اعلام نظر و عودت با کامنت'
      : trn.replyStatus === 'OVERDUE_SLA'
      ? 'تاخیر از مهلت قانونی (ماده ۲۰)'
      : 'در انتظار پاسخ و اظهارنظر';

  const docRows =
    attachedDocs.length > 0
      ? attachedDocs
          .map(
            (item, idx) => `
          <tr>
            <td class="center-cell">${formatFaNumber(idx + 1)}</td>
            <td dir="ltr" style="text-align:right;"><strong>${escapeHtml(item.num)}</strong></td>
            <td>${escapeHtml(item.found?.title || 'مدرک مهندسی منضم')}</td>
            <td class="center-cell">${escapeHtml(item.found?.revision || 'Rev 00')}</td>
            <td class="center-cell">${escapeHtml(item.found?.discipline || '---')}</td>
            <td class="center-cell">${escapeHtml(item.found?.reviewCode ? DCC_REVIEW_CODE_LABELS[item.found.reviewCode] : '---')}</td>
          </tr>
        `,
          )
          .join('')
      : `<tr><td colspan="6" class="center-cell">مدرکی در فهرست اقلام ثبت نشده است</td></tr>`;

  return `
    <div class="section-block">
      <h3 class="section-title">مشخصات برگه ارسال رسمی مدارک مهندسی (Transmittal Cover Sheet)</h3>
      <table class="project-spec-table">
        <tr>
          <td class="spec-lbl">شماره ترانسمیتال</td>
          <td class="spec-val" dir="ltr" style="text-align:right;"><strong>${escapeHtml(trn.transmittalNumber)}</strong></td>
          <td class="spec-lbl">تاریخ ارسال</td>
          <td class="spec-val">${escapeHtml(trn.issueDate)}</td>
        </tr>
        <tr>
          <td class="spec-lbl">فرستنده (Sender)</td>
          <td class="spec-val">${escapeHtml(trn.senderOrg)}</td>
          <td class="spec-lbl">گیرنده (Receiver)</td>
          <td class="spec-val">${escapeHtml(trn.receiverOrg)}</td>
        </tr>
        <tr>
          <td class="spec-lbl">هدف از ارسال</td>
          <td class="spec-val">${escapeHtml(trn.purposeLabel || trn.purpose)}</td>
          <td class="spec-lbl">مهلت پاسخگویی ماده ۲۰</td>
          <td class="spec-val">${escapeHtml(trn.slaDeadlineDate || '---')} (${formatFaNumber(trn.elapsedDays ?? 0)} روز سپری‌شده)</td>
        </tr>
        <tr>
          <td class="spec-lbl">وضعیت پاسخگویی</td>
          <td class="spec-val"><strong>${escapeHtml(statusText)}</strong></td>
          <td class="spec-lbl">تاریخ پاسخ</td>
          <td class="spec-val">${escapeHtml(trn.replyDate || 'در انتظار')}</td>
        </tr>
      </table>
    </div>
    <div class="section-block">
      <h3 class="section-title">فهرست مدارک منضم به این ترانسمیتال</h3>
      <table class="data-table">
        <thead>
          <tr>
            <th style="width:36px;">ردیف</th>
            <th>شماره مدرک (DCC Code)</th>
            <th>عنوان مدرک</th>
            <th style="width:70px;">ویرایش</th>
            <th style="width:110px;">دیسیپلین</th>
            <th style="width:130px;">کد بررسی</th>
          </tr>
        </thead>
        <tbody>${docRows}</tbody>
      </table>
    </div>
    ${
      trn.consultantComment || trn.notes
        ? `<div class="section-block">
            <h3 class="section-title">توضیحات و نظرات ثبت‌شده</h3>
            <div class="note-box">${escapeHtml(trn.consultantComment || trn.notes || '')}</div>
          </div>`
        : ''
    }
  `;
};

const renderMdrRegisterHtml = (docs: DccDocument[], kpis: DccKpis): string => {
  const rows =
    docs.length > 0
      ? docs
          .map(
            (d, i) => `
          <tr>
            <td class="center-cell">${formatFaNumber(i + 1)}</td>
            <td dir="ltr" style="text-align:right; font-weight:700;">${escapeHtml(d.documentNumber)}</td>
            <td><strong>${escapeHtml(d.title)}</strong>${d.wbsCode ? `<div class="sub-txt">WBS: ${escapeHtml(d.wbsCode)}</div>` : ''}</td>
            <td class="center-cell">${escapeHtml(d.moduleLabel)}</td>
            <td class="center-cell">${escapeHtml(d.documentTypeLabel)}</td>
            <td class="center-cell">${escapeHtml(d.discipline)}</td>
            <td class="center-cell">${escapeHtml(d.revision)}${d.isSuperseded ? '<div class="sub-txt">منسوخ</div>' : d.isIfcApproved ? '<div class="sub-txt">IFC</div>' : ''}</td>
            <td class="center-cell">${escapeHtml(d.reviewCode || '---')}</td>
            <td class="center-cell">${escapeHtml(d.documentDate)}</td>
            <td class="center-cell">${escapeHtml(d.statusLabel)}</td>
          </tr>
        `,
          )
          .join('')
      : `<tr><td colspan="10" class="center-cell">هیچ سندی با فیلتر انتخاب‌شده یافت نشد.</td></tr>`;

  return `
    <div class="section-block">
      <div class="kpi-strip">
        <div class="kpi-box"><span>کل مدارک قابل دسترس</span><strong>${formatFaNumber(kpis.totalCount)}</strong></div>
        <div class="kpi-box"><span>مصوب نهایی / IFC</span><strong>${formatFaNumber(kpis.ifcCount)}</strong></div>
        <div class="kpi-box"><span>در انتظار بررسی</span><strong>${formatFaNumber(kpis.pendingCount)}</strong></div>
        <div class="kpi-box"><span>تاخیر ماده ۲۰</span><strong>${formatFaNumber(kpis.overdueSlaCount)}</strong></div>
      </div>
      <h3 class="section-title">فهرست جامع اسناد و مدارک مهندسی پروژه (Master Document Register)</h3>
      <table class="data-table">
        <thead>
          <tr>
            <th style="width:34px;">ردیف</th>
            <th style="width:120px;">کد مدرک</th>
            <th>عنوان سند / WBS</th>
            <th style="width:95px;">واحد منشأ</th>
            <th style="width:95px;">نوع مدرک</th>
            <th style="width:90px;">دیسیپلین</th>
            <th style="width:65px;">ویرایش</th>
            <th style="width:85px;">کد بررسی</th>
            <th style="width:78px;">تاریخ</th>
            <th style="width:110px;">وضعیت</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
};

const renderTransmittalRegisterHtml = (transmittals: DccTransmittal[]): string => {
  const rows =
    transmittals.length > 0
      ? transmittals
          .map((t, i) => {
            const stText =
              t.replyStatus === 'REPLIED_APPROVED'
                ? 'تایید شده'
                : t.replyStatus === 'REPLIED_WITH_COMMENTS'
                ? 'پاسخ با اصلاحات'
                : t.replyStatus === 'OVERDUE_SLA'
                ? 'تاخیر ماده ۲۰'
                : 'در انتظار پاسخ';
            return `
            <tr>
              <td class="center-cell">${formatFaNumber(i + 1)}</td>
              <td dir="ltr" style="text-align:right; font-weight:700;">${escapeHtml(t.transmittalNumber)}</td>
              <td>${escapeHtml(t.title || 'ارسال رسمی مدارک')}</td>
              <td>${escapeHtml(t.senderOrg)}</td>
              <td>${escapeHtml(t.receiverOrg)}</td>
              <td class="center-cell">${formatFaNumber(t.documentNumbers?.length || 0)} مدرک</td>
              <td class="center-cell">${escapeHtml(t.issueDate)}</td>
              <td class="center-cell">${escapeHtml(t.slaDeadlineDate || '---')}</td>
              <td class="center-cell"><strong>${escapeHtml(stText)}</strong></td>
            </tr>
          `;
          })
          .join('')
      : `<tr><td colspan="9" class="center-cell">هیچ برگه ارسال (Transmittal) ثبت نشده است.</td></tr>`;

  return `
    <div class="section-block">
      <h3 class="section-title">گزارش جامع نامه‌نگاری و برگه‌های ارسال مدارک (Transmittal Register)</h3>
      <table class="data-table">
        <thead>
          <tr>
            <th style="width:34px;">ردیف</th>
            <th style="width:120px;">شماره ترانسمیتال</th>
            <th>موضوع / شرح</th>
            <th style="width:110px;">فرستنده</th>
            <th style="width:110px;">گیرنده</th>
            <th style="width:70px;">اقلام</th>
            <th style="width:80px;">تاریخ ارسال</th>
            <th style="width:80px;">مهلت ماده ۲۰</th>
            <th style="width:100px;">وضعیت پاسخ</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
};

const renderSlaDelayReportHtml = (docs: DccDocument[]): string => {
  const overdueDocs = docs.filter((d) => d.isOverdueSla);
  const rows =
    overdueDocs.length > 0
      ? overdueDocs
          .map(
            (d, i) => `
          <tr>
            <td class="center-cell">${formatFaNumber(i + 1)}</td>
            <td dir="ltr" style="text-align:right; font-weight:700;">${escapeHtml(d.documentNumber)}</td>
            <td>${escapeHtml(d.title)}</td>
            <td class="center-cell">${escapeHtml(d.wbsCode || '---')}</td>
            <td class="center-cell">${escapeHtml(d.documentDate)}</td>
            <td class="center-cell">${formatFaNumber(d.slaAllowedDays || 14)} روز</td>
            <td class="center-cell">${formatFaNumber(d.elapsedReviewDays || 0)} روز</td>
            <td class="center-cell"><strong>+${formatFaNumber(Math.max(0, (d.elapsedReviewDays || 0) - (d.slaAllowedDays || 14)))} روز</strong></td>
            <td>${escapeHtml(d.statusLabel)}</td>
          </tr>
        `,
          )
          .join('')
      : `<tr><td colspan="9" class="center-cell">هیچ مدرکی دارای تاخیر از سقف ۱۴ روز ماده ۲۰ نیست.</td></tr>`;

  return `
    <div class="section-block">
      <div class="note-box">
        مبنای قانونی: مطابق ماده ۲۰ شرایط عمومی پیمان، مهلت قانونی بررسی و ابلاغ نظر مهندس مشاور بر نقشه‌ها و مدارک اجرایی ۱۴ روز تقویمی است. مدارک زیر از مهلت مقرر عبور کرده و قابلیت استناد در لوایح تمدید مدت پیمان (بخشنامه ۵۰۹۰) دارند.
      </div>
      <h3 class="section-title">فهرست مدارک دارای تاخیر بررسی مهندس مشاور / کارفرما</h3>
      <table class="data-table">
        <thead>
          <tr>
            <th style="width:34px;">ردیف</th>
            <th style="width:120px;">کد مدرک</th>
            <th>عنوان نقشه / سند</th>
            <th style="width:85px;">کد WBS</th>
            <th style="width:80px;">تاریخ ارسال</th>
            <th style="width:70px;">سقف مجاز</th>
            <th style="width:75px;">زمان سپری‌شده</th>
            <th style="width:80px;">تاخیر خالص</th>
            <th style="width:110px;">وضعیت فعلی</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
};

const renderAsBuiltHandoverHtml = (docs: DccDocument[], kpis: DccKpis): string => {
  const targetTypes = docs.filter((d) =>
    ['AS_BUILT', 'SHOP_DRAWING', 'LAB_TEST', 'NCR', 'HSE_NCR_SWO'].includes(d.documentType),
  );
  const shopCount = docs.filter((d) => d.documentType === 'SHOP_DRAWING').length;
  const asBuiltCount = docs.filter((d) => d.documentType === 'AS_BUILT').length;
  const labPassCount = docs.filter(
    (d) => d.documentType === 'LAB_TEST' && (String(d.status).includes('APPROV') || d.status === 'PASS'),
  ).length;
  const openNcrs = docs.filter(
    (d) =>
      (d.documentType === 'NCR' || d.documentType === 'HSE_NCR_SWO') &&
      !String(d.status).includes('APPROV') &&
      d.status !== 'CLOSED' &&
      d.status !== 'VERIFIED',
  ).length;

  const rows =
    targetTypes.length > 0
      ? targetTypes
          .map(
            (d, i) => `
          <tr>
            <td class="center-cell">${formatFaNumber(i + 1)}</td>
            <td dir="ltr" style="text-align:right;">${escapeHtml(d.documentNumber)}</td>
            <td>${escapeHtml(d.title)}</td>
            <td class="center-cell">${escapeHtml(d.documentTypeLabel)}</td>
            <td class="center-cell">${escapeHtml(d.revision)}</td>
            <td class="center-cell">${escapeHtml(d.statusLabel)}</td>
          </tr>
        `,
          )
          .join('')
      : `<tr><td colspan="6" class="center-cell">مدرکی جهت ارزیابی تحویل موقت ثبت نشده است.</td></tr>`;

  return `
    <div class="section-block">
      <div class="kpi-strip">
        <div class="kpi-box"><span>شاخص کل آمادگی تحویل موقت</span><strong>${formatFaNumber(kpis.asBuiltReadinessPercent)}%</strong></div>
        <div class="kpi-box"><span>نقشه چون‌ساخت / کارگاهی</span><strong>${formatFaNumber(asBuiltCount)} / ${formatFaNumber(shopCount)}</strong></div>
        <div class="kpi-box"><span>آزمایش‌های تاییدشده</span><strong>${formatFaNumber(labPassCount)}</strong></div>
        <div class="kpi-box"><span>NCRهای باز مانع تحویل</span><strong>${formatFaNumber(openNcrs)}</strong></div>
      </div>
      <h3 class="section-title">کارنامه مدارک مثبته تحویل موقت پروژه (موضوع ماده ۳۹ شرایط عمومی پیمان)</h3>
      <table class="data-table">
        <thead>
          <tr>
            <th style="width:36px;">ردیف</th>
            <th style="width:125px;">کد مدرک</th>
            <th>عنوان سند</th>
            <th style="width:130px;">نوع مدرک</th>
            <th style="width:70px;">ویرایش</th>
            <th style="width:130px;">وضعیت نهایی</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
};

export const buildOfficialDccReportParts = ({
  project,
  docs,
  transmittals,
  kpis,
  config,
}: {
  project: Project | undefined;
  docs: DccDocument[];
  transmittals: DccTransmittal[];
  kpis: DccKpis;
  config: DccReportConfig;
}): OfficialEstimateReportParts => {
  let reportTitle = 'دفتر جامع اسناد و مدارک مهندسی پروژه (MDR)';
  let subTitle = 'گزارش رسمی مرکز کنترل و بایگانی اسناد (DCC)';
  let docCode = `DCC-MDR-${project?.id || 'ALL'}`;
  let innerSectionsHtml = '';
  let sourceForSignatories: any[] = docs.slice(0, 12);

  if (config.kind === 'SINGLE_DOCUMENT') {
    const doc = docs.find((d) => d.id === config.selectedDocId) || docs[0];
    if (doc) {
      const docProject =
        project ||
        (doc.projectId
          ? DccService.getProjects().find((p) => String(p.id) === String(doc.projectId))
          : undefined);
      const originParts = buildOriginModuleSingleDocumentParts(doc, docProject, {
        ...config,
        includeDigitalSignatures: false,
      });
      if (originParts) {
        return originParts;
      }
      reportTitle = `برگه شناسنامه و گردش کار مدرک: ${doc.documentTypeLabel}`;
      subTitle = doc.title;
      docCode = doc.documentNumber || doc.id;
      innerSectionsHtml = renderSingleDocumentHtml(doc, config);
      sourceForSignatories = [doc.rawItem || doc];
    } else {
      innerSectionsHtml = `<p class="empty-note">سند انتخاب‌شده یافت نشد.</p>`;
    }
  } else if (config.kind === 'SINGLE_TRANSMITTAL') {
    const trn = transmittals.find((t) => t.id === config.selectedTransmittalId) || transmittals[0];
    if (trn) {
      reportTitle = 'برگه ارسال رسمی مدارک مهندسی (Transmittal Cover Sheet)';
      subTitle = trn.title || trn.purposeLabel || '';
      docCode = trn.transmittalNumber;
      innerSectionsHtml = renderSingleTransmittalHtml(trn, docs);
      sourceForSignatories = docs.filter((d) => trn.documentNumbers?.includes(d.documentNumber)).slice(0, 6);
    } else {
      innerSectionsHtml = `<p class="empty-note">برگه ارسال انتخاب‌شده یافت نشد.</p>`;
    }
  } else if (config.kind === 'TRANSMITTAL_REGISTER') {
    reportTitle = 'دفتر جامع برگه‌های ارسال رسمی (Transmittal Register)';
    subTitle = 'پایش ارسال و دریافت بین سازمانی و مهلت پاسخگویی ماده ۲۰';
    docCode = `DCC-TRN-REG-${project?.id || 'ALL'}`;
    innerSectionsHtml = renderTransmittalRegisterHtml(transmittals);
  } else if (config.kind === 'SLA_DELAY_REPORT') {
    reportTitle = 'گزارش مستندات تاخیر بررسی مدارک مهندسی (ماده ۲۰ پیمان)';
    subTitle = 'مدارک دارای تاخیر بیش از ۱۴ روز در گردش مشاور / کارفرما';
    docCode = `DCC-SLA20-${project?.id || 'ALL'}`;
    innerSectionsHtml = renderSlaDelayReportHtml(docs);
  } else if (config.kind === 'AS_BUILT_HANDOVER_REPORT') {
    reportTitle = 'کارنامه آمادگی تحویل موقت و مدارک چون‌ساخت (ماده ۳۹)';
    subTitle = 'ارزیابی جامع تکمیل As-Built، تست‌های آزمایشگاهی و بستن عدم انطباق‌ها';
    docCode = `DCC-HANDOVER39-${project?.id || 'ALL'}`;
    innerSectionsHtml = renderAsBuiltHandoverHtml(docs, kpis);
  } else {
    innerSectionsHtml = renderMdrRegisterHtml(docs, kpis);
  }

  // In DCC Archive, always render standard 3-tier signature boxes showing only already-committed
  // workflowHistory signatures (includeDigitalSignatures = false so no live signing is active in DCC).
  const signatories: OfficialSignatoryBox[] = resolveAggregatedSignatories(
    sourceForSignatories,
    project,
    false,
  );

  const scopeText =
    config.scopeMode === 'ACTIVE_FILTERS' && config.activeFiltersSummary
      ? config.activeFiltersSummary
      : 'کلیه اسناد قابل دسترس سازمان در پروژه';

  const parts = assembleOfficialReportParts({
    project,
    reportTitle,
    subTitle,
    docCode,
    scopeText,
    orientation: config.orientation,
    innerSectionsHtml,
    signatories,
  });

  // Inject compact helper classes compatible with both standalone preview and #hamyar-official-print-root
  const scopeRule = (sel: string, rules: string) =>
    `${sel}, #hamyar-official-print-root ${sel} { ${rules} }`;
  const extraCss = `
    ${scopeRule('.section-block', 'margin-top: 10px;')}
    ${scopeRule('.section-title', 'font-size: 11px; font-weight: 800; color: #0f172a; border-bottom: 1.5px solid #cbd5e1; padding-bottom: 4px; margin: 10px 0 6px 0;')}
    ${scopeRule('.note-box', 'background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; font-size: 10px; line-height: 1.7; color: #1e293b;')}
    ${scopeRule('.sub-txt', 'font-size: 8.5px; color: #64748b; margin-top: 2px;')}
    ${scopeRule('.kpi-strip', 'display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 8px;')}
    ${scopeRule('.kpi-box', 'border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 8px; background: #f8fafc; text-align: center;')}
    ${scopeRule('.kpi-box span', 'display: block; font-size: 8.5px; color: #475569; margin-bottom: 2px;')}
    ${scopeRule('.kpi-box strong', 'font-size: 12px; font-weight: 900; color: #0f172a;')}
    ${scopeRule('.empty-note', 'text-align: center; padding: 18px; color: #64748b; font-size: 10px;')}
  `;

  return {
    ...parts,
    portalCss: `${parts.portalCss}\n${extraCss}`,
    printableHtml: parts.printableHtml.replace('</style>', `${extraCss}\n</style>`),
    standaloneHtml: parts.standaloneHtml.replace('</style>', `${extraCss}\n</style>`),
  };
};
