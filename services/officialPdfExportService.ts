let pdfExportLibsPromise: Promise<{
  html2canvas: typeof import('html2canvas')['default'];
  jsPDF: typeof import('jspdf')['jsPDF'];
}> | null = null;

const loadPdfExportLibraries = () => {
  if (!pdfExportLibsPromise) {
    pdfExportLibsPromise = Promise.all([import('html2canvas'), import('jspdf')]).then(
      ([html2canvasMod, jspdfMod]) => ({
        html2canvas: html2canvasMod.default,
        jsPDF: jspdfMod.jsPDF,
      }),
    );
  }
  return pdfExportLibsPromise;
};

export interface PrintableReportPayload {
  title?: string;
  docCode?: string;
  standaloneHtml?: string;
  portalCss?: string;
  bodyHtml?: string;
  orientation?: 'portrait' | 'landscape';
}

export const showFloatingPrintToast = (
  message: string,
  variant: 'info' | 'success' | 'error' = 'info',
  durationMs = 4500,
): void => {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('hamyar-print-status-toast');
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }

  const bg =
    variant === 'success'
      ? '#065f46'
      : variant === 'error'
        ? '#991b1b'
        : '#0f172a';
  const border =
    variant === 'success'
      ? '#10b981'
      : variant === 'error'
        ? '#ef4444'
        : '#334155';

  const toast = document.createElement('div');
  toast.id = 'hamyar-print-status-toast';
  toast.setAttribute('dir', 'rtl');
  toast.style.cssText = [
    'position: fixed',
    'bottom: 24px',
    'left: 50%',
    'transform: translateX(-50%)',
    'z-index: 2147483647',
    `background: ${bg}`,
    'color: #ffffff',
    `border: 1px solid ${border}`,
    'border-radius: 14px',
    'padding: 11px 18px',
    'font-family: Vazirmatn, Tahoma, sans-serif',
    'font-size: 12.5px',
    'font-weight: 700',
    'box-shadow: 0 18px 40px rgba(0, 0, 0, 0.35)',
    'max-width: 92vw',
    'text-align: center',
    'line-height: 1.65',
    'pointer-events: none',
  ].join(';');
  toast.textContent = message;
  document.body.appendChild(toast);

  if (durationMs > 0) {
    window.setTimeout(() => {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, durationMs);
  }
};

export const detectReportOrientation = (
  payload: PrintableReportPayload,
): 'portrait' | 'landscape' => {
  if (payload.orientation) return payload.orientation;
  const cssSource = `${payload.standaloneHtml || ''}\n${payload.portalCss || ''}`;
  if (/size\s*:\s*A4\s+landscape/i.test(cssSource)) {
    return 'landscape';
  }
  return 'portrait';
};

export const buildIsolatedStandaloneHtml = (
  payload: PrintableReportPayload,
): string => {
  if (payload.standaloneHtml && payload.standaloneHtml.trim().length > 0) {
    // Ensure Vazirmatn web font link exists so html2canvas renders authentic glyphs
    if (!/fonts\.googleapis\.com\/css2\?family=Vazirmatn/i.test(payload.standaloneHtml)) {
      return payload.standaloneHtml.replace(
        /<head([^>]*)>/i,
        `<head$1>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800&display=swap" rel="stylesheet" />`,
      );
    }
    return payload.standaloneHtml;
  }

  const title = payload.title || 'گزارش رسمی سامانه همیار';
  const rawCss = (payload.portalCss || '')
    .replace(/@media\s+screen\s*\{[\s\S]*?#hamyar-official-print-root[\s\S]*?\}\s*\}/gi, '')
    .replace(/#hamyar-official-print-root\s*\{\s*display\s*:\s*none\s*!important\s*;?\s*\}/gi, '');

  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${title.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: 'Vazirmatn', Tahoma, sans-serif;
      direction: rtl;
    }
    ${rawCss}
  </style>
</head>
<body>
  <div id="hamyar-official-print-root" dir="rtl" style="display:block !important;">
    ${payload.bodyHtml || ''}
  </div>
</body>
</html>`;
};

const waitForIframeResources = async (iframeDoc: Document): Promise<void> => {
  try {
    const fontsReady = (iframeDoc as unknown as { fonts?: { ready?: Promise<unknown> } }).fonts?.ready;
    if (fontsReady && typeof fontsReady.then === 'function') {
      await Promise.race([
        fontsReady,
        new Promise((resolve) => setTimeout(resolve, 2600)),
      ]);
    }
  } catch {
    // ignore font wait errors
  }

  try {
    const imgs = Array.from(iframeDoc.querySelectorAll('img'));
    const pending = imgs
      .filter((img) => !img.complete)
      .map(
        (img) =>
          new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
          }),
      );
    if (pending.length > 0) {
      await Promise.race([
        Promise.all(pending),
        new Promise((resolve) => setTimeout(resolve, 2200)),
      ]);
    }
  } catch {
    // ignore image wait errors
  }

  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
};

/**
 * Ensures clean symmetric vertical padding and middle alignment inside the off-screen PDF iframe.
 * Combined with the host-document Tailwind `img { display: inline }` fix for html2canvas's
 * internal FontMetrics probe, this aligns PDF text vertically dead-center just like native print.
 */
const calibratePersianVerticalAlignmentForPdf = (iframeDoc: Document): void => {
  const win = iframeDoc.defaultView;
  if (!win || !iframeDoc.body) return;

  const cellAndBoxSelector = [
    'td',
    'th',
    '.spec-lbl',
    '.spec-val',
    '.meta-lbl',
    '.meta-val',
    '.desc-cell',
    '.section-bar',
    '.sec-title',
    '.sub-note-bar',
    '.pricelist-banner',
    '.kpi-box',
    '.kpi-label',
    '.kpi-lbl',
    '.kpi-val',
    '.hr-kpi-card',
    '.hr-kpi-val',
    '.hr-kpi-lbl',
    '.hr-section-title',
    '.sig-tier-head',
    '.sig-role',
    '.sig-person',
    '.sig-title',
    '.sig-org',
    '.sig-meta',
    '.sig-placeholder',
    '.doc-main-title',
    '.doc-sub-title',
    '.system-name',
    '.empty-cell',
    '.empty-box',
    '.resolution-box',
    '.running-header',
  ].join(', ');

  const elements = Array.from(iframeDoc.querySelectorAll<HTMLElement>(cellAndBoxSelector));

  elements.forEach((el) => {
    if (el.classList.contains('official-page-shell-cell') || el.classList.contains('meta-cell')) {
      return;
    }
    if ((el.tagName === 'TD' || el.tagName === 'TH') && el.querySelector('table')) {
      return;
    }

    const computed = win.getComputedStyle(el);
    if (computed.display === 'none') return;

    // Enforce horizontal and vertical centering inside table cells and field boxes
    if (
      el.tagName === 'TD' ||
      el.tagName === 'TH' ||
      el.classList.contains('spec-lbl') ||
      el.classList.contains('spec-val') ||
      el.classList.contains('meta-lbl') ||
      el.classList.contains('meta-val') ||
      el.classList.contains('desc-cell')
    ) {
      el.style.setProperty('text-align', 'center', 'important');
      el.style.setProperty('vertical-align', 'middle', 'important');
    }

    const isSignatureInnerLine =
      el.classList.contains('sig-role') ||
      el.classList.contains('sig-person') ||
      el.classList.contains('sig-title') ||
      el.classList.contains('sig-org') ||
      el.classList.contains('sig-meta') ||
      el.classList.contains('sig-placeholder');

    if (isSignatureInnerLine) {
      el.style.setProperty('text-align', 'center', 'important');
      el.style.setProperty('overflow', 'visible', 'important');
      return;
    }

    // Keep vertical padding symmetric with a subtle 0.5px balance for html2canvas's +1px baseline constant
    const padTop = parseFloat(computed.paddingTop) || 0;
    const padBottom = parseFloat(computed.paddingBottom) || 0;
    const isMetaOrTableCell =
      el.tagName === 'TD' ||
      el.tagName === 'TH' ||
      el.classList.contains('section-bar') ||
      el.classList.contains('sec-title');
    const minPad = isMetaOrTableCell ? 3 : 2;
    const symmetricPad = Math.max(minPad, Number(((padTop + padBottom) / 2).toFixed(1)));
    const nextTop = Math.max(2, Number((symmetricPad - 0.5).toFixed(1)));
    const nextBottom = Number((symmetricPad + 0.5).toFixed(1));

    el.style.setProperty('padding-top', `${nextTop}px`, 'important');
    el.style.setProperty('padding-bottom', `${nextBottom}px`, 'important');

    if (el.classList.contains('sig-tier-head')) {
      el.style.setProperty('overflow', 'visible', 'important');
      el.style.setProperty('height', 'auto', 'important');
      el.style.setProperty('max-height', 'none', 'important');
    }
  });
};

const createRtlFooterDataUrl = (
  leftText: string,
  rightText: string,
  widthPx: number,
): string => {
  const scale = 3;
  const heightPx = 22;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(widthPx * scale);
  canvas.height = Math.round(heightPx * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, widthPx, heightPx);

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(0, 2);
  ctx.lineTo(widthPx, 2);
  ctx.stroke();

  ctx.fillStyle = '#475569';
  ctx.font = '600 9.5px Vazirmatn, Tahoma, sans-serif';
  ctx.textBaseline = 'middle';

  ctx.direction = 'rtl';
  ctx.textAlign = 'left';
  ctx.fillText(leftText, 2, 13);

  ctx.textAlign = 'right';
  ctx.fillText(rightText, widthPx - 2, 13);

  return canvas.toDataURL('image/png');
};

const sanitizePdfFilename = (title?: string, docCode?: string): string => {
  const base = (title || docCode || 'hamyar-official-report')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, '_')
    .trim()
    .slice(0, 80);
  const dateStamp = new Date().toISOString().slice(0, 10);
  return `${base || 'hamyar_report'}_${dateStamp}.pdf`;
};

/**
 * Generates and downloads a crisp, lossless-PNG, high-DPI, vertically-calibrated multi-page A4 PDF
 * from the isolated report HTML using html2canvas + jsPDF.
 */
export const downloadOfficialReportPdf = async (
  payload: PrintableReportPayload,
  options?: { silentToast?: boolean },
): Promise<boolean> => {
  if (typeof document === 'undefined') return false;

  const orientation = detectReportOrientation(payload);
  const isLandscape = orientation === 'landscape';
  const paperWidthPx = isLandscape ? 1123 : 794;
  const html = buildIsolatedStandaloneHtml(payload);

  if (!options?.silentToast) {
    showFloatingPrintToast('در حال تولید فایل PDF رسمی با وضوح بالا (A4)...', 'info', 0);
  }

  // Start loading html2canvas & jsPDF in parallel with off-screen iframe rendering
  const pdfLibsTask = loadPdfExportLibraries();

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = [
    'position: fixed',
    'left: -14000px',
    'top: 0',
    `width: ${paperWidthPx}px`,
    'height: 1200px',
    'border: 0',
    'background: #ffffff',
    'pointer-events: none',
    'z-index: -1',
  ].join(';');

  document.body.appendChild(iframe);

  // CRITICAL FIX for html2canvas v1.4.1 + Tailwind Preflight:
  // html2canvas measures font baselines using `new FontMetrics(document)` on the HOST document,
  // appending `<span>Hidden Text</span><img width="1" height="1" src="data:image/gif;base64,R0lGODlhAQAB...">`.
  // Tailwind Preflight sets `img { display: block; height: auto; }` globally on the host document,
  // pushing that probe <img> onto a new line below <span> and inflating `baseline` by ~8-12px!
  // Temporarily forcing ONLY that hidden 1x1 probe <img> back to `display: inline; width: 1px; height: 1px;`
  // restores exact browser-accurate vertical centering for every text node in the generated PDF.
  const hostFontMetricsFixStyle = document.createElement('style');
  hostFontMetricsFixStyle.id = 'hamyar-html2canvas-fontmetrics-fix';
  hostFontMetricsFixStyle.textContent = `
    body > div > img[src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"] {
      display: inline !important;
      width: 1px !important;
      height: 1px !important;
      max-width: none !important;
    }
  `;
  document.head.appendChild(hostFontMetricsFixStyle);

  try {
    try {
      const hostFonts = (document as unknown as { fonts?: { ready?: Promise<unknown> } }).fonts?.ready;
      if (hostFonts && typeof hostFonts.then === 'function') {
        await Promise.race([hostFonts, new Promise((resolve) => setTimeout(resolve, 1200))]);
      }
    } catch {
      // ignore host font ready errors
    }
    await new Promise<void>((resolve) => {
      const done = () => resolve();
      iframe.addEventListener('load', done, { once: true });
      const doc = iframe.contentDocument;
      if (doc) {
        doc.open();
        doc.write(html);
        doc.close();
      } else {
        iframe.srcdoc = html;
      }
      setTimeout(done, 1200);
    });

    const iframeDoc = iframe.contentDocument;
    if (!iframeDoc || !iframeDoc.body) {
      throw new Error('Iframe document unavailable');
    }

    // Ensure full document width/height without scroll clipping and clean print-like appearance
    const styleFix = iframeDoc.createElement('style');
    styleFix.textContent = `
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        width: ${paperWidthPx}px !important;
        overflow: visible !important;
        -webkit-font-smoothing: antialiased !important;
      }
      .no-print-toolbar, .no-print { display: none !important; }
      .sheet-container {
        width: ${paperWidthPx}px !important;
        max-width: ${paperWidthPx}px !important;
        padding: 4px 8px !important;
        box-sizing: border-box !important;
        background: #ffffff !important;
      }
      table td, table th {
        vertical-align: middle !important;
      }
    `;
    iframeDoc.head.appendChild(styleFix);

    await waitForIframeResources(iframeDoc);

    // Calibrate Vazirmatn text baseline offset ONLY inside the PDF capture iframe
    calibratePersianVerticalAlignmentForPdf(iframeDoc);

    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });

    const targetEl =
      (iframeDoc.querySelector('.sheet-container') as HTMLElement | null) ||
      iframeDoc.body;

    const fullHeight = Math.max(
      targetEl.scrollHeight,
      iframeDoc.documentElement.scrollHeight,
      400,
    );
    iframe.style.height = `${fullHeight + 80}px`;

    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });

    // Collect vertical intervals (in CSS px relative to targetEl) that should NOT be split mid-element
    const targetRect = targetEl.getBoundingClientRect();
    interface BreakZone {
      top: number;
      bottom: number;
    }
    const avoidZones: BreakZone[] = [];

    const atomicElements = targetEl.querySelectorAll<HTMLElement>(
      '.sig-tier-card, .sig-section, .doc-header-table, .project-spec-table, table tr, .id-card, .hr-dossier-hero',
    );
    atomicElements.forEach((el) => {
      if (
        el.classList.contains('official-page-shell-row') ||
        el.parentElement?.classList.contains('official-page-thead') ||
        el.parentElement?.classList.contains('official-page-tbody') ||
        el.parentElement?.classList.contains('official-page-tfoot')
      ) {
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.height <= 2 || rect.height > 260) return;
      const top = rect.top - targetRect.top;
      const bottom = rect.bottom - targetRect.top;
      avoidZones.push({ top, bottom });
    });

    // Prevent orphaned section headers at page bottom
    targetEl.querySelectorAll<HTMLElement>('.section-bar, .sec-title, .pricelist-banner').forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.height <= 2) return;
      const top = rect.top - targetRect.top;
      avoidZones.push({ top, bottom: top + rect.height + 28 });
    });

    // Always render at 3x (~288 DPI) lossless PNG so small Persian text & signatures remain crystal-clear
    const FIXED_SCALE = 3;
    const pageW = isLandscape ? 297 : 210;
    const pageH = isLandscape ? 210 : 297;
    const marginX = 10;
    const marginTop = 10;
    const marginBottom = 12;
    const contentW = pageW - marginX * 2;
    const contentH = pageH - marginTop - marginBottom;

    const cssWidthPx = Math.max(targetEl.offsetWidth, targetEl.scrollWidth, paperWidthPx);
    const cssHeightPx = Math.max(targetEl.offsetHeight, targetEl.scrollHeight, fullHeight);
    const cssPxPerMm = cssWidthPx / contentW;
    const maxSliceHeightCssPx = Math.floor(contentH * cssPxPerMm);

    const sortedZones = avoidZones
      .slice()
      .sort((a, b) => a.top - b.top);

    const theadEl = targetEl.querySelector<HTMLElement>('.official-page-thead');
    const tbodyEl = targetEl.querySelector<HTMLElement>('.official-page-tbody');
    const tfootEl = targetEl.querySelector<HTMLElement>('.official-page-tfoot');

    const hasRepeatingPageShell = Boolean(theadEl && tbodyEl && tfootEl);
    const fitsOnSinglePage = cssHeightPx <= maxSliceHeightCssPx + 6;

    const { html2canvas, jsPDF } = await pdfLibsTask;

    const pdf = new jsPDF({
      orientation: isLandscape ? 'landscape' : 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    const footerBrand = `سامانه جامع مدیریت و کنترل پروژه همیار${payload.docCode ? ` | کد مدرک: ${payload.docCode}` : ''}`;

    const canCaptureInSinglePass = cssHeightPx * FIXED_SCALE <= 13200;
    const masterCanvas = canCaptureInSinglePass
      ? await html2canvas(targetEl, {
          scale: FIXED_SCALE,
          useCORS: true,
          allowTaint: true,
          backgroundColor: '#ffffff',
          width: cssWidthPx,
          height: cssHeightPx,
          windowWidth: paperWidthPx,
          windowHeight: cssHeightPx + 80,
          logging: false,
          scrollX: 0,
          scrollY: 0,
        })
      : null;

    const cropSliceToDataUrl = async (startCssY: number, endCssY: number): Promise<string> => {
      const sliceCssH = Math.max(1, endCssY - startCssY);
      if (masterCanvas) {
        const ratio = masterCanvas.width / cssWidthPx;
        const startPx = Math.max(0, Math.round(startCssY * ratio));
        const endPx = Math.min(masterCanvas.height, Math.round(endCssY * ratio));
        const sliceH = Math.max(1, endPx - startPx);

        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = masterCanvas.width;
        pageCanvas.height = sliceH;

        const ctx = pageCanvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, masterCanvas.width, sliceH);
          ctx.drawImage(
            masterCanvas,
            0,
            startPx,
            masterCanvas.width,
            sliceH,
            0,
            0,
            masterCanvas.width,
            sliceH,
          );
        }
        return pageCanvas.toDataURL('image/png');
      }

      const sliceCanvas = await html2canvas(targetEl, {
        scale: FIXED_SCALE,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff',
        x: 0,
        y: startCssY,
        width: cssWidthPx,
        height: sliceCssH,
        windowWidth: paperWidthPx,
        windowHeight: cssHeightPx + 80,
        logging: false,
        scrollX: 0,
        scrollY: 0,
      });
      return sliceCanvas.toDataURL('image/png');
    };

    let totalPages = 1;

    if (hasRepeatingPageShell && !fitsOnSinglePage && theadEl && tbodyEl && tfootEl) {
      const theadRect = theadEl.getBoundingClientRect();
      const tbodyRect = tbodyEl.getBoundingClientRect();
      const tfootRect = tfootEl.getBoundingClientRect();

      const theadStart = Math.max(0, theadRect.top - targetRect.top);
      const theadEnd = Math.max(theadStart + 1, theadRect.bottom - targetRect.top);
      const theadCssH = theadEnd - theadStart;

      const tfootStart = Math.max(0, tfootRect.top - targetRect.top);
      const tfootEnd = Math.max(tfootStart + 1, tfootRect.bottom - targetRect.top);
      const tfootCssH = tfootEnd - tfootStart;

      const tbodyStart = Math.max(theadEnd, tbodyRect.top - targetRect.top);
      const tbodyEnd = Math.max(tbodyStart + 1, Math.min(tfootStart, tbodyRect.bottom - targetRect.top));

      const maxBodySliceCssH = Math.max(
        120,
        Math.floor(maxSliceHeightCssPx - theadCssH - tfootCssH - 3),
      );

      const bodySlices: { start: number; end: number }[] = [];
      let cursor = tbodyStart;

      while (cursor < tbodyEnd - 2) {
        let targetEnd = Math.min(tbodyEnd, cursor + maxBodySliceCssH);

        if (targetEnd < tbodyEnd) {
          for (let pass = 0; pass < 5; pass++) {
            let adjusted = false;
            for (const zone of sortedZones) {
              if (zone.top < tbodyStart || zone.bottom > tbodyEnd) continue;
              if (zone.top < targetEnd && zone.bottom > targetEnd) {
                const zoneH = zone.bottom - zone.top;
                const zoneFits = zoneH <= maxBodySliceCssH * 0.45;
                const leavesFullPageContent = zone.top - cursor >= maxBodySliceCssH * 0.55;
                if (zoneFits && leavesFullPageContent) {
                  targetEnd = Math.max(cursor + 16, Math.floor(zone.top) - 1);
                  adjusted = true;
                  break;
                }
              }
            }
            if (!adjusted) break;
          }
        }

        if (targetEnd <= cursor) {
          targetEnd = Math.min(tbodyEnd, cursor + maxBodySliceCssH);
        }

        bodySlices.push({ start: cursor, end: targetEnd });
        cursor = targetEnd;
      }

      if (bodySlices.length === 0) {
        bodySlices.push({ start: tbodyStart, end: tbodyEnd });
      }

      totalPages = bodySlices.length;
      const theadImgData = await cropSliceToDataUrl(theadStart, theadEnd);
      const tfootImgData = await cropSliceToDataUrl(tfootStart, tfootEnd);
      const theadMm = theadCssH / cssPxPerMm;
      const tfootMm = tfootCssH / cssPxPerMm;

      for (let idx = 0; idx < bodySlices.length; idx++) {
        const slice = bodySlices[idx];
        if (idx > 0) {
          pdf.addPage('a4', isLandscape ? 'landscape' : 'portrait');
        }

        const bodySliceCssH = Math.max(1, slice.end - slice.start);
        const bodyImgData = await cropSliceToDataUrl(slice.start, slice.end);
        const bodyMm = bodySliceCssH / cssPxPerMm;

        // 1. Fixed Form Header at top of every page
        pdf.addImage(
          theadImgData,
          'PNG',
          marginX,
          marginTop,
          contentW,
          theadMm,
          undefined,
          'MEDIUM',
        );

        // 2. Page Body Slice immediately below Header
        const bodyTopMm = marginTop + theadMm + 0.5;
        pdf.addImage(
          bodyImgData,
          'PNG',
          marginX,
          bodyTopMm,
          contentW,
          bodyMm,
          undefined,
          'MEDIUM',
        );

        // 3. Signature Boxes attached directly to the bottom of the last table on the page (zero empty gap)
        const tfootTopMm = bodyTopMm + bodyMm + 0.6;
        pdf.addImage(
          tfootImgData,
          'PNG',
          marginX,
          tfootTopMm,
          contentW,
          tfootMm,
          undefined,
          'MEDIUM',
        );

        const pageCounterText = `صفحه ${(idx + 1).toLocaleString('fa-IR')} از ${totalPages.toLocaleString('fa-IR')}`;
        const footerUrl = createRtlFooterDataUrl(
          pageCounterText,
          footerBrand,
          isLandscape ? 1020 : 700,
        );
        if (footerUrl) {
          pdf.addImage(
            footerUrl,
            'PNG',
            marginX,
            pageH - 9.5,
            contentW,
            5.8,
            undefined,
            'MEDIUM',
          );
        }
      }
    } else {
      const cssSlices: { start: number; end: number }[] = [];
      if (fitsOnSinglePage) {
        cssSlices.push({ start: 0, end: cssHeightPx });
      } else {
        let cursor = 0;
        while (cursor < cssHeightPx - 2) {
          let targetEnd = Math.min(cssHeightPx, cursor + maxSliceHeightCssPx);

          if (targetEnd < cssHeightPx) {
            for (let pass = 0; pass < 5; pass++) {
              let adjusted = false;
              for (const zone of sortedZones) {
                if (zone.top < targetEnd && zone.bottom > targetEnd) {
                  const zoneH = zone.bottom - zone.top;
                  const zoneFits = zoneH <= maxSliceHeightCssPx * 0.92;
                  const leavesReasonableContent = zone.top - cursor >= maxSliceHeightCssPx * 0.2;
                  if (zoneFits && leavesReasonableContent) {
                    targetEnd = Math.max(cursor + 20, Math.floor(zone.top) - 2);
                    adjusted = true;
                    break;
                  }
                }
              }
              if (!adjusted) break;
            }
          }

          if (targetEnd <= cursor) {
            targetEnd = Math.min(cssHeightPx, cursor + maxSliceHeightCssPx);
          }

          cssSlices.push({ start: cursor, end: targetEnd });
          cursor = targetEnd;
        }
      }

      if (cssSlices.length === 0) {
        cssSlices.push({ start: 0, end: cssHeightPx });
      }

      totalPages = cssSlices.length;

      for (let idx = 0; idx < cssSlices.length; idx++) {
        const slice = cssSlices[idx];
        if (idx > 0) {
          pdf.addPage('a4', isLandscape ? 'landscape' : 'portrait');
        }

        const sliceCssH = Math.max(1, slice.end - slice.start);
        const imgData = await cropSliceToDataUrl(slice.start, slice.end);
        const renderedHeightMm = Math.min(contentH, sliceCssH / cssPxPerMm);

        pdf.addImage(
          imgData,
          'PNG',
          marginX,
          marginTop,
          contentW,
          renderedHeightMm,
          undefined,
          'MEDIUM',
        );

        const pageCounterText = `صفحه ${(idx + 1).toLocaleString('fa-IR')} از ${totalPages.toLocaleString('fa-IR')}`;
        const footerUrl = createRtlFooterDataUrl(
          pageCounterText,
          footerBrand,
          isLandscape ? 1020 : 700,
        );
        if (footerUrl) {
          pdf.addImage(
            footerUrl,
            'PNG',
            marginX,
            pageH - 9.5,
            contentW,
            5.8,
            undefined,
            'MEDIUM',
          );
        }
      }
    }

    pdf.save(sanitizePdfFilename(payload.title, payload.docCode));

    if (!options?.silentToast) {
      showFloatingPrintToast(
        `فایل PDF رسمی (${totalPages.toLocaleString('fa-IR')} صفحه A4 با کیفیت بالا) با موفقیت دانلود شد.`,
        'success',
        4200,
      );
    }
    return true;
  } catch (err) {
    console.error('[OfficialPdfExport] Failed to generate PDF:', err);
    if (!options?.silentToast) {
      showFloatingPrintToast(
        'خطا در تولید فایل PDF. لطفاً مجدداً تلاش کنید.',
        'error',
        4500,
      );
    }
    return false;
  } finally {
    if (hostFontMetricsFixStyle.parentNode) {
      hostFontMetricsFixStyle.parentNode.removeChild(hostFontMetricsFixStyle);
    }
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }
};

const extractBodyAndStylesFromStandaloneHtml = (
  standaloneHtml: string,
): { css: string; bodyHtml: string } => {
  const styleMatches = Array.from(standaloneHtml.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi));
  const rawCss = styleMatches.map((m) => m[1]).join('\n');
  const bodyMatch = standaloneHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const bodyHtml = bodyMatch ? bodyMatch[1] : standaloneHtml;

  const portalCss = `
    @media screen {
      #hamyar-official-print-root { display: none !important; }
    }
    @media print {
      html, html.dark, body, html.dark body, body.dark {
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        overflow: visible !important;
        background: #ffffff !important;
        color: #0f172a !important;
        margin: 0 !important;
        padding: 0 !important;
      }
      body > *:not(#hamyar-official-print-root) {
        display: none !important;
      }
      #hamyar-official-print-root {
        display: block !important;
        position: static !important;
        width: 100% !important;
        height: auto !important;
        max-height: none !important;
        overflow: visible !important;
        background: #ffffff !important;
        color: #0f172a !important;
      }
    }
    ${rawCss}
  `;

  return { css: portalCss, bodyHtml };
};

/**
 * Triggers the native browser/OS print dialog SYNCHRONOUSLY within the user gesture
 * using the isolated `#hamyar-official-print-root` portal in `document.body` and `<style>` in `document.head`.
 *
 * Unlike `downloadOfficialReportPdf`, this NEVER silently falls back to downloading a PDF —
 * keeping «چاپ رسمی» and «ذخیره مستقیم PDF» strictly distinct operations.
 * If the host preview sandbox blocks `window.print()`, it displays a clear guidance toast.
 */
export const triggerSynchronousNativePrint = (
  payload?: PrintableReportPayload,
): 'printed' | 'sandbox-blocked' => {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return 'printed';
  }

  const previousTitle = document.title;
  const existingPortal = document.getElementById('hamyar-official-print-root');
  const existingHeadStyle = document.getElementById('hamyar-official-print-head-style');

  let tempPortal: HTMLDivElement | null = null;
  let tempStyle: HTMLStyleElement | null = null;
  let prevExistingDisplay: string | null = null;

  // If no OfficialPrintPortal is mounted (e.g. direct print button outside a modal),
  // mount a synchronous temporary portal immediately so window.print() stays inside the user click gesture.
  const needsTempMount =
    !existingPortal &&
    Boolean(payload && (payload.bodyHtml || payload.standaloneHtml));

  const needsHeadStyle =
    !existingHeadStyle &&
    Boolean(payload && (payload.portalCss || payload.standaloneHtml));

  if (needsTempMount && payload) {
    let portalCss = payload.portalCss || '';
    let bodyHtml = payload.bodyHtml || '';

    if ((!portalCss || !bodyHtml) && payload.standaloneHtml) {
      const extracted = extractBodyAndStylesFromStandaloneHtml(payload.standaloneHtml);
      if (!portalCss) portalCss = extracted.css;
      if (!bodyHtml) bodyHtml = extracted.bodyHtml;
    }

    tempStyle = document.createElement('style');
    tempStyle.id = 'hamyar-temp-direct-print-style';
    tempStyle.textContent = portalCss;
    document.head.appendChild(tempStyle);

    tempPortal = document.createElement('div');
    tempPortal.id = 'hamyar-official-print-root';
    tempPortal.setAttribute('dir', 'rtl');
    tempPortal.setAttribute('data-temp-print', 'true');
    tempPortal.innerHTML = bodyHtml;
    document.body.appendChild(tempPortal);
  } else if (needsHeadStyle && payload) {
    const portalCss =
      payload.portalCss ||
      (payload.standaloneHtml
        ? extractBodyAndStylesFromStandaloneHtml(payload.standaloneHtml).css
        : '');
    if (portalCss) {
      tempStyle = document.createElement('style');
      tempStyle.id = 'hamyar-temp-direct-print-style';
      tempStyle.textContent = portalCss;
      document.head.appendChild(tempStyle);
    }
  } else if (existingPortal && payload && !existingHeadStyle) {
    prevExistingDisplay = existingPortal.style.display;
  }

  if (payload?.title) {
    document.title = payload.title;
  }

  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    document.title = previousTitle;
    if (tempPortal && tempPortal.parentNode) {
      tempPortal.parentNode.removeChild(tempPortal);
    }
    if (tempStyle && tempStyle.parentNode) {
      tempStyle.parentNode.removeChild(tempStyle);
    }
    if (existingPortal && prevExistingDisplay !== null) {
      existingPortal.style.display = prevExistingDisplay;
    }
  };

  let beforePrintFired = false;
  const onBeforePrint = () => {
    beforePrintFired = true;
  };
  const onAfterPrint = () => {
    cleanup();
  };

  window.addEventListener('beforeprint', onBeforePrint, { once: true });
  window.addEventListener('afterprint', onAfterPrint, { once: true });

  const startTs = performance.now();
  let printThrew = false;

  try {
    window.focus();
    window.print();
  } catch {
    printThrew = true;
  }

  const elapsedMs = performance.now() - startTs;

  // When running inside a sandboxed preview iframe without `allow-modals`, Chrome ignores `window.print()`
  // and returns immediately (<80ms) with `beforePrintFired === false`.
  // In that case, open the standalone print sheet via an `<a target="_blank">` blob link (which escapes
  // the iframe sandbox via `allow-popups-to-escape-sandbox`) and auto-triggers the native browser print dialog.
  if (printThrew || (!beforePrintFired && elapsedMs < 80)) {
    window.removeEventListener('beforeprint', onBeforePrint);
    window.removeEventListener('afterprint', onAfterPrint);
    cleanup();

    if (payload && (payload.standaloneHtml || payload.bodyHtml)) {
      const baseHtml = buildIsolatedStandaloneHtml(payload);
      const autoPrintScript = `
<script>
  (function () {
    var printed = false;
    function triggerBrowserPrint() {
      if (printed) return;
      printed = true;
      try {
        window.focus();
        window.print();
      } catch (e) {}
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        setTimeout(triggerBrowserPrint, 200);
      }).catch(function () {
        setTimeout(triggerBrowserPrint, 250);
      });
    } else {
      window.addEventListener('load', function () {
        setTimeout(triggerBrowserPrint, 250);
      });
    }
    setTimeout(triggerBrowserPrint, 900);
  })();
</script>`;
      const printReadyHtml = baseHtml.includes('triggerBrowserPrint') || baseHtml.includes('runPrint')
        ? baseHtml
        : baseHtml.includes('</body>')
          ? baseHtml.replace('</body>', `${autoPrintScript}\n</body>`)
          : `${baseHtml}\n${autoPrintScript}`;

      try {
        const blob = new Blob([printReadyHtml], { type: 'text/html;charset=utf-8' });
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
        return 'printed';
      } catch {
        // fall through to guidance toast if blob anchor fails
      }
    }

    showFloatingPrintToast(
      'پنجره چاپ مستقیم مرورگر در محیط پیش‌نمایش مسدود است. لطفاً سامانه را در تب مستقل مرورگر باز نمایید.',
      'info',
      5000,
    );
    return 'sandbox-blocked';
  }

  // Keep temporary portal/styles mounted until afterprint fires (or 15s fallback)
  window.setTimeout(cleanup, 15000);
  return 'printed';
};

/**
 * Backward-compatible alias used across reporting modules for the "چاپ رسمی" button.
 * Executes true synchronous native print — never silently duplicates PDF download.
 */
export const triggerIsolatedIframePrint = (
  payload: PrintableReportPayload,
): 'iframe-print' | 'pdf-fallback' => {
  triggerSynchronousNativePrint(payload);
  return 'iframe-print';
};
