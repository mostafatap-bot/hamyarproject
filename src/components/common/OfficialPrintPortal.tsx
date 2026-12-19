import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileDown } from 'lucide-react';
import {
  PrintableReportPayload,
  downloadOfficialReportPdf,
  triggerSynchronousNativePrint,
} from '../../../services/officialPdfExportService';
import { Button, appToast } from '../../../components/ui';

interface OfficialPrintPortalProps {
  portalCss: string;
  bodyHtml: string;
  title?: string;
  enabled?: boolean;
}

const HEAD_STYLE_ID = 'hamyar-official-print-head-style';

/**
 * Mounts the official print root into `document.body` via React Portal,
 * injects its `@page` & `@media print` stylesheet directly into `document.head`
 * (so Chromium/Safari always honor page size, margins, and isolation),
 * and intercepts `Ctrl+P` / `Cmd+P` on both the main window and any same-origin
 * preview `<iframe srcDoc>` so keyboard printing always outputs the complete multi-page document.
 */
export const OfficialPrintPortal: React.FC<OfficialPrintPortalProps> = ({
  portalCss,
  bodyHtml,
  title,
  enabled = true,
}) => {
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;

    let styleEl = document.getElementById(HEAD_STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = HEAD_STYLE_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = portalCss;

    return () => {
      const current = document.getElementById(HEAD_STYLE_ID);
      if (current && current.parentNode) {
        current.parentNode.removeChild(current);
      }
    };
  }, [portalCss, enabled]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      const isPrintShortcut =
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        (e.key === 'p' || e.key === 'P' || e.code === 'KeyP');

      if (!isPrintShortcut) return;

      e.preventDefault();
      e.stopPropagation();
      triggerSynchronousNativePrint({
        title,
        portalCss,
        bodyHtml,
      });
    };

    window.addEventListener('keydown', handleKeyDown, true);

    // Also bind Ctrl+P inside any same-origin preview `<iframe srcDoc>` so clicking/scrolling
    // inside the paper preview never traps Ctrl+P into printing only the clipped iframe box.
    const boundWindows = new Set<Window>();
    const boundFrames = new Set<HTMLIFrameElement>();

    const bindFrameWindow = (frame: HTMLIFrameElement) => {
      try {
        const cw = frame.contentWindow;
        if (cw && !boundWindows.has(cw)) {
          cw.addEventListener('keydown', handleKeyDown, true);
          boundWindows.add(cw);
        }
      } catch {
        // Cross-origin iframe — ignore safely
      }
    };

    const onFrameLoad = (ev: Event) => {
      const target = ev.currentTarget as HTMLIFrameElement | null;
      if (target) bindFrameWindow(target);
    };

    const bindIframes = () => {
      const iframes = document.querySelectorAll('iframe');
      iframes.forEach((frame) => {
        bindFrameWindow(frame);
        if (!boundFrames.has(frame)) {
          frame.addEventListener('load', onFrameLoad);
          boundFrames.add(frame);
        }
      });
    };

    bindIframes();
    const observer = new MutationObserver(() => bindIframes());
    observer.observe(document.body, { childList: true, subtree: true });
    const rebindTimer = window.setInterval(bindIframes, 700);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      observer.disconnect();
      window.clearInterval(rebindTimer);
      boundFrames.forEach((frame) => {
        try {
          frame.removeEventListener('load', onFrameLoad);
        } catch {
          // ignore
        }
      });
      boundFrames.clear();
      boundWindows.forEach((cw) => {
        try {
          cw.removeEventListener('keydown', handleKeyDown, true);
        } catch {
          // ignore detached iframe windows
        }
      });
      boundWindows.clear();
    };
  }, [enabled, title, portalCss, bodyHtml]);

  if (!enabled || typeof document === 'undefined') return null;

  return createPortal(
    <div id="hamyar-official-print-root" dir="rtl">
      <div dangerouslySetInnerHTML={{ __html: bodyHtml }} />
    </div>,
    document.body,
  );
};

interface OfficialPdfDownloadButtonProps {
  payload: PrintableReportPayload | null | undefined;
  disabled?: boolean;
  className?: string;
  label?: string;
}

export const OfficialPdfDownloadButton: React.FC<OfficialPdfDownloadButtonProps> = ({
  payload,
  disabled = false,
  className,
  label = 'ذخیره مستقیم PDF',
}) => {
  const [generating, setGenerating] = useState(false);

  const handleClick = async () => {
    if (!payload || disabled || generating) return;
    setGenerating(true);
    try {
      await downloadOfficialReportPdf(payload);
      appToast.success('فایل PDF رسمی با موفقیت تولید و آماده دانلود شد.');
    } catch (err: any) {
      appToast.error(err?.message || 'خطا در تولید فایل PDF رسمی.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <Button
      type="button"
      variant="primary"
      size="sm"
      isLoading={generating}
      loadingText="در حال تولید PDF..."
      leftIcon={<FileDown size={15} />}
      onClick={handleClick}
      disabled={disabled || !payload}
      className={
        className ||
        'bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap shrink-0'
      }
      title="تولید و دانلود مستقیم فایل PDF استاندارد A4 با کیفیت بالا"
    >
      {label}
    </Button>
  );
};
