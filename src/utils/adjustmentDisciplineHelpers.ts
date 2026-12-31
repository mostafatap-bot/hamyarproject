// Utility for identifying discipline (رشته / دفترچه فهرست بها) and importing/exporting indices from Excel
import * as XLSX from 'xlsx';

export interface DisciplineInfo {
  key: string; // e.g. 'CIVIL', 'MECHANICAL', 'ELECTRICAL', 'ROAD', 'GENERAL'
  title: string; // e.g. 'رشته ابنیه', 'تاسیسات مکانیکی', 'تاسیسات برقی', 'راه و ترابری'
  badgeColor: string;
}

export const KNOWN_DISCIPLINES: DisciplineInfo[] = [
  { key: 'CIVIL', title: 'رشته ابنیه', badgeColor: 'bg-amber-100 text-amber-800 border-amber-200' },
  { key: 'MECHANICAL', title: 'تاسیسات مکانیکی', badgeColor: 'bg-blue-100 text-blue-800 border-blue-200' },
  { key: 'ELECTRICAL', title: 'تاسیسات برقی', badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  { key: 'ROAD', title: 'راه و ترابری / باند', badgeColor: 'bg-orange-100 text-orange-800 border-orange-200' },
  { key: 'GENERAL', title: 'سایر / عمومی', badgeColor: 'bg-stone-100 text-stone-800 border-stone-200' },
];

/**
 * Detect discipline from priceListId, item code, or item description
 */
export const detectDiscipline = (priceListId?: string, itemCode?: string, desc?: string): DisciplineInfo => {
  const pId = String(priceListId || '').toLowerCase();
  const d = String(desc || '').toLowerCase();
  const code = String(itemCode || '').trim();

  // Check priceListId or title keywords
  if (pId.includes('mech') || pId.includes('مکانیک') || d.includes('تاسیسات مکانیک') || d.includes('موتورخانه') || d.includes('پمپ و الکتروپمپ')) {
    return KNOWN_DISCIPLINES[1]; // MECHANICAL
  }
  if (pId.includes('elec') || pId.includes('برق') || d.includes('تاسیسات برق') || d.includes('تابلو برق') || d.includes('سیم و کابل')) {
    return KNOWN_DISCIPLINES[2]; // ELECTRICAL
  }
  if (pId.includes('road') || pId.includes('راه') || d.includes('راه‌سازی') || d.includes('آسفالت راه') || d.includes('روسازی راه')) {
    return KNOWN_DISCIPLINES[3]; // ROAD
  }
  if (pId.includes('civil') || pId.includes('ابنیه') || pId.includes('ساختمان') || d.includes('بتن') || d.includes('تخریب') || d.includes('قالب‌بندی') || d.includes('آرماتور')) {
    return KNOWN_DISCIPLINES[0]; // CIVIL
  }

  // Fallback to CIVIL for standard Iranian projects
  return KNOWN_DISCIPLINES[0];
};

/**
 * Standard chapter title lookup with multi-discipline awareness
 */
export const getMultiDisciplineChapterTitle = (disciplineKey: string, chapterCode: string): string => {
  const ch = chapterCode.length === 1 && !isNaN(Number(chapterCode)) ? '0' + chapterCode : chapterCode;

  if (disciplineKey === 'MECHANICAL') {
    const mechChapters: Record<string, string> = {
      '01': 'لوله‌های فولادی',
      '02': 'لوله‌های مسی',
      '03': 'لوله‌های پلی‌اتیلن و پلیمری',
      '04': 'عایق‌کاری تاسیسات مکانیکی',
      '05': 'شیرآلات فولادی، چدنی و برنجی',
      '06': 'دستگاه‌های گرم‌کننده و حرارت مرکزی',
      '07': 'دستگاه‌های سردکننده و تهویه مطبوع',
      '08': 'کانال‌کشی و دریچه‌های هوا',
      '09': 'پمپ‌ها و تقویت فشار',
      '10': 'مخازن سوخت و آب',
      '11': 'تجهیزات اطفای حریق',
      '12': 'لوازم بهداشتی و متعلقات',
      '13': 'دودکش و متعلقات',
      '14': 'سیستم‌های کنترل و ابزار دقیق مکانیکی',
    };
    if (mechChapters[ch]) return mechChapters[ch];
  }

  if (disciplineKey === 'ELECTRICAL') {
    const elecChapters: Record<string, string> = {
      '01': 'لوله و مجراهای فولادی و پی‌وی‌سی',
      '02': 'سیم‌ها و هادی‌های مسی و آلومینیومی',
      '03': 'کابل‌های فشار ضعیف و کنترل',
      '04': 'کابل‌های فشار متوسط',
      '05': 'کلیدها، پریزها و متعلقات',
      '06': 'چراغ‌ها و تجهیزات روشنایی',
      '07': 'تابلوهای برق فشار ضعیف',
      '08': 'تابلوهای برق فشار متوسط',
      '09': 'ترانسفورماتورها و ژنراتورها',
      '10': 'سیستم اتصال زمین و صاعقه‌گیر',
      '11': 'سیستم‌های اعلام حریق و صوتی',
      '12': 'سیستم‌های شبکه، تلفن و دوربین',
      '13': 'سیستم برق اضطراری و UPS',
    };
    if (elecChapters[ch]) return elecChapters[ch];
  }

  // Civil (ابنیه) Standard Chapters
  const civilChapters: Record<string, string> = {
    '01': 'عملیات تخریب',
    '02': 'عملیات خاکی با دست',
    '03': 'عملیات خاکی با ماشین',
    '04': 'عملیات بنایی با سنگ',
    '05': 'قالب‌بندی و چوب‌بست',
    '06': 'کارهای فولادی با میلگرد',
    '07': 'کارهای بتنی درجا',
    '08': 'بتن پیش‌ساخته و بلوک‌چینی',
    '09': 'کارهای فولادی سنگین',
    '10': 'سقف سبک بتنی',
    '11': 'آجرکاری و شفته‌ریزی',
    '12': 'بتن سبک و بتن مگر',
    '13': 'عایق‌کاری رطوبتی',
    '14': 'عایق‌کاری حرارتی و صوتی',
    '15': 'کارهای دست، ابزار و یراق',
    '16': 'کارهای فلزی سبک',
    '17': 'کارهای آلومینیومی',
    '18': 'کارهای چوبی',
    '19': 'کارهای پلاستیکی و پلیمری',
    '20': 'شیشه‌بری و نصب شیشه',
    '21': 'رنگ‌آمیزی',
    '22': 'کارهای آسفالتی',
    '23': 'درزگیری و بندکشی',
    '24': 'کاشی و سرامیک‌کاری',
    '25': 'موزاییک‌کاری',
    '26': 'سنگ‌کاری با سنگ پلاک',
    '27': 'کارهای سنگی با سنگ لاشه',
    '28': 'برچسب و پوشش‌های دیواری',
    '29': 'کارهای راه‌سازی',
    '30': 'کارهای متفرقه'
  };

  return civilChapters[ch] || `فصل ${ch}`;
};

export type DisciplineKey = 'CIVIL' | 'MECHANICAL' | 'ELECTRICAL' | 'ROAD';

export const DISCIPLINE_META: Record<
  DisciplineKey,
  { key: DisciplineKey; title: string; shortTitle: string; fullTitle: string; sheetName: string; badgeColor: string }
> = {
  CIVIL: {
    key: 'CIVIL',
    title: 'ابنیه و ساختمان',
    shortTitle: 'ابنیه',
    fullTitle: 'فهرست بهای رشته ابنیه',
    sheetName: 'برآورد_ابنیه',
    badgeColor: 'bg-amber-100 text-amber-800 border-amber-200'
  },
  MECHANICAL: {
    key: 'MECHANICAL',
    title: 'تاسیسات مکانیکی',
    shortTitle: 'تاسیسات مکانیکی',
    fullTitle: 'فهرست بهای رشته تاسیسات مکانیکی',
    sheetName: 'برآورد_تاسیسات_مکانیکی',
    badgeColor: 'bg-blue-100 text-blue-800 border-blue-200'
  },
  ELECTRICAL: {
    key: 'ELECTRICAL',
    title: 'تاسیسات برقی',
    shortTitle: 'تاسیسات برقی',
    fullTitle: 'فهرست بهای رشته تاسیسات برقی',
    sheetName: 'برآورد_تاسیسات_برقی',
    badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-200'
  },
  ROAD: {
    key: 'ROAD',
    title: 'راه، باند و محوطه',
    shortTitle: 'راه و باند',
    fullTitle: 'فهرست بهای رشته راه، راه‌آهن و باند فرودگاه',
    sheetName: 'برآورد_راه_و_باند',
    badgeColor: 'bg-orange-100 text-orange-800 border-orange-200'
  }
};

export const detectDisciplineFromText = (text?: string): DisciplineKey => {
  const info = detectDiscipline(text, '', text);
  if (info.key === 'MECHANICAL' || info.key === 'ELECTRICAL' || info.key === 'ROAD' || info.key === 'CIVIL') {
    return info.key;
  }
  return 'CIVIL';
};

export const getDisciplineChapterTitle = (disciplineKey: DisciplineKey, chapterCode: string): string => {
  return getMultiDisciplineChapterTitle(disciplineKey, chapterCode);
};

/**
 * Generate Excel Template with tailored sheets/columns for the active project
 * Supports multi-period quarters, I_cap (Unauthorized Delay), and per-chapter I0* (Starred Base Index).
 */
export const exportAdjustmentTemplateToExcel = (
  projectTitle: string,
  statementNumber: string,
  chaptersByDiscipline: {
    disciplineKey: string;
    disciplineTitle: string;
    items: {
      chapterCode: string;
      chapterTitle: string;
      currentWorkAmount: number;
      baseIndex?: number;
      perfIndex?: number;
      capIndex?: number;
      starredBaseIndex?: number;
      periodTitle?: string;
    }[];
  }[],
  options?: { isCbsMode?: boolean; isLumpSum?: boolean }
) => {
  const wb = XLSX.utils.book_new();
  const isCbsMode = Boolean(options?.isCbsMode);
  const isLumpSum = Boolean(options?.isLumpSum);

  const templateTitle = isLumpSum
    ? `قالب شاخص‌های تعدیل قرارداد سرجمع (بخشنامه ۶۴۰۵) - پروژه: ${projectTitle}`
    : isCbsMode
      ? `قالب شاخص‌های تعدیل قرارداد EPC/CBS (نشریه ۵۴۹۰) - پروژه: ${projectTitle}`
      : `قالب شاخص‌های تعدیل بخشنامه ۱۷۳۰۷۳/۱۰۱ - پروژه: ${projectTitle}`;

  const codeColLabel = isCbsMode ? 'کد سرفصل / مرحله' : 'کد فصل';
  const titleColLabel = isCbsMode ? 'عنوان سرفصل / مرحله' : 'عنوان فصل';
  const workColLabel = isCbsMode ? 'کارکرد مشمول دوره (ریال)' : 'کارکرد خالص دوره (ریال)';
  const starredColLabel = isCbsMode ? 'شاخص مبنای بسته جدید VO (I0*)' : 'شاخص مبنای ستاره‌دار (I0*)';
  const discPrefixLabel = isCbsMode ? 'بخش / رشته' : 'رشته / دفترچه';

  chaptersByDiscipline.forEach((disc) => {
    const hasMultiplePeriods = new Set(disc.items.map((i) => i.periodTitle || '').filter(Boolean)).size > 1;
    const headerRow = hasMultiplePeriods
      ? [
          'عنوان دوره / سه‌ماهه',
          codeColLabel,
          titleColLabel,
          workColLabel,
          'شاخص مبنای پیمان (I0)',
          'شاخص دوره کارکرد (I)',
          'شاخص سقف مجاز (I_cap)',
          starredColLabel,
        ]
      : [
          codeColLabel,
          titleColLabel,
          workColLabel,
          'شاخص مبنای پیمان (I0)',
          'شاخص دوره کارکرد (I)',
          'شاخص سقف مجاز (I_cap)',
          starredColLabel,
        ];

    const wsData: string[][] = [
      [templateTitle],
      [`صورت‌وضعیت شماره: ${statementNumber}`, `${discPrefixLabel}: ${disc.disciplineTitle}`],
      [], // Empty row
      headerRow,
    ];

    disc.items.forEach((item) => {
      const baseCells = [
        item.chapterCode,
        item.chapterTitle,
        String(Math.round(item.currentWorkAmount || 0)),
        String(item.baseIndex ?? 100),
        String(item.perfIndex ?? 100),
        item.capIndex !== undefined && item.capIndex > 0 ? String(item.capIndex) : '',
        item.starredBaseIndex !== undefined && item.starredBaseIndex > 0 ? String(item.starredBaseIndex) : '',
      ];
      wsData.push(hasMultiplePeriods ? [item.periodTitle || 'دوره اول', ...baseCells] : baseCells);
    });

    const ws = XLSX.utils.aoa_to_sheet(wsData);
    // Safe sheet title max 31 chars
    const sheetTitle = disc.disciplineTitle.substring(0, 28);
    XLSX.utils.book_append_sheet(wb, ws, sheetTitle);
  });

  const fileName = `Adjustment_Indices_Template_Stmt_${statementNumber}.xlsx`;
  XLSX.writeFile(wb, fileName);
};

export interface ParsedIndexRow {
  disciplineKey?: string;
  disciplineTitle?: string;
  periodTitle?: string;
  chapterCode: string;
  rawChapterCode?: string;
  baseIndex?: number;
  performanceIndex?: number;
  capIndex?: number;
  starredBaseIndex?: number;
}

const toEnglishNumStr = (val: any): string =>
  String(val ?? '')
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d).toString())
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d).toString())
    .replace(/,/g, '')
    .trim();

/**
 * Pure workbook parser supporting single/multi-sheet, multi-period, I_cap, per-chapter/VO I0*,
 * and hierarchical CBS/Lump-Sum codes (e.g., 01.02, 02.01.03, E-01).
 */
export const parseAdjustmentIndicesFromWorkbook = (wb: XLSX.WorkBook): {
  rows: ParsedIndexRow[];
  detectedSheets: string[];
  errors: string[];
} => {
  const detectedSheets = wb.SheetNames || [];
  const rows: ParsedIndexRow[] = [];
  const errors: string[] = [];

  detectedSheets.forEach((sheetName) => {
    const ws = wb.Sheets[sheetName];
    if (!ws) return;

    // Determine discipline from sheet name
    let sheetDiscipline = 'CIVIL';
    const sNameLower = sheetName.toLowerCase();
    if (sNameLower.includes('مکانیک') || sNameLower.includes('mech')) sheetDiscipline = 'MECHANICAL';
    else if (sNameLower.includes('برق') || sNameLower.includes('elec')) sheetDiscipline = 'ELECTRICAL';
    else if (sNameLower.includes('راه') || sNameLower.includes('road')) sheetDiscipline = 'ROAD';

    const jsonData = XLSX.utils.sheet_to_json(ws, { header: 1 }) as any[][];
    if (!jsonData || jsonData.length === 0) return;

    // Look for header row containing "فصل"/"سرفصل"/"مرحله"/"کد" AND "شاخص"
    let headerIdx = -1;
    for (let r = 0; r < Math.min(10, jsonData.length); r++) {
      const rowStr = (jsonData[r] || []).join(' ');
      if (
        (rowStr.includes('فصل') || rowStr.includes('سرفصل') || rowStr.includes('مرحله') || rowStr.includes('کد')) &&
        rowStr.includes('شاخص')
      ) {
        headerIdx = r;
        break;
      }
    }
    if (headerIdx === -1) {
      for (let r = 0; r < Math.min(10, jsonData.length); r++) {
        const rowStr = (jsonData[r] || []).join(' ');
        if (
          rowStr.includes('فصل') ||
          rowStr.includes('سرفصل') ||
          rowStr.includes('مرحله') ||
          rowStr.includes('شاخص') ||
          rowStr.includes('کد')
        ) {
          headerIdx = r;
          break;
        }
      }
    }
    if (headerIdx === -1) {
      headerIdx = 0;
    }

    const headerRow = jsonData[headerIdx] || [];
    let codeCol = -1;
    let discCol = -1;
    let periodTitleCol = -1;
    let baseIdxCol = -1;
    let perfIdxCol = -1;
    let capIdxCol = -1;
    let starredBaseCol = -1;

    headerRow.forEach((colVal: any, colIdx: number) => {
      const str = String(colVal || '').trim();
      const lower = str.toLowerCase();
      if (
        str.includes('عنوان دوره') ||
        str.includes('نام دوره') ||
        str.includes('سه‌ماهه') ||
        str.includes('سه ماهه') ||
        lower.includes('period')
      ) {
        if (periodTitleCol === -1) periodTitleCol = colIdx;
        return;
      }
      if (
        str.includes('ستاره') ||
        str.includes('بسته جدید') ||
        lower.includes('vo') ||
        lower.includes('i0*') ||
        str.includes('I۰*') ||
        str.includes('I₀*')
      ) {
        if (starredBaseCol === -1) starredBaseCol = colIdx;
        return;
      }
      if (str.includes('سقف') || lower.includes('cap')) {
        if (capIdxCol === -1) capIdxCol = colIdx;
        return;
      }
      if (str.includes('رشته') || str.includes('دفترچه') || (str.includes('بخش') && !str.includes('بخشنامه'))) {
        if (discCol === -1) discCol = colIdx;
        return;
      }
      if (
        str.includes('کد فصل') ||
        str.includes('شماره فصل') ||
        str.includes('کد سرفصل') ||
        str.includes('کد مرحله') ||
        (str.includes('کد') && !str.includes('عنوان')) ||
        str === 'فصل' ||
        str === 'سرفصل' ||
        str === 'مرحله'
      ) {
        if (codeCol === -1) codeCol = colIdx;
        return;
      }
      if (
        str.includes('مبنا') ||
        lower.includes('i0') ||
        str.includes('I۰') ||
        str.includes('I₀')
      ) {
        if (baseIdxCol === -1) baseIdxCol = colIdx;
        return;
      }
      if (
        str.includes('دوره کارکرد') ||
        str.includes('شاخص کارکرد') ||
        str.includes('شاخص دوره') ||
        str.includes('(I)') ||
        str === 'I' ||
        str === 'i'
      ) {
        if (perfIdxCol === -1) perfIdxCol = colIdx;
      }
    });

    // Secondary fuzzy fallback for older templates
    if (perfIdxCol === -1) {
      headerRow.forEach((colVal: any, colIdx: number) => {
        if (
          colIdx === codeCol ||
          colIdx === discCol ||
          colIdx === periodTitleCol ||
          colIdx === baseIdxCol ||
          colIdx === capIdxCol ||
          colIdx === starredBaseCol
        ) {
          return;
        }
        const str = String(colVal || '').trim();
        if (str.includes('دوره') || str.includes('I') || str.includes('i')) {
          if (perfIdxCol === -1) perfIdxCol = colIdx;
        }
      });
    }

    if (codeCol === -1) codeCol = periodTitleCol === 0 ? 1 : 0;
    if (baseIdxCol === -1) baseIdxCol = Math.min(3, Math.max(1, headerRow.length - 2));
    if (perfIdxCol === -1) perfIdxCol = Math.min(4, Math.max(2, headerRow.length - 1));

    for (let r = headerIdx + 1; r < jsonData.length; r++) {
      const row = jsonData[r];
      if (!row || row.length === 0) continue;

      const rawCode = String(row[codeCol] || '').trim();
      if (!rawCode || rawCode.toLowerCase().includes('جمع') || rawCode.toLowerCase().includes('کل')) continue;

      const rawNormalized = toEnglishNumStr(rawCode).replace(/\s+/g, '');
      const cleanCh = rawNormalized.replace(/[^0-9]/g, '');
      const hasAlnum = /[A-Za-z0-9]/.test(rawNormalized);
      if (!cleanCh && !hasAlnum) continue;
      const isHierarchicalOrAlpha = /[.\-_A-Za-z]/.test(rawNormalized);
      const padCh = cleanCh
        ? (cleanCh.length === 1 ? '0' + cleanCh : cleanCh.substring(0, 2))
        : rawNormalized;

      let rowDiscipline = sheetDiscipline;
      if (discCol !== -1 && row[discCol]) {
        const dStr = String(row[discCol]).toLowerCase();
        if (dStr.includes('مکانیک') || dStr.includes('mech')) rowDiscipline = 'MECHANICAL';
        else if (dStr.includes('برق') || dStr.includes('elec')) rowDiscipline = 'ELECTRICAL';
        else if (dStr.includes('راه') || dStr.includes('road')) rowDiscipline = 'ROAD';
        else if (dStr.includes('ابنیه') || dStr.includes('civil')) rowDiscipline = 'CIVIL';
      }

      const periodTitle =
        periodTitleCol !== -1 && row[periodTitleCol] !== undefined
          ? String(row[periodTitleCol]).trim() || undefined
          : undefined;

      const baseVal = parseFloat(toEnglishNumStr(row[baseIdxCol]));
      const perfVal = parseFloat(toEnglishNumStr(row[perfIdxCol]));
      const capVal = capIdxCol !== -1 ? parseFloat(toEnglishNumStr(row[capIdxCol])) : NaN;
      const starredVal = starredBaseCol !== -1 ? parseFloat(toEnglishNumStr(row[starredBaseCol])) : NaN;

      rows.push({
        disciplineKey: rowDiscipline,
        periodTitle,
        chapterCode: isHierarchicalOrAlpha ? rawNormalized : padCh,
        rawChapterCode: rawNormalized,
        baseIndex: !isNaN(baseVal) && baseVal > 0 ? baseVal : undefined,
        performanceIndex: !isNaN(perfVal) && perfVal > 0 ? perfVal : undefined,
        capIndex: !isNaN(capVal) && capVal > 0 ? capVal : undefined,
        starredBaseIndex: !isNaN(starredVal) && starredVal > 0 ? starredVal : undefined,
      });
    }
  });

  return { rows, detectedSheets, errors };
};

/**
 * Parse uploaded Excel file supporting single or multi-sheet format
 */
export const parseAdjustmentIndicesFromExcel = async (file: File): Promise<{
  rows: ParsedIndexRow[];
  detectedSheets: string[];
  errors: string[];
}> => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        resolve(parseAdjustmentIndicesFromWorkbook(wb));
      } catch (err: any) {
        resolve({ rows: [], detectedSheets: [], errors: [err?.message || 'خطا در خواندن فایل اکسل'] });
      }
    };
    reader.readAsArrayBuffer(file);
  });
};
