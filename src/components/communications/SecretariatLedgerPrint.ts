import { OfficialLetter, Project } from '../../../types';
import { SystemUser, Organization } from '../../../systemAdminTypes';
import {
  OfficialEstimateReportParts,
  OfficialPrintOrientation,
  assembleOfficialReportParts,
  escapeHtml,
  resolveAggregatedSignatories,
  triggerSynchronousPortalPrint,
} from '../../../services/officialReportTemplate';

export const buildSecretariatLedgerReportParts = (
  filteredLetters: OfficialLetter[],
  activeProject?: Project | any,
  currentOrg?: Organization | any,
  currentUser?: SystemUser | any,
  targetOrgId?: string,
  orientation: OfficialPrintOrientation = 'landscape',
): OfficialEstimateReportParts => {
  const orgName = currentOrg?.name || 'دفتر مرکزی / مدیریت پروژه';
  const userOrgIdResolved = targetOrgId || currentUser?.orgId;

  const getLetterStreamCategory = (letter: OfficialLetter, userOrgId?: string) => {
    if (letter.scope === 'INTERNAL') return 'INTERNAL';
    if (userOrgId && letter.senderOrgId === userOrgId) return 'OUTGOING';
    if (userOrgId && letter.receiverOrgId === userOrgId) return 'INCOMING';
    const isTranscript = (letter.transcripts || []).some(
      (t: any) =>
        t.orgId === userOrgId ||
        (userOrgId && currentOrg?.name && t.orgName?.includes(currentOrg.name)),
    );
    if (isTranscript) return 'TRANSCRIPT';
    if ((letter as any).direction === 'INCOMING') return 'INCOMING';
    if ((letter as any).direction === 'OUTGOING') return 'OUTGOING';
    return 'INCOMING';
  };

  const totalCount = filteredLetters.length;
  const incomingCount = filteredLetters.filter(
    (l) => getLetterStreamCategory(l, userOrgIdResolved) === 'INCOMING',
  ).length;
  const outgoingCount = filteredLetters.filter(
    (l) => getLetterStreamCategory(l, userOrgIdResolved) === 'OUTGOING',
  ).length;
  const internalCount = filteredLetters.filter(
    (l) => getLetterStreamCategory(l, userOrgIdResolved) === 'INTERNAL',
  ).length;
  const urgentCount = filteredLetters.filter(
    (l) => l.priority === 'URGENT' || l.priority === 'VERY_URGENT' || l.priority === 'INSTANT',
  ).length;
  const withAttachmentCount = filteredLetters.filter(
    (l) => l.attachments && l.attachments.length > 0,
  ).length;

  const kpiSectionHtml = `
    <section class="block-gap keep-together">
      <div class="section-bar">۱. خلاصه آماری مکاتبات دبیرخانه (${escapeHtml(orgName)})</div>
      <table class="formal-table compact-table center-cells">
        <thead>
          <tr>
            <th>کل مکاتبات ثبت‌شده</th>
            <th>نامه‌های وارده</th>
            <th>نامه‌های صادره</th>
            <th>مکاتبات داخلی</th>
            <th>نامه‌های فوری / آنی</th>
            <th>دارای پیوست فنی/اداری</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="num-cell strong">${totalCount.toLocaleString('fa-IR')} فقره</td>
            <td class="num-cell strong">${incomingCount.toLocaleString('fa-IR')} فقره</td>
            <td class="num-cell strong">${outgoingCount.toLocaleString('fa-IR')} فقره</td>
            <td class="num-cell strong">${internalCount.toLocaleString('fa-IR')} فقره</td>
            <td class="num-cell strong">${urgentCount.toLocaleString('fa-IR')} فقره</td>
            <td class="num-cell strong">${withAttachmentCount.toLocaleString('fa-IR')} فقره</td>
          </tr>
        </tbody>
      </table>
    </section>
  `;

  const tableRowsHtml =
    filteredLetters.length === 0
      ? `
        <tr>
          <td colspan="11" class="empty-cell">
            هیچ مکاتبه‌ای جهت نمایش در دفتر اندیکاتور یافت نشد.
          </td>
        </tr>
      `
      : filteredLetters
          .map((l, index) => {
            const stream = getLetterStreamCategory(l, userOrgIdResolved);
            const streamLabel =
              stream === 'INCOMING'
                ? 'وارده'
                : stream === 'OUTGOING'
                  ? 'صادره'
                  : stream === 'INTERNAL'
                    ? 'داخلی'
                    : 'رونوشت';

            const typeLabel =
              l.letterType === 'TECHNICAL'
                ? 'فنی'
                : l.letterType === 'ADMINISTRATIVE'
                  ? 'اداری'
                  : l.letterType === 'FINANCIAL'
                    ? 'مالی'
                    : l.letterType === 'SAFETY'
                      ? 'HSE'
                      : l.letterType === 'CONTRACTUAL'
                        ? 'حقوقی'
                        : 'سایر';

            const isUrgent =
              l.priority === 'URGENT' ||
              l.priority === 'VERY_URGENT' ||
              l.priority === 'INSTANT';
            const priorityLabel =
              l.priority === 'INSTANT'
                ? 'آنی'
                : l.priority === 'VERY_URGENT'
                  ? 'خیلی فوری'
                  : l.priority === 'URGENT'
                    ? 'فوری'
                    : 'عادی';

            const displayIndicator =
              stream === 'INCOMING' && l.incomingIndicatorNumber
                ? `${l.indicatorNumber || '---'} (وارده: ${l.incomingIndicatorNumber})`
                : l.indicatorNumber || 'ثبت‌نشده';

            return `
              <tr class="${isUrgent ? 'deduction-row' : ''}">
                <td class="center-cell mono-code">${(index + 1).toLocaleString('fa-IR')}</td>
                <td class="center-cell mono-code strong highlight-col">${escapeHtml(displayIndicator)}</td>
                <td class="center-cell"><span class="type-tag">${streamLabel}</span></td>
                <td class="center-cell mono-code">${escapeHtml(l.letterNumber || '---')}</td>
                <td class="center-cell mono-code">${escapeHtml(l.date || '---')}</td>
                <td class="desc-cell">
                  <div class="strong">${escapeHtml(l.senderOrgName || '---')}</div>
                  ${l.senderUserFullName ? `<div class="row-subnote">${escapeHtml(l.senderUserFullName)}</div>` : ''}
                </td>
                <td class="desc-cell strong">${escapeHtml(l.receiverTitle || '---')}</td>
                <td class="desc-cell strong">${escapeHtml(l.subject || '---')}</td>
                <td class="center-cell">${typeLabel}</td>
                <td class="center-cell">
                  <span class="type-tag ${isUrgent ? 'type-deduction' : ''}">${priorityLabel}</span>
                </td>
                <td class="center-cell">
                  ${l.attachments && l.attachments.length > 0 ? `${l.attachments.length.toLocaleString('fa-IR')} مورد` : 'ندارد'}
                </td>
              </tr>
            `;
          })
          .join('');

  const ledgerSectionHtml = `
    <section class="block-gap">
      <div class="section-bar">۲. فهرست تفصیلی مکاتبات دفتر اندیکاتور — ${escapeHtml(orgName)} (${totalCount.toLocaleString('fa-IR')} فقره)</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 30px;">ردیف</th>
            <th style="width: 76px;">کد اندیکاتور</th>
            <th style="width: 54px;">جریان</th>
            <th style="width: 86px;">شماره نامه</th>
            <th style="width: 68px;">تاریخ</th>
            <th style="width: 125px;">فرستنده / مبدأ</th>
            <th style="width: 125px;">گیرنده / مقصد</th>
            <th>موضوع و خلاصه مکاتبه</th>
            <th style="width: 48px;">نوع</th>
            <th style="width: 56px;">فوریت</th>
            <th style="width: 52px;">پیوست</th>
          </tr>
        </thead>
        <tbody>
          ${tableRowsHtml}
        </tbody>
      </table>
    </section>
  `;

  const signatories = resolveAggregatedSignatories(filteredLetters, activeProject, true);

  return assembleOfficialReportParts({
    project: activeProject,
    docCode: `SEC-IND-${Date.now().toString().slice(-6)}`,
    reportTitle: `دفتر ثبت اندیکاتور و گزارش مکاتبات دبیرخانه (${orgName})`,
    subTitle: 'دبیرخانه و کنترل مکاتبات رسمی پروژه (Secretariat Ledger)',
    scopeText: `${orgName} — ${totalCount.toLocaleString('fa-IR')} فقره`,
    orientation,
    innerSectionsHtml: `${kpiSectionHtml}${ledgerSectionHtml}`,
    signatories,
  });
};

export const printSecretariatLedger = (
  filteredLetters: OfficialLetter[],
  activeProject?: Project | any,
  currentOrg?: Organization | any,
  currentUser?: SystemUser | any,
  targetOrgId?: string,
) => {
  const parts = buildSecretariatLedgerReportParts(
    filteredLetters,
    activeProject,
    currentOrg,
    currentUser,
    targetOrgId,
    'landscape',
  );
  triggerSynchronousPortalPrint(parts.portalCss, parts.bodyHtml, parts.title, parts.standaloneHtml, parts.docCode);
};
