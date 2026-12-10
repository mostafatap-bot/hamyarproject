import { DccAttachment, DccDocument } from '../types/dcc';

/**
 * Utility to download document attachments in browser environment.
 * Supports:
 * 1. Base64 dataUrl / blob URLs
 * 2. Generated mock files (PDF, DWG, DOCX, XLSX) if real data is not embedded
 * 3. Text content / structured reports
 */
export const downloadDccAttachment = (
  attachment: DccAttachment,
  doc?: DccDocument
) => {
  try {
    const fileName = attachment.name || `attachment_${attachment.id || Date.now()}.pdf`;

    // 1. If dataUrl exists (base64 or blob URL)
    if (attachment.dataUrl) {
      const link = document.createElement('a');
      link.href = attachment.dataUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }

    // 2. If explicit file content string exists
    if (attachment.fileContent) {
      const blob = new Blob([attachment.fileContent], { type: attachment.fileType || 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      return;
    }

    // 3. Fallback: generate an honest UTF-8 engineering manifest (.txt) instead of corrupt binary PDF/XLSX
    const fileHeader = `================================================================================
سامانه مدیریت و بایگانی اسناد و مدارک مهندسی پروژه (DCC Archive)
================================================================================
گواهی و شناسنامه پیوست ثبت‌شده
پروژه: ${doc?.projectName || 'پروژه جاری'}
کد مدرک مادر: ${doc?.documentNumber || 'DCC-DOC'}
عنوان مدرک: ${doc?.title || 'سند فنی'}
نام فایل ثبت‌شده: ${fileName}
حجم ثبت‌شده: ${attachment.size || 'نامشخص'}
تاریخ ثبت: ${attachment.uploadDate || doc?.documentDate || '---'}
کارشناس ثبت‌کننده: ${attachment.uploadedBy || doc?.authorName || 'کارشناس ثبت'}
وضعیت مدرک: ${doc?.statusLabel || 'ثبت شده'}
--------------------------------------------------------------------------------
توضیحات سند:
${doc?.description || 'فایل باینری اصلی این پیوست در این نسخه مرورگر ذخیره نشده و اطلاعات شناسنامه مدرک ارائه شده است.'}
================================================================================
`;

    const cleanBase = fileName.replace(/\.[a-z0-9]+$/i, '') || 'attachment';
    const blob = new Blob(['\uFEFF' + fileHeader], {
      type: 'text/plain;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${cleanBase}_certificate.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  } catch (error) {
    console.error('Error downloading attachment:', error);
  }
};
