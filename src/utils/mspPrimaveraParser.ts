import { toJalaali, toGregorian } from 'jalaali-js';
import { analyzeScheduleHierarchy, parsePredecessorString } from './cpmAndBoqWbsEngine';
import { parseShamsiDate, jalaliToDayNumber } from '../../utils/dateUtils';
import { CbsMappingItem } from '../../types';

export interface ImportedScheduleActivity {
  id: string;
  activityId: string;
  wbsCode: string;
  name: string;
  activityType: 'NORMAL' | 'MILESTONE';
  durationDays: number;
  startDate: string;
  endDate: string;
  predecessors: string;
  weightFactor: number;
  linkedContractCode: string;
  mappedBoqCodes?: string[];
  constraintType?: 'ASAP' | 'SNET' | 'FNLT' | 'MSO' | 'MFO';
  constraintDate?: string;
  manHours?: number;
  isSummary?: boolean;
  budgetAmount?: number;
}

export interface ImportedScheduleResult {
  source: 'MSP_XML' | 'PRIMAVERA_XER';
  projectTitle?: string;
  activities: ImportedScheduleActivity[];
  summaryCount: number;
  leafCount: number;
  milestoneCount: number;
  warnings: string[];
}

const pad2 = (n: number): string => String(Math.max(0, Math.trunc(n))).padStart(2, '0');

/**
 * Converts a Gregorian date string (ISO "2025-04-12T08:00:00" or XER "2025-04-12 08:00")
 * into a standard Shamsi string "YYYY/MM/DD".
 */
export function gregorianStringToShamsi(raw?: string | null, fallback: string = ''): string {
  if (!raw) return fallback;
  const trimmed = String(raw).trim();
  const m = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!m) return fallback;
  const gy = parseInt(m[1], 10);
  const gm = parseInt(m[2], 10);
  const gd = parseInt(m[3], 10);
  if (gy >= 1300 && gy <= 1500) {
    // Already Shamsi
    return `${gy}/${pad2(gm)}/${pad2(gd)}`;
  }
  if (gy < 1900 || gy > 2200 || gm < 1 || gm > 12 || gd < 1 || gd > 31) return fallback;
  try {
    const j = toJalaali(gy, gm, gd);
    return `${j.jy}/${pad2(j.jm)}/${pad2(j.jd)}`;
  } catch {
    return fallback;
  }
}

/**
 * Parses ISO-8601 duration used by MS Project XML (e.g. "PT80H0M0S", "P10DT0H0M0S")
 * into hours.
 */
function parseIsoDurationHours(raw?: string | null, hoursPerDay: number = 8): number {
  if (!raw) return 0;
  const s = String(raw).trim().toUpperCase();
  const m = s.match(/^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/);
  if (!m) return 0;
  const days = parseFloat(m[1] || '0');
  const hours = parseFloat(m[2] || '0');
  const mins = parseFloat(m[3] || '0');
  const secs = parseFloat(m[4] || '0');
  return days * hoursPerDay + hours + mins / 60 + secs / 3600;
}

/**
 * Normalizes leaf activity weights to sum to 100%, and rolls up summary node weights from their children.
 */
function normalizeImportedWeights(activities: ImportedScheduleActivity[]): ImportedScheduleActivity[] {
  if (activities.length === 0) return [];
  const hierarchy = analyzeScheduleHierarchy(
    activities.map(a => ({ cbsCode: a.wbsCode || a.activityId }))
  );

  // Mark summary rows using either parser flag or hierarchy children
  const isSummaryArr = activities.map(
    (a, idx) => Boolean(a.isSummary) || (!hierarchy[idx].isLeaf && hierarchy[idx].childIndices.length > 0)
  );

  const leafIndices = activities
    .map((_, idx) => idx)
    .filter(idx => !isSummaryArr[idx]);

  const totalCost = leafIndices.reduce((s, idx) => s + Math.max(0, Number(activities[idx].budgetAmount || 0)), 0);
  const totalManHours = leafIndices.reduce((s, idx) => s + Math.max(0, Number(activities[idx].manHours || 0)), 0);
  const totalDur = leafIndices.reduce((s, idx) => s + Math.max(0, Number(activities[idx].durationDays || 0)), 0);

  const weights = new Array<number>(activities.length).fill(0);
  if (leafIndices.length > 0) {
    let running = 0;
    leafIndices.forEach((idx, pos) => {
      let rawWeight = 0;
      if (totalCost > 0) {
        rawWeight = (Math.max(0, Number(activities[idx].budgetAmount || 0)) / totalCost) * 100;
      } else if (totalManHours > 0) {
        rawWeight = (Math.max(0, Number(activities[idx].manHours || 0)) / totalManHours) * 100;
      } else if (totalDur > 0) {
        rawWeight = (Math.max(0, Number(activities[idx].durationDays || 0)) / totalDur) * 100;
      } else {
        rawWeight = 100 / leafIndices.length;
      }

      if (pos === leafIndices.length - 1) {
        weights[idx] = Number(Math.max(0, 100 - running).toFixed(2));
      } else {
        const rounded = Number(rawWeight.toFixed(2));
        weights[idx] = rounded;
        running += rounded;
      }
    });
  }

  // Roll up parent weights bottom-up
  const maxLvl = Math.max(1, ...hierarchy.map(h => h.level));
  for (let lvl = maxLvl; lvl >= 1; lvl--) {
    hierarchy
      .filter(h => h.level === lvl && h.childIndices.length > 0)
      .forEach(h => {
        const sumChildren = h.childIndices.reduce((s, cIdx) => s + weights[cIdx], 0);
        weights[h.index] = Number(sumChildren.toFixed(2));
      });
  }

  return activities.map((a, idx) => ({
    ...a,
    isSummary: isSummaryArr[idx],
    weightFactor: weights[idx],
  }));
}

/**
 * Parses a Microsoft Project XML (.xml) export into standard baseline schedule activities.
 */
export function parseMspXmlSchedule(
  xmlText: string,
  defaultStartDate: string,
  dailyWorkHours: number = 8
): ImportedScheduleResult {
  const warnings: string[] = [];
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('ساختار فایل XML معتبر نیست. لطفاً خروجی استاندارد Microsoft Project XML انتخاب کنید.');
  }

  const getDirectText = (parent: Element, tagName: string): string => {
    for (let i = 0; i < parent.children.length; i++) {
      const child = parent.children[i];
      if (child.localName === tagName || child.tagName === tagName) {
        return (child.textContent || '').trim();
      }
    }
    return '';
  };

  const projectEl = doc.documentElement;
  const projectTitle = getDirectText(projectEl, 'Title') || getDirectText(projectEl, 'Name') || undefined;
  const minutesPerDay = Number(getDirectText(projectEl, 'MinutesPerDay') || 0);
  const hoursPerDay = minutesPerDay > 0 ? minutesPerDay / 60 : Math.max(1, dailyWorkHours || 8);

  const taskElements = Array.from(doc.getElementsByTagName('Task'));
  if (taskElements.length === 0) {
    throw new Error('هیچ فعالیتی (<Task>) در فایل XML یافت نشد.');
  }

  // Map UID -> Activity Code for resolving PredecessorLink
  const uidToCode = new Map<string, string>();
  const rawTasks: {
    el: Element;
    uid: string;
    idNum: string;
    wbs: string;
    name: string;
    isMilestone: boolean;
    isSummary: boolean;
    durationDays: number;
    startDate: string;
    endDate: string;
    cost: number;
    manHours: number;
    constraintType?: 'ASAP' | 'SNET' | 'FNLT' | 'MSO' | 'MFO';
    constraintDate?: string;
  }[] = [];

  taskElements.forEach((el, index) => {
    const uid = getDirectText(el, 'UID');
    const idNum = getDirectText(el, 'ID');
    const name = getDirectText(el, 'Name');
    const isNull = getDirectText(el, 'IsNull') === '1';

    // Skip MSP root project summary task (ID=0 or UID=0) and null placeholder tasks
    if (isNull || idNum === '0' || (!name && uid === '0')) return;
    if (!name) return;

    const wbs = getDirectText(el, 'OutlineNumber') || getDirectText(el, 'WBS') || String(rawTasks.length + 1);
    const isMilestone = getDirectText(el, 'Milestone') === '1';
    const isSummary = getDirectText(el, 'Summary') === '1';
    const durHours = parseIsoDurationHours(getDirectText(el, 'Duration'), hoursPerDay);
    const workHours = parseIsoDurationHours(getDirectText(el, 'Work'), hoursPerDay);
    const durationDays = isMilestone ? 0 : Math.max(1, Math.round(durHours / hoursPerDay));

    const startDate = gregorianStringToShamsi(getDirectText(el, 'Start'), defaultStartDate);
    const endDate = gregorianStringToShamsi(getDirectText(el, 'Finish'), startDate);
    const costRaw = Number(getDirectText(el, 'Cost') || 0);

    // MSP ConstraintType: 0=ASAP, 2=MSO, 3=MFO, 4=SNET, 7=FNLT
    const cTypeNum = getDirectText(el, 'ConstraintType');
    let constraintType: 'ASAP' | 'SNET' | 'FNLT' | 'MSO' | 'MFO' | undefined;
    if (cTypeNum === '2') constraintType = 'MSO';
    else if (cTypeNum === '3') constraintType = 'MFO';
    else if (cTypeNum === '4') constraintType = 'SNET';
    else if (cTypeNum === '7') constraintType = 'FNLT';
    const constraintDate = constraintType
      ? gregorianStringToShamsi(getDirectText(el, 'ConstraintDate'), '')
      : undefined;

    const actCode = `A${String((Number(idNum) || index + 1) * 10).padStart(4, '0')}`;
    if (uid) uidToCode.set(uid, wbs || actCode);

    rawTasks.push({
      el,
      uid,
      idNum,
      wbs,
      name,
      isMilestone,
      isSummary,
      durationDays,
      startDate,
      endDate,
      cost: Number.isFinite(costRaw) ? costRaw : 0,
      manHours: Math.round(workHours),
      constraintType,
      constraintDate: constraintDate || undefined,
    });
  });

  // MSP Link Type: 0=FF, 1=FS, 2=SF, 3=SS
  const MSP_LINK_TYPE_MAP: Record<string, 'FF' | 'FS' | 'SF' | 'SS'> = {
    '0': 'FF',
    '1': 'FS',
    '2': 'SF',
    '3': 'SS',
  };

  const baseTs = Date.now();
  const parsedActivities: ImportedScheduleActivity[] = rawTasks.map((t, idx) => {
    const predLinks = Array.from(t.el.children).filter(
      ch => ch.localName === 'PredecessorLink' || ch.tagName === 'PredecessorLink'
    );
    const predStrings: string[] = [];
    predLinks.forEach(linkEl => {
      const predUid = getDirectText(linkEl, 'PredecessorUID');
      const targetCode = uidToCode.get(predUid);
      if (!targetCode) return;
      const typeCode = getDirectText(linkEl, 'Type') || '1';
      const rel = MSP_LINK_TYPE_MAP[typeCode] || 'FS';
      // MSP LinkLag is in tenths of a minute (4800 = 8h = 1 day)
      const lagRaw = Number(getDirectText(linkEl, 'LinkLag') || 0);
      const lagDays = Math.round(lagRaw / (hoursPerDay * 600));
      const lagPart = lagDays > 0 ? `+${lagDays}d` : lagDays < 0 ? `${lagDays}d` : '';
      predStrings.push(`${targetCode}${rel}${lagPart}`);
    });

    return {
      id: `msp_${baseTs}_${idx + 1}`,
      activityId: t.idNum ? `A${String(Number(t.idNum) * 10).padStart(4, '0')}` : `A${String((idx + 1) * 10).padStart(4, '0')}`,
      wbsCode: t.wbs,
      name: t.name,
      activityType: t.isMilestone ? 'MILESTONE' : 'NORMAL',
      durationDays: t.durationDays,
      startDate: t.startDate || defaultStartDate,
      endDate: t.endDate || t.startDate || defaultStartDate,
      predecessors: predStrings.join(', '),
      weightFactor: 0,
      linkedContractCode: '',
      constraintType: t.constraintType,
      constraintDate: t.constraintDate,
      manHours: t.manHours > 0 ? t.manHours : undefined,
      isSummary: t.isSummary,
      budgetAmount: t.cost > 0 ? t.cost : undefined,
    };
  });

  const normalized = normalizeImportedWeights(parsedActivities);
  const summaryCount = normalized.filter(a => a.isSummary).length;
  const milestoneCount = normalized.filter(a => a.activityType === 'MILESTONE').length;
  const leafCount = normalized.length - summaryCount;

  if (normalized.length === 0) {
    warnings.push('هیچ فعالیت قابل ایمپورتی در فایل XML پیدا نشد.');
  }

  return {
    source: 'MSP_XML',
    projectTitle,
    activities: normalized,
    summaryCount,
    leafCount,
    milestoneCount,
    warnings,
  };
}

/**
 * Parses a Primavera P6 XER (.xer) file into standard baseline schedule activities.
 */
export function parsePrimaveraXerSchedule(
  xerText: string,
  defaultStartDate: string,
  dailyWorkHours: number = 8
): ImportedScheduleResult {
  const warnings: string[] = [];
  const lines = xerText.split(/\r?\n/);

  const tables: Record<string, { fields: string[]; rows: Record<string, string>[] }> = {};
  let currentTable = '';
  let currentFields: string[] = [];

  for (const rawLine of lines) {
    if (!rawLine) continue;
    const parts = rawLine.split('\t');
    const tag = parts[0];
    if (tag === '%T') {
      currentTable = (parts[1] || '').trim();
      currentFields = [];
      if (currentTable && !tables[currentTable]) {
        tables[currentTable] = { fields: [], rows: [] };
      }
    } else if (tag === '%F' && currentTable) {
      currentFields = parts.slice(1).map(f => f.trim());
      tables[currentTable].fields = currentFields;
    } else if (tag === '%R' && currentTable && currentFields.length > 0) {
      const row: Record<string, string> = {};
      currentFields.forEach((f, idx) => {
        row[f] = (parts[idx + 1] ?? '').trim();
      });
      tables[currentTable].rows.push(row);
    }
  }

  const projectRow = tables['PROJECT']?.rows?.[0];
  const projectTitle = projectRow?.['proj_short_name'] || projectRow?.['proj_name'] || undefined;

  const wbsRows = tables['PROJWBS']?.rows || [];
  const taskRows = tables['TASK']?.rows || [];
  const predRows = tables['TASKPRED']?.rows || [];
  const hoursPerDay = Math.max(1, dailyWorkHours || 8);

  if (taskRows.length === 0) {
    throw new Error('جدول فعالیت‌ها (%T TASK) در فایل Primavera XER یافت نشد یا خالی است.');
  }

  // Build hierarchical WBS numbering from PROJWBS
  const wbsById = new Map<string, Record<string, string>>();
  wbsRows.forEach(w => {
    if (w.wbs_id) wbsById.set(w.wbs_id, w);
  });

  const wbsPathCache = new Map<string, string>();
  const getWbsHierarchyCode = (wbsId: string): string => {
    if (!wbsId) return '01';
    if (wbsPathCache.has(wbsId)) return wbsPathCache.get(wbsId)!;
    const chain: string[] = [];
    let cur: string | undefined = wbsId;
    let guard = 0;
    while (cur && guard < 20) {
      const node = wbsById.get(cur);
      if (!node) break;
      const seg = node.wbs_short_name || node.seq_num || node.wbs_id;
      if (node.proj_node_flag !== 'Y') {
        chain.unshift(seg);
      }
      cur = node.parent_wbs_id;
      guard++;
    }
    const result = chain.length > 0 ? chain.join('.') : '01';
    wbsPathCache.set(wbsId, result);
    return result;
  };

  // Map task_id -> task_code for resolving TASKPRED
  const taskIdToCode = new Map<string, string>();
  taskRows.forEach((t, idx) => {
    const code = t.task_code || `A${String((idx + 1) * 10).padStart(4, '0')}`;
    if (t.task_id) taskIdToCode.set(t.task_id, code);
  });

  // Group predecessors by task_id
  const predsByTaskId = new Map<string, string[]>();
  const P6_PRED_MAP: Record<string, 'FS' | 'SS' | 'FF' | 'SF'> = {
    PR_FS: 'FS',
    PR_SS: 'SS',
    PR_FF: 'FF',
    PR_SF: 'SF',
  };
  predRows.forEach(pr => {
    const succId = pr.task_id;
    const predCode = taskIdToCode.get(pr.pred_task_id);
    if (!succId || !predCode) return;
    const rel = P6_PRED_MAP[pr.pred_type] || 'FS';
    const lagHr = parseFloat(pr.lag_hr_cnt || '0');
    const lagDays = Number.isFinite(lagHr) ? Math.round(lagHr / hoursPerDay) : 0;
    const lagPart = lagDays > 0 ? `+${lagDays}d` : lagDays < 0 ? `${lagDays}d` : '';
    const list = predsByTaskId.get(succId) || [];
    list.push(`${predCode}${rel}${lagPart}`);
    predsByTaskId.set(succId, list);
  });

  // Create WBS summary rows first (excluding root project node)
  const baseTs = Date.now();
  const usedWbsIds = new Set(taskRows.map(t => t.wbs_id).filter(Boolean));
  const summaryRows: ImportedScheduleActivity[] = [];
  const addedWbsCodes = new Set<string>();

  wbsRows.forEach((w, idx) => {
    if (w.proj_node_flag === 'Y') return;
    if (!w.wbs_id) return;
    // Include WBS if it has tasks directly or is an ancestor of a used WBS
    const code = getWbsHierarchyCode(w.wbs_id);
    if (!code || addedWbsCodes.has(code)) return;
    const hasRelevantDescendant =
      usedWbsIds.has(w.wbs_id) ||
      Array.from(usedWbsIds).some(uid => getWbsHierarchyCode(uid).startsWith(`${code}.`));
    if (!hasRelevantDescendant) return;
    addedWbsCodes.add(code);

    summaryRows.push({
      id: `p6_wbs_${baseTs}_${idx + 1}`,
      activityId: `WBS-${w.wbs_short_name || idx + 1}`,
      wbsCode: code,
      name: w.wbs_name || w.wbs_short_name || `بخش ${code}`,
      activityType: 'NORMAL',
      durationDays: 1,
      startDate: defaultStartDate,
      endDate: defaultStartDate,
      predecessors: '',
      weightFactor: 0,
      linkedContractCode: '',
      isSummary: true,
    });
  });

  // Create leaf task rows
  const leafRows: ImportedScheduleActivity[] = taskRows.map((t, idx) => {
    const taskCode = t.task_code || `A${String((idx + 1) * 10).padStart(4, '0')}`;
    const parentWbs = t.wbs_id ? getWbsHierarchyCode(t.wbs_id) : '';
    const fullWbs = parentWbs ? `${parentWbs}.${taskCode}` : taskCode;
    const isMilestone = t.task_type === 'TT_Mile' || t.task_type === 'TT_FinMile';
    const durHours = parseFloat(t.target_drtn_hr_cnt || t.remain_drtn_hr_cnt || '0');
    const durationDays = isMilestone
      ? 0
      : Math.max(1, Math.round((Number.isFinite(durHours) ? durHours : hoursPerDay) / hoursPerDay));

    const startDate = gregorianStringToShamsi(
      t.target_start_date || t.early_start_date || t.act_start_date,
      defaultStartDate
    );
    const endDate = gregorianStringToShamsi(
      t.target_end_date || t.early_end_date || t.act_end_date,
      startDate
    );

    const workHr = parseFloat(t.target_work_qty || '0');
    const cost = parseFloat(t.target_cost || '0');

    // P6 constraints
    let constraintType: 'ASAP' | 'SNET' | 'FNLT' | 'MSO' | 'MFO' | undefined;
    if (t.cstr_type === 'CS_MSOA') constraintType = 'SNET';
    else if (t.cstr_type === 'CS_MEOB') constraintType = 'FNLT';
    else if (t.cstr_type === 'CS_MSO' || t.cstr_type === 'CS_MANDSTART') constraintType = 'MSO';
    else if (t.cstr_type === 'CS_MEO' || t.cstr_type === 'CS_MANDFIN') constraintType = 'MFO';
    const constraintDate = constraintType ? gregorianStringToShamsi(t.cstr_date, '') : undefined;

    return {
      id: `p6_act_${baseTs}_${idx + 1}`,
      activityId: taskCode,
      wbsCode: fullWbs,
      name: t.task_name || taskCode,
      activityType: isMilestone ? 'MILESTONE' : 'NORMAL',
      durationDays,
      startDate: startDate || defaultStartDate,
      endDate: endDate || startDate || defaultStartDate,
      predecessors: (predsByTaskId.get(t.task_id) || []).join(', '),
      weightFactor: 0,
      linkedContractCode: '',
      constraintType,
      constraintDate: constraintDate || undefined,
      manHours: Number.isFinite(workHr) && workHr > 0 ? Math.round(workHr) : undefined,
      isSummary: false,
      budgetAmount: Number.isFinite(cost) && cost > 0 ? cost : undefined,
    };
  });

  // Sort combined list cleanly by WBS hierarchy order
  const combined = [...summaryRows, ...leafRows].sort((a, b) =>
    a.wbsCode.localeCompare(b.wbsCode, 'en', { numeric: true })
  );

  const normalized = normalizeImportedWeights(combined);
  const summaryCount = normalized.filter(a => a.isSummary).length;
  const milestoneCount = normalized.filter(a => a.activityType === 'MILESTONE').length;
  const leafCount = normalized.length - summaryCount;

  return {
    source: 'PRIMAVERA_XER',
    projectTitle,
    activities: normalized,
    summaryCount,
    leafCount,
    milestoneCount,
    warnings,
  };
}

/**
 * Converts a Shamsi date string ("1404/01/15") to Gregorian ISO-8601 ("2025-04-04T08:00:00").
 */
export function shamsiStringToGregorianIso(
  shamsi?: string,
  timeSuffix: string = '08:00:00',
  fallbackIso: string = '2025-03-21T08:00:00'
): string {
  if (!shamsi) return fallbackIso;
  const parsed = parseShamsiDate(shamsi);
  if (!parsed) return fallbackIso;
  try {
    const g = toGregorian(parsed.year, parsed.month, parsed.day);
    return `${g.gy}-${pad2(g.gm)}-${pad2(g.gd)}T${timeSuffix}`;
  } catch {
    return fallbackIso;
  }
}

const escapeXml = (s: string): string =>
  String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export interface MspExportActivityInput {
  activityId: string;
  wbsCode: string;
  name: string;
  activityType: 'NORMAL' | 'MILESTONE';
  durationDays: number;
  startDate: string;
  endDate: string;
  predecessors?: string;
  weightFactor?: number;
  linkedContractCode?: string;
  constraintType?: 'ASAP' | 'SNET' | 'FNLT' | 'MSO' | 'MFO';
  constraintDate?: string;
  manHours?: number;
  isSummary?: boolean;
}

/**
 * Exports baseline schedule activities to a standard Microsoft Project XML (.xml) file
 * compatible with MS Project 2007-2021 and Primavera P6 XML import.
 */
export function exportScheduleToMspXml(
  activities: MspExportActivityInput[],
  meta: {
    projectTitle?: string;
    contractNumber?: string;
    startDate?: string;
    endDate?: string;
    dailyWorkHours?: number;
  }
): void {
  const hoursPerDay = Math.max(1, Number(meta.dailyWorkHours) || 8);
  const minutesPerDay = hoursPerDay * 60;
  const projStartIso = shamsiStringToGregorianIso(
    meta.startDate || activities[0]?.startDate || '1404/01/01',
    '08:00:00'
  );
  const projEndIso = shamsiStringToGregorianIso(
    meta.endDate || activities[activities.length - 1]?.endDate || '1404/12/29',
    '17:00:00'
  );

  const hierarchy = analyzeScheduleHierarchy(
    activities.map(a => ({ cbsCode: a.wbsCode || a.activityId }))
  );

  // Map both activityId and wbsCode -> MSP Task UID (1-indexed; UID 0 is project summary)
  const codeToUid = new Map<string, number>();
  activities.forEach((a, idx) => {
    const uid = idx + 1;
    if (a.activityId) codeToUid.set(a.activityId.trim().toLowerCase(), uid);
    if (a.wbsCode) codeToUid.set(a.wbsCode.trim().toLowerCase(), uid);
  });

  const REL_TO_MSP_TYPE: Record<string, number> = {
    FF: 0,
    FS: 1,
    SF: 2,
    SS: 3,
  };

  const CONSTRAINT_TO_MSP: Record<string, number> = {
    ASAP: 0,
    MSO: 2,
    MFO: 3,
    SNET: 4,
    FNLT: 7,
  };

  const taskXmlBlocks: string[] = [];
  // UID 0: Root project summary task
  taskXmlBlocks.push(`    <Task>
      <UID>0</UID>
      <ID>0</ID>
      <Name>${escapeXml(meta.projectTitle || 'پروژه')}</Name>
      <Type>1</Type>
      <IsNull>0</IsNull>
      <OutlineNumber>0</OutlineNumber>
      <OutlineLevel>0</OutlineLevel>
      <Summary>1</Summary>
      <Start>${projStartIso}</Start>
      <Finish>${projEndIso}</Finish>
    </Task>`);

  activities.forEach((act, idx) => {
    const uid = idx + 1;
    const hInfo = hierarchy[idx];
    const isSummary =
      Boolean(act.isSummary) || Boolean(hInfo && !hInfo.isLeaf && hInfo.childIndices.length > 0);
    const isMilestone = !isSummary && act.activityType === 'MILESTONE';
    const durDays = isMilestone ? 0 : Math.max(1, Number(act.durationDays) || 1);
    const durHours = durDays * hoursPerDay;
    const workHours = Math.max(0, Number(act.manHours) || 0);
    const outlineLevel = Math.max(1, hInfo?.level || 1);
    const outlineNumber = act.wbsCode || String(uid);
    const startIso = shamsiStringToGregorianIso(act.startDate, '08:00:00', projStartIso);
    const endIso = isMilestone
      ? startIso
      : shamsiStringToGregorianIso(act.endDate || act.startDate, '17:00:00', projEndIso);

    const cTypeCode = CONSTRAINT_TO_MSP[act.constraintType || 'ASAP'] ?? 0;
    const cDateXml =
      cTypeCode !== 0 && act.constraintDate
        ? `\n      <ConstraintDate>${shamsiStringToGregorianIso(act.constraintDate, '08:00:00', startIso)}</ConstraintDate>`
        : '';

    const preds = parsePredecessorString(act.predecessors || '');
    const predLinksXml = preds
      .map(p => {
        const predUid = codeToUid.get(p.targetCode.trim().toLowerCase());
        if (!predUid || predUid === uid) return '';
        const linkType = REL_TO_MSP_TYPE[p.relType] ?? 1;
        const linkLagTenthsMin = Math.round((p.lagDays || 0) * hoursPerDay * 600);
        return `      <PredecessorLink>
        <PredecessorUID>${predUid}</PredecessorUID>
        <Type>${linkType}</Type>
        <CrossProject>0</CrossProject>
        <LinkLag>${linkLagTenthsMin}</LinkLag>
        <LagFormat>7</LagFormat>
      </PredecessorLink>`;
      })
      .filter(Boolean)
      .join('\n');

    const noteParts: string[] = [];
    if (act.activityId) noteParts.push(`ActivityID: ${act.activityId}`);
    if (act.weightFactor !== undefined) noteParts.push(`Weight: ${act.weightFactor}%`);
    if (act.linkedContractCode) noteParts.push(`ContractLink: ${act.linkedContractCode}`);

    taskXmlBlocks.push(`    <Task>
      <UID>${uid}</UID>
      <ID>${uid}</ID>
      <Name>${escapeXml(act.name || act.activityId || `Task ${uid}`)}</Name>
      <WBS>${escapeXml(outlineNumber)}</WBS>
      <OutlineNumber>${escapeXml(outlineNumber)}</OutlineNumber>
      <OutlineLevel>${outlineLevel}</OutlineLevel>
      <Type>1</Type>
      <IsNull>0</IsNull>
      <Summary>${isSummary ? 1 : 0}</Summary>
      <Milestone>${isMilestone ? 1 : 0}</Milestone>
      <Start>${startIso}</Start>
      <Finish>${endIso}</Finish>
      <Duration>PT${durHours}H0M0S</Duration>
      <DurationFormat>7</DurationFormat>${
        workHours > 0 ? `\n      <Work>PT${workHours}H0M0S</Work>` : ''
      }
      <ConstraintType>${cTypeCode}</ConstraintType>${cDateXml}${
        noteParts.length > 0 ? `\n      <Notes>${escapeXml(noteParts.join(' | '))}</Notes>` : ''
      }${predLinksXml ? `\n${predLinksXml}` : ''}
    </Task>`);
  });

  const xmlContent = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Project xmlns="http://schemas.microsoft.com/project">
  <SaveVersion>14</SaveVersion>
  <Name>${escapeXml(meta.contractNumber || meta.projectTitle || 'Baseline_Schedule')}.xml</Name>
  <Title>${escapeXml(meta.projectTitle || 'برنامه زمان‌بندی مبنا')}</Title>
  <StartDate>${projStartIso}</StartDate>
  <FinishDate>${projEndIso}</FinishDate>
  <ScheduleFromStart>1</ScheduleFromStart>
  <MinutesPerDay>${minutesPerDay}</MinutesPerDay>
  <MinutesPerWeek>${minutesPerDay * 6}</MinutesPerWeek>
  <DaysPerMonth>26</DaysPerMonth>
  <Tasks>
${taskXmlBlocks.join('\n')}
  </Tasks>
</Project>
`;

  const blob = new Blob([xmlContent], { type: 'application/xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = (meta.contractNumber || 'Baseline_Schedule').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  a.download = `${safeName}_MSP.xml`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface ScheduleHealthMetrics {
  leafCount: number;
  summaryCount: number;
  projectedEndDate: string;
  varianceDaysFromContract: number | null;
  openEndsCount: number;
  missingPredCount: number;
  missingSuccCount: number;
  hardConstraintsCount: number;
  softConstraintsCount: number;
  linkedLeafCount: number;
  linkedPercent: number;
  criticalLeafCount: number;
  criticalPercent: number;
  totalManHours: number;
}

/**
 * Computes DCMA-14-inspired Schedule Health KPIs for Step 3 live review.
 */
export function analyzeScheduleHealth(
  activities: MspExportActivityInput[],
  cpmRows: CbsMappingItem[],
  contractEndDate?: string
): ScheduleHealthMetrics {
  if (activities.length === 0) {
    return {
      leafCount: 0,
      summaryCount: 0,
      projectedEndDate: '',
      varianceDaysFromContract: null,
      openEndsCount: 0,
      missingPredCount: 0,
      missingSuccCount: 0,
      hardConstraintsCount: 0,
      softConstraintsCount: 0,
      linkedLeafCount: 0,
      linkedPercent: 0,
      criticalLeafCount: 0,
      criticalPercent: 0,
      totalManHours: 0,
    };
  }

  const hierarchy = analyzeScheduleHierarchy(
    activities.map(a => ({ cbsCode: a.wbsCode || a.activityId }))
  );
  const isSummaryArr = activities.map(
    (a, idx) => Boolean(a.isSummary) || (!hierarchy[idx].isLeaf && hierarchy[idx].childIndices.length > 0)
  );
  const leafIndices = activities.map((_, i) => i).filter(i => !isSummaryArr[i]);
  const summaryCount = activities.length - leafIndices.length;

  // Map code -> leaf index to detect successors
  const codeToLeafIdx = new Map<string, number>();
  leafIndices.forEach(idx => {
    const a = activities[idx];
    if (a.activityId) codeToLeafIdx.set(a.activityId.trim().toLowerCase(), idx);
    if (a.wbsCode) codeToLeafIdx.set(a.wbsCode.trim().toLowerCase(), idx);
  });

  const hasValidPred = new Set<number>();
  const hasValidSucc = new Set<number>();
  leafIndices.forEach(idx => {
    const preds = parsePredecessorString(activities[idx].predecessors || '');
    preds.forEach(p => {
      const target = codeToLeafIdx.get(p.targetCode.trim().toLowerCase());
      if (target !== undefined && target !== idx) {
        hasValidPred.add(idx);
        hasValidSucc.add(target);
      }
    });
  });

  let missingPredCount = 0;
  let missingSuccCount = 0;
  let openEndsCount = 0;
  let hardConstraintsCount = 0;
  let softConstraintsCount = 0;
  let linkedLeafCount = 0;
  let criticalLeafCount = 0;
  let totalManHours = 0;
  let maxEndDay = -Infinity;
  let projectedEndDate = '';

  const firstLeafIdx = leafIndices[0];
  const lastLeafIdx = leafIndices[leafIndices.length - 1];

  leafIndices.forEach(idx => {
    const a = activities[idx];
    const c = cpmRows[idx];

    const noPred = leafIndices.length > 1 && idx !== firstLeafIdx && !hasValidPred.has(idx);
    const noSucc = leafIndices.length > 1 && idx !== lastLeafIdx && !hasValidSucc.has(idx);
    if (noPred) missingPredCount++;
    if (noSucc) missingSuccCount++;
    if (noPred || noSucc) openEndsCount++;

    if (a.constraintType === 'MSO' || a.constraintType === 'MFO') hardConstraintsCount++;
    else if (a.constraintType === 'SNET' || a.constraintType === 'FNLT') softConstraintsCount++;

    if (String(a.linkedContractCode || '').trim()) linkedLeafCount++;
    if (c?.isCriticalPath) criticalLeafCount++;
    totalManHours += Math.max(0, Number(a.manHours) || 0);

    const endStr = c?.earlyFinishDate || a.endDate || a.startDate;
    const parsedEnd = endStr ? parseShamsiDate(endStr) : null;
    if (parsedEnd) {
      const dn = jalaliToDayNumber(parsedEnd.year, parsedEnd.month, parsedEnd.day);
      if (dn > maxEndDay) {
        maxEndDay = dn;
        projectedEndDate = endStr;
      }
    }
  });

  let varianceDaysFromContract: number | null = null;
  if (contractEndDate && maxEndDay > -Infinity) {
    const parsedContractEnd = parseShamsiDate(contractEndDate);
    if (parsedContractEnd) {
      const contractEndDay = jalaliToDayNumber(
        parsedContractEnd.year,
        parsedContractEnd.month,
        parsedContractEnd.day
      );
      varianceDaysFromContract = maxEndDay - contractEndDay;
    }
  }

  const leafCount = leafIndices.length;
  return {
    leafCount,
    summaryCount,
    projectedEndDate,
    varianceDaysFromContract,
    openEndsCount,
    missingPredCount,
    missingSuccCount,
    hardConstraintsCount,
    softConstraintsCount,
    linkedLeafCount,
    linkedPercent: leafCount > 0 ? Math.round((linkedLeafCount / leafCount) * 100) : 0,
    criticalLeafCount,
    criticalPercent: leafCount > 0 ? Math.round((criticalLeafCount / leafCount) * 100) : 0,
    totalManHours: Math.round(totalManHours),
  };
}

