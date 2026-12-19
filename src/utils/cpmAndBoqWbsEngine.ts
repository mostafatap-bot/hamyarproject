import * as XLSX from 'xlsx';
import { CbsMappingItem, EstimateItem, MetreRow, PlanningActivity, PriceList, Project, WorkflowStatus } from '../../types';
import {
  DISCIPLINE_META,
  DisciplineKey,
  detectDisciplineFromText,
  getDisciplineChapterTitle
} from './adjustmentDisciplineHelpers';
import {
  parseShamsiDate,
  jalaliToDayNumber,
  dayNumberToJalali,
  calculateShamsiDayDiff,
  formatShamsiDate
} from '../../utils/dateUtils';

export type PredecessorRelType = 'FS' | 'SS' | 'FF' | 'SF';

export interface ParsedPredecessorLink {
  targetCode: string;
  relType: PredecessorRelType;
  lagDays: number;
  rawToken: string;
}

const toEnglishDigits = (str: string): string =>
  String(str || '')
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632));

/**
 * Parses standard MSP / Primavera predecessor string such as:
 * "01", "01FS+5d, 02SS-3", "1.1FF+10", "01.01; 01.02SS+4d"
 */
export function parsePredecessorString(predStr?: string): ParsedPredecessorLink[] {
  if (!predStr) return [];
  const clean = toEnglishDigits(predStr).trim();
  if (!clean || clean === '-' || clean === '—') return [];

  const tokens = clean
    .split(/[,،;؛|]+/)
    .map(t => t.trim())
    .filter(Boolean);

  const results: ParsedPredecessorLink[] = [];
  // Match pattern: <code_part><optional FS|SS|FF|SF><optional +|-lag><optional d|روز>
  const regex = /^([a-zA-Z0-9._\-*]+?)\s*(FS|SS|FF|SF|fs|ss|ff|sf)?\s*([+-]\s*\d+)?\s*(?:d|day|days|روز)?$/;

  for (const token of tokens) {
    const m = token.match(regex);
    if (m) {
      const targetCode = m[1].trim();
      const relRaw = (m[2] || 'FS').toUpperCase() as PredecessorRelType;
      const lagRaw = m[3] ? parseInt(m[3].replace(/\s+/g, ''), 10) : 0;
      if (targetCode) {
        results.push({
          targetCode,
          relType: ['FS', 'SS', 'FF', 'SF'].includes(relRaw) ? relRaw : 'FS',
          lagDays: isNaN(lagRaw) ? 0 : lagRaw,
          rawToken: token
        });
      }
    } else {
      results.push({
        targetCode: token,
        relType: 'FS',
        lagDays: 0,
        rawToken: token
      });
    }
  }

  return results;
}

/**
 * Formats parsed predecessor links into a clean standard string (e.g. "01FS+5d, 02SS")
 */
export function formatPredecessorLinks(links: ParsedPredecessorLink[]): string {
  return links
    .map(l => {
      const lagStr = l.lagDays > 0 ? `+${l.lagDays}d` : l.lagDays < 0 ? `${l.lagDays}d` : '';
      return `${l.targetCode}${l.relType}${lagStr}`;
    })
    .join(', ');
}

export interface HierarchyNodeMeta {
  index: number;
  code: string;
  level: number;
  parentIndex: number;
  isMainLevel: boolean;
  isLeaf: boolean;
  childIndices: number[];
}

const normalizeCodeSeg = (s: string): string => {
  const c = toEnglishDigits(s).trim().toLowerCase();
  return c.replace(/^0+(?=\d)/, '');
};

export function analyzeScheduleHierarchy<T extends { wbsCode?: string; cbsCode?: string; code?: string }>(
  items: T[]
): HierarchyNodeMeta[] {
  if (!items || items.length === 0) return [];
  const rawCodes = items.map((it, i) => toEnglishDigits(String(it.wbsCode || it.cbsCode || it.code || `0${i + 1}`)).trim());

  const shortSet = new Set<string>();
  rawCodes.forEach(c => {
    if (/^\d{1,2}$/.test(c)) shortSet.add(normalizeCodeSeg(c));
  });

  const segsList: string[][] = rawCodes.map((c, i) => {
    if (!c) return [`r_${i + 1}`];
    if (/[.\-/_]/.test(c)) {
      const parts = c.split(/[.\-/_]+/).map(p => p.trim()).filter(Boolean);
      return parts.length > 0 ? parts.map(normalizeCodeSeg) : [normalizeCodeSeg(c)];
    }
    if (/^\d{4,8}\*?$/.test(c) && shortSet.size > 0) {
      const ch = normalizeCodeSeg(c.slice(0, 2));
      if (shortSet.has(ch)) {
        return [ch, normalizeCodeSeg(c.slice(2))];
      }
    }
    return [normalizeCodeSeg(c)];
  });

  const pathMap = new Map<string, number>();
  segsList.forEach((segs, idx) => {
    const key = segs.join('.');
    if (key && !pathMap.has(key)) pathMap.set(key, idx);
  });

  const minLen = Math.min(...segsList.map(s => Math.max(1, s.length)));

  const nodes: HierarchyNodeMeta[] = segsList.map((segs, idx) => {
    let parentIndex = -1;
    if (segs.length > 1) {
      for (let k = segs.length - 1; k >= 1; k--) {
        const prefix = segs.slice(0, k).join('.');
        const pIdx = pathMap.get(prefix);
        if (pIdx !== undefined && pIdx !== idx) {
          parentIndex = pIdx;
          break;
        }
      }
    }
    const level = Math.max(1, segs.length - minLen + 1);
    return {
      index: idx,
      code: rawCodes[idx],
      level,
      parentIndex,
      isMainLevel: level === 1 && parentIndex === -1,
      isLeaf: true,
      childIndices: []
    };
  });

  nodes.forEach(n => {
    if (n.parentIndex !== -1 && nodes[n.parentIndex]) {
      n.level = Math.max(n.level, nodes[n.parentIndex].level + 1);
      n.isMainLevel = false;
      nodes[n.parentIndex].childIndices.push(n.index);
      nodes[n.parentIndex].isLeaf = false;
    }
  });

  if (!nodes.some(n => n.isMainLevel)) {
    nodes.forEach(n => {
      if (n.parentIndex === -1) n.isMainLevel = true;
    });
  }

  return nodes;
}

const dateToDayNum = (dateStr: string | undefined, fallbackDayNum: number): number => {
  if (!dateStr) return fallbackDayNum;
  const p = parseShamsiDate(dateStr);
  if (!p) return fallbackDayNum;
  return jalaliToDayNumber(p.year, p.month, p.day);
};

export interface CalendarScheduleOptions {
  workingDays?: string[]; // e.g. ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu']
  dailyWorkHours?: number;
  holidays?: string[]; // YYYY/MM/DD or MM/DD
  useIranianHolidays?: boolean;
}

/**
 * Fixed Iranian national Shamsi holidays (MM/DD) commonly blocked on project calendars.
 */
export const DEFAULT_IRAN_FIXED_HOLIDAYS_MMDD: string[] = [
  '01/01',
  '01/02',
  '01/03',
  '01/04',
  '01/12',
  '01/13',
  '03/14',
  '03/15',
  '11/22',
  '12/29',
];

const WEEKDAY_KEY_ORDER = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;

// Reference anchor: 1403/01/01 was Wednesday (index 4 in Sat=0..Fri=6).
const ANCHOR_1403_01_01_DAYNUM = jalaliToDayNumber(1403, 1, 1);
const ANCHOR_1403_01_01_DOW = 4; // 0=Sat, 1=Sun, 2=Mon, 3=Tue, 4=Wed, 5=Thu, 6=Fri

export function getShamsiDayOfWeekFromDayNum(dayNum: number): number {
  const diff = Math.trunc(dayNum) - ANCHOR_1403_01_01_DAYNUM;
  return (((ANCHOR_1403_01_01_DOW + diff) % 7) + 7) % 7;
}

function buildWorkingCalendarContext(options?: CalendarScheduleOptions): {
  active: boolean;
  allowedDow: Set<number>;
  exactHolidays: Set<string>;
  recurringHolidays: Set<string>;
} {
  const workingDays = options?.workingDays;
  const useIranian = Boolean(options?.useIranianHolidays);
  const customHolidays = options?.holidays || [];

  const allowedDow = new Set<number>();
  if (workingDays && workingDays.length > 0 && workingDays.length < 7) {
    workingDays.forEach(d => {
      const idx = WEEKDAY_KEY_ORDER.findIndex(k => k.toLowerCase() === String(d).trim().toLowerCase());
      if (idx >= 0) allowedDow.add(idx);
    });
  }
  // If empty or all 7 selected, treat every day of week as working unless holidays apply
  if (allowedDow.size === 0) {
    for (let i = 0; i < 7; i++) allowedDow.add(i);
  }

  const exactHolidays = new Set<string>();
  const recurringHolidays = new Set<string>();
  if (useIranian) {
    DEFAULT_IRAN_FIXED_HOLIDAYS_MMDD.forEach(mmdd => recurringHolidays.add(mmdd));
  }
  customHolidays.forEach(raw => {
    const clean = toEnglishDigits(String(raw || '')).trim().replace(/-/g, '/');
    if (/^\d{4}\/\d{2}\/\d{2}$/.test(clean)) {
      exactHolidays.add(clean);
    } else if (/^\d{2}\/\d{2}$/.test(clean)) {
      recurringHolidays.add(clean);
    }
  });

  const active = allowedDow.size < 7 || exactHolidays.size > 0 || recurringHolidays.size > 0;
  return { active, allowedDow, exactHolidays, recurringHolidays };
}

export function isWorkingDayNum(dayNum: number, options?: CalendarScheduleOptions): boolean {
  const ctx = buildWorkingCalendarContext(options);
  if (!ctx.active) return true;
  const dow = getShamsiDayOfWeekFromDayNum(dayNum);
  if (!ctx.allowedDow.has(dow)) return false;
  if (ctx.exactHolidays.size > 0 || ctx.recurringHolidays.size > 0) {
    const str = dayNumberToJalali(dayNum);
    if (ctx.exactHolidays.has(str)) return false;
    if (ctx.recurringHolidays.has(str.slice(5))) return false;
  }
  return true;
}

export function snapToWorkingDayNum(
  dayNum: number,
  direction: 1 | -1 = 1,
  options?: CalendarScheduleOptions
): number {
  const ctx = buildWorkingCalendarContext(options);
  if (!ctx.active) return dayNum;
  let cur = Math.trunc(dayNum);
  for (let guard = 0; guard < 45; guard++) {
    if (isWorkingDayNum(cur, options)) return cur;
    cur += direction;
  }
  return dayNum;
}

/**
 * Adds (or subtracts) working days to a day number.
 * For durationDays=1, start=cur and finish=cur (inclusive single-day work) or +workingDays offset for CPM intervals.
 */
export function addWorkingDaysToDayNum(
  dayNum: number,
  workingDelta: number,
  options?: CalendarScheduleOptions
): number {
  const ctx = buildWorkingCalendarContext(options);
  const delta = Math.round(workingDelta || 0);
  if (!ctx.active || delta === 0) return Math.trunc(dayNum) + delta;

  const step = delta > 0 ? 1 : -1;
  let remaining = Math.abs(delta);
  let cur = Math.trunc(dayNum);
  let guard = 0;
  while (remaining > 0 && guard < 20000) {
    cur += step;
    if (isWorkingDayNum(cur, options)) {
      remaining--;
    }
    guard++;
  }
  return cur;
}

export function diffWorkingDaysBetweenDayNums(
  startDay: number,
  endDay: number,
  options?: CalendarScheduleOptions
): number {
  const ctx = buildWorkingCalendarContext(options);
  const s = Math.trunc(startDay);
  const e = Math.trunc(endDay);
  if (e === s) return 0;
  if (!ctx.active) return e - s;
  const sign = e >= s ? 1 : -1;
  const lo = Math.min(s, e);
  const hi = Math.max(s, e);
  let count = 0;
  for (let d = lo; d < hi; d++) {
    if (isWorkingDayNum(d, options)) count++;
  }
  return sign * count;
}

export function addWorkingDaysShamsi(
  startDateStr: string,
  workingDays: number,
  options?: CalendarScheduleOptions
): string {
  const parsed = parseShamsiDate(startDateStr);
  if (!parsed) return startDateStr;
  const startDay = jalaliToDayNumber(parsed.year, parsed.month, parsed.day);
  const target = addWorkingDaysToDayNum(startDay, workingDays, options);
  return dayNumberToJalali(target);
}

export function diffWorkingDaysShamsi(
  startDateStr: string,
  endDateStr: string,
  options?: CalendarScheduleOptions
): number {
  const ps = parseShamsiDate(startDateStr);
  const pe = parseShamsiDate(endDateStr);
  if (!ps || !pe) return 0;
  const s = jalaliToDayNumber(ps.year, ps.month, ps.day);
  const e = jalaliToDayNumber(pe.year, pe.month, pe.day);
  return Math.max(0, diffWorkingDaysBetweenDayNums(s, e, options));
}

export interface ScheduleCycleResult {
  hasCycle: boolean;
  cyclePaths: string[];
  involvedIndices: number[];
}

/**
 * Detects circular dependencies (logic loops) in predecessor links using 3-color DFS.
 */
export function detectScheduleCycles<
  T extends { cbsCode?: string; code?: string; activityId?: string; predecessorCodes?: string; predecessors?: string }
>(items: T[]): ScheduleCycleResult {
  const n = items.length;
  if (n === 0) return { hasCycle: false, cyclePaths: [], involvedIndices: [] };

  const codeToIndex = new Map<string, number>();
  const displayCodes = items.map((it, idx) =>
    String(it.activityId || it.cbsCode || it.code || `R${idx + 1}`).trim()
  );

  items.forEach((it, idx) => {
    const candidates = [it.cbsCode, it.code, it.activityId];
    candidates.forEach(raw => {
      const clean = toEnglishDigits(String(raw || '')).trim().toLowerCase();
      if (clean) {
        codeToIndex.set(clean, idx);
        const noZero = clean.replace(/^0+(?=\d)/, '');
        if (noZero && !codeToIndex.has(noZero)) codeToIndex.set(noZero, idx);
      }
    });
    if (!codeToIndex.has(String(idx + 1))) codeToIndex.set(String(idx + 1), idx);
  });

  // Graph edge: predecessor -> successor
  const adj: number[][] = Array.from({ length: n }, () => []);
  const selfLoops: number[] = [];

  items.forEach((it, succIdx) => {
    const predStr = it.predecessorCodes ?? it.predecessors ?? '';
    const links = parsePredecessorString(predStr);
    links.forEach(l => {
      const key = toEnglishDigits(l.targetCode).trim().toLowerCase();
      const keyNoZero = key.replace(/^0+(?=\d)/, '');
      const predIdx = codeToIndex.get(key) ?? codeToIndex.get(keyNoZero);
      if (predIdx === undefined) return;
      if (predIdx === succIdx) {
        selfLoops.push(succIdx);
      } else {
        adj[predIdx].push(succIdx);
      }
    });
  });

  const color = new Array<number>(n).fill(0); // 0=unvisited, 1=visiting, 2=visited
  const stack: number[] = [];
  const cycleSet = new Set<string>();
  const involved = new Set<number>();

  selfLoops.forEach(idx => {
    involved.add(idx);
    cycleSet.add(`${displayCodes[idx]} ← ${displayCodes[idx]} (خودارجاعی)`);
  });

  const dfs = (u: number) => {
    color[u] = 1;
    stack.push(u);
    for (const v of adj[u]) {
      if (color[v] === 1) {
        const startPos = stack.indexOf(v);
        if (startPos !== -1) {
          const cycleNodes = [...stack.slice(startPos), v];
          cycleNodes.forEach(ci => involved.add(ci));
          const label = cycleNodes.map(ci => displayCodes[ci]).join(' ← ');
          cycleSet.add(label);
        }
      } else if (color[v] === 0) {
        dfs(v);
      }
    }
    stack.pop();
    color[u] = 2;
  };

  for (let i = 0; i < n; i++) {
    if (color[i] === 0) dfs(i);
  }

  return {
    hasCycle: cycleSet.size > 0,
    cyclePaths: Array.from(cycleSet),
    involvedIndices: Array.from(involved),
  };
}

/**
 * Computes leaf-only totals and rolled-up summary totals for hierarchical CBS/WBS rows
 * to prevent double-counting parent rows alongside their children.
 */
export function rollupHierarchyAmounts<T extends { cbsCode?: string; code?: string }>(
  items: T[],
  getRawAmount: (item: T) => number
): {
  hierarchy: HierarchyNodeMeta[];
  effectiveAmounts: number[];
  leafTotal: number;
  leafCount: number;
  summaryCount: number;
} {
  const hierarchy = analyzeScheduleHierarchy(items);
  const effectiveAmounts = items.map(it => Number(getRawAmount(it) || 0));
  if (items.length === 0) {
    return { hierarchy, effectiveAmounts, leafTotal: 0, leafCount: 0, summaryCount: 0 };
  }

  const maxLvl = Math.max(1, ...hierarchy.map(h => h.level));
  for (let lvl = maxLvl; lvl >= 1; lvl--) {
    hierarchy
      .filter(h => h.level === lvl && !h.isLeaf && h.childIndices.length > 0)
      .forEach(h => {
        effectiveAmounts[h.index] = h.childIndices.reduce((sum, cIdx) => sum + effectiveAmounts[cIdx], 0);
      });
  }

  let leafTotal = 0;
  let leafCount = 0;
  let summaryCount = 0;
  hierarchy.forEach(h => {
    if (h.isLeaf) {
      leafTotal += effectiveAmounts[h.index];
      leafCount++;
    } else {
      summaryCount++;
    }
  });

  return { hierarchy, effectiveAmounts, leafTotal, leafCount, summaryCount };
}

/**
 * Full PMBOK / MSP / Primavera CPM Network Engine
 * Supports:
 * - Forward & Backward Pass with FS/SS/FF/SF + Lag/Lead
 * - Real Working-Day Calendar + Iranian National Holidays
 * - True 0-day Milestones (`activityType === 'MILESTONE'` or explicit `durationDays === 0`)
 * - Activity Constraints (`SNET`, `FNLT`, `MSO`, `MFO`)
 * - Total Float, Free Float, Critical Path, Summary Rollup, and Circular Dependency safety
 */
export function calculateCpmNetwork(
  items: CbsMappingItem[],
  projectStartDate: string = '1403/01/15',
  projectEndDate: string = '1403/12/29',
  applyDatesToBaseline: boolean = false,
  calendarOptions?: CalendarScheduleOptions
): CbsMappingItem[] {
  if (!items || items.length === 0) return [];
  const cloned = items.map(it => ({ ...it }));
  const hierarchy = analyzeScheduleHierarchy(cloned);
  const calCtx = buildWorkingCalendarContext(calendarOptions);

  const rawProjStartDay = dateToDayNum(projectStartDate, jalaliToDayNumber(1403, 1, 15));
  const projStartDay = calCtx.active ? snapToWorkingDayNum(rawProjStartDay, 1, calendarOptions) : rawProjStartDay;
  const projEndDay = Math.max(projStartDay + 30, dateToDayNum(projectEndDate, projStartDay + 365));

  const n = cloned.length;
  const isMilestoneArr: boolean[] = cloned.map((it, idx) => {
    if (!hierarchy[idx].isLeaf && hierarchy[idx].childIndices.length > 0) return false;
    if (it.activityType === 'MILESTONE') return true;
    return typeof it.durationDays === 'number' && it.durationDays === 0;
  });

  const durArr: number[] = cloned.map((it, idx) => {
    if (isMilestoneArr[idx]) return 0;
    const d = Number(it.durationDays);
    if (Number.isFinite(d) && d > 0) return Math.round(d);
    const diff = calCtx.active
      ? diffWorkingDaysShamsi(it.baselineStartDate || projectStartDate, it.baselineEndDate || projectEndDate, calendarOptions)
      : calculateShamsiDayDiff(it.baselineStartDate || projectStartDate, it.baselineEndDate || projectEndDate);
    return Math.max(1, diff || 30);
  });

  const esArr: number[] = new Array(n).fill(projStartDay);
  const efArr: number[] = new Array(n).fill(projStartDay);
  const lsArr: number[] = new Array(n).fill(projStartDay);
  const lfArr: number[] = new Array(n).fill(projEndDay);

  // Code lookup map (supports cbsCode, wbsCode, activityId, and 1-based row number)
  const codeToIndex = new Map<string, number>();
  cloned.forEach((it, idx) => {
    [it.cbsCode, it.wbsCode, it.activityId].forEach(raw => {
      const cleanCode = toEnglishDigits(String(raw || '')).trim().toLowerCase();
      if (cleanCode) {
        if (!codeToIndex.has(cleanCode)) codeToIndex.set(cleanCode, idx);
        const noLeadingZero = cleanCode.replace(/^0+(?=\d)/, '');
        if (noLeadingZero && !codeToIndex.has(noLeadingZero)) codeToIndex.set(noLeadingZero, idx);
      }
    });
    if (!codeToIndex.has(String(idx + 1))) codeToIndex.set(String(idx + 1), idx);
  });

  const cycleInfo = detectScheduleCycles(cloned);
  const cycleSet = new Set<number>(cycleInfo.involvedIndices);

  const parsedPredsPerNode: { predIdx: number; relType: PredecessorRelType; lagDays: number }[][] = cloned.map((it, idx) => {
    const links = parsePredecessorString(it.predecessorCodes);
    const valid: { predIdx: number; relType: PredecessorRelType; lagDays: number }[] = [];
    for (const l of links) {
      const key = toEnglishDigits(l.targetCode).trim().toLowerCase();
      const keyNoZero = key.replace(/^0+(?=\d)/, '');
      const targetIdx = codeToIndex.get(key) ?? codeToIndex.get(keyNoZero);
      if (targetIdx !== undefined && targetIdx !== idx) {
        // Skip back-edges inside detected cycles so CPM relaxation converges deterministically
        if (cycleSet.has(idx) && cycleSet.has(targetIdx) && targetIdx > idx) continue;
        valid.push({ predIdx: targetIdx, relType: l.relType, lagDays: l.lagDays });
      }
    }
    return valid;
  });

  const addDur = (dayNum: number, delta: number): number =>
    calCtx.active ? addWorkingDaysToDayNum(dayNum, delta, calendarOptions) : dayNum + delta;

  const snapFwd = (dayNum: number): number =>
    calCtx.active ? snapToWorkingDayNum(dayNum, 1, calendarOptions) : dayNum;

  const snapBack = (dayNum: number): number =>
    calCtx.active ? snapToWorkingDayNum(dayNum, -1, calendarOptions) : dayNum;

  // Initialize ES/EF for leaf nodes from baselineStartDate (if no predecessors) or projectStartDate
  for (let i = 0; i < n; i++) {
    const hasPreds = parsedPredsPerNode[i].length > 0;
    const manualStart = dateToDayNum(cloned[i].baselineStartDate, projStartDay);
    let initEs = hasPreds ? projStartDay : Math.max(projStartDay, manualStart);

    // Apply forward constraints (SNET / MSO)
    const cType = cloned[i].constraintType;
    const cDateNum = cloned[i].constraintDate ? dateToDayNum(cloned[i].constraintDate, -1) : -1;
    if (cDateNum > 0 && (cType === 'SNET' || cType === 'MSO')) {
      initEs = Math.max(initEs, cDateNum);
    }

    initEs = snapFwd(initEs);
    esArr[i] = initEs;
    efArr[i] = durArr[i] === 0 ? initEs : addDur(initEs, durArr[i]);
  }

  // Forward Pass
  for (let pass = 0; pass < Math.min(n + 2, 50); pass++) {
    let changed = false;
    for (let i = 0; i < n; i++) {
      if (!hierarchy[i].isLeaf && hierarchy[i].childIndices.length > 0) continue;
      const preds = parsedPredsPerNode[i];
      if (preds.length === 0) continue;

      let maxEs = projStartDay;
      const d = durArr[i];
      for (const p of preds) {
        const pEs = esArr[p.predIdx];
        const pEf = efArr[p.predIdx];
        let candidateEs = projStartDay;
        if (p.relType === 'FS') {
          candidateEs = addDur(pEf, p.lagDays);
        } else if (p.relType === 'SS') {
          candidateEs = addDur(pEs, p.lagDays);
        } else if (p.relType === 'FF') {
          const targetEf = addDur(pEf, p.lagDays);
          candidateEs = d === 0 ? targetEf : addDur(targetEf, -d);
        } else if (p.relType === 'SF') {
          const targetEf = addDur(pEs, p.lagDays);
          candidateEs = d === 0 ? targetEf : addDur(targetEf, -d);
        }
        if (candidateEs > maxEs) maxEs = candidateEs;
      }

      const cType = cloned[i].constraintType;
      const cDateNum = cloned[i].constraintDate ? dateToDayNum(cloned[i].constraintDate, -1) : -1;
      if (cDateNum > 0 && (cType === 'SNET' || cType === 'MSO')) {
        maxEs = Math.max(maxEs, cDateNum);
      }

      maxEs = snapFwd(maxEs);
      const newEf = d === 0 ? maxEs : addDur(maxEs, d);
      if (maxEs !== esArr[i] || newEf !== efArr[i]) {
        esArr[i] = maxEs;
        efArr[i] = newEf;
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Roll up Summary / Parent nodes bottom-up from children's min ES and max EF
  const maxLvl = Math.max(1, ...hierarchy.map(h => h.level));
  for (let lvl = maxLvl; lvl >= 1; lvl--) {
    hierarchy
      .filter(h => h.level === lvl && h.childIndices.length > 0)
      .forEach(h => {
        const cIndices = h.childIndices;
        const minChildEs = Math.min(...cIndices.map(cIdx => esArr[cIdx]));
        const maxChildEf = Math.max(...cIndices.map(cIdx => efArr[cIdx]));
        esArr[h.index] = minChildEs;
        efArr[h.index] = Math.max(minChildEs, maxChildEf);
        durArr[h.index] = calCtx.active
          ? Math.max(0, diffWorkingDaysBetweenDayNums(esArr[h.index], efArr[h.index], calendarOptions))
          : Math.max(0, efArr[h.index] - esArr[h.index]);
      });
  }

  // Project network finish day (max EF across all nodes)
  const networkMaxEf = Math.max(projStartDay, ...efArr);

  // Build Successors list for Backward Pass
  const successorsPerNode: { succIdx: number; relType: PredecessorRelType; lagDays: number }[][] = Array.from(
    { length: n },
    () => []
  );
  parsedPredsPerNode.forEach((preds, succIdx) => {
    preds.forEach(p => {
      if (successorsPerNode[p.predIdx]) {
        successorsPerNode[p.predIdx].push({
          succIdx,
          relType: p.relType,
          lagDays: p.lagDays
        });
      }
    });
  });

  // Initialize LS/LF (applying FNLT / MFO constraints)
  for (let i = 0; i < n; i++) {
    let initLf = networkMaxEf;
    const cType = cloned[i].constraintType;
    const cDateNum = cloned[i].constraintDate ? dateToDayNum(cloned[i].constraintDate, -1) : -1;
    if (cDateNum > 0 && (cType === 'FNLT' || cType === 'MFO')) {
      initLf = Math.min(initLf, cDateNum);
    }
    initLf = snapBack(initLf);
    lfArr[i] = initLf;
    lsArr[i] = durArr[i] === 0 ? initLf : addDur(initLf, -durArr[i]);
  }

  // Backward Pass
  for (let pass = 0; pass < Math.min(n + 2, 50); pass++) {
    let changed = false;
    for (let i = n - 1; i >= 0; i--) {
      if (!hierarchy[i].isLeaf && hierarchy[i].childIndices.length > 0) continue;
      const succs = successorsPerNode[i];
      if (succs.length === 0) continue;

      let minLf = lfArr[i];
      const d = durArr[i];
      for (const s of succs) {
        const sLs = lsArr[s.succIdx];
        const sLf = lfArr[s.succIdx];
        let candidateLf = networkMaxEf;
        if (s.relType === 'FS') {
          candidateLf = addDur(sLs, -s.lagDays);
        } else if (s.relType === 'SS') {
          const targetLs = addDur(sLs, -s.lagDays);
          candidateLf = d === 0 ? targetLs : addDur(targetLs, d);
        } else if (s.relType === 'FF') {
          candidateLf = addDur(sLf, -s.lagDays);
        } else if (s.relType === 'SF') {
          const targetLs = addDur(sLf, -s.lagDays);
          candidateLf = d === 0 ? targetLs : addDur(targetLs, d);
        }
        if (candidateLf < minLf) minLf = candidateLf;
      }

      const cType = cloned[i].constraintType;
      const cDateNum = cloned[i].constraintDate ? dateToDayNum(cloned[i].constraintDate, -1) : -1;
      if (cDateNum > 0 && (cType === 'FNLT' || cType === 'MFO')) {
        minLf = Math.min(minLf, cDateNum);
      }

      minLf = snapBack(minLf);
      const newLs = d === 0 ? minLf : addDur(minLf, -d);
      if (minLf !== lfArr[i] || newLs !== lsArr[i]) {
        lfArr[i] = minLf;
        lsArr[i] = newLs;
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Roll up Summary LS/LF from children
  for (let lvl = maxLvl; lvl >= 1; lvl--) {
    hierarchy
      .filter(h => h.level === lvl && h.childIndices.length > 0)
      .forEach(h => {
        const cIndices = h.childIndices;
        if (cIndices.length === 0) return;
        lsArr[h.index] = Math.min(...cIndices.map(cIdx => lsArr[cIdx]));
        lfArr[h.index] = Math.max(...cIndices.map(cIdx => lfArr[cIdx]));
      });
  }

  // Compute Total Float, Free Float, Critical Path, and Format Dates
  for (let i = 0; i < n; i++) {
    const rawTf = calCtx.active
      ? diffWorkingDaysBetweenDayNums(efArr[i], lfArr[i], calendarOptions)
      : lfArr[i] - efArr[i];
    const tf = rawTf; // Allow negative float if FNLT/MFO constraint violated!
    const succs = successorsPerNode[i];
    let ff = Math.max(0, tf);
    if (succs.length > 0) {
      const minSuccDiff = Math.min(
        ...succs.map(s => {
          const calcDiff = (a: number, b: number) =>
            calCtx.active ? diffWorkingDaysBetweenDayNums(b, a, calendarOptions) : a - b;
          if (s.relType === 'FS') return calcDiff(esArr[s.succIdx], addDur(efArr[i], s.lagDays));
          if (s.relType === 'SS') return calcDiff(esArr[s.succIdx], addDur(esArr[i], s.lagDays));
          if (s.relType === 'FF') return calcDiff(efArr[s.succIdx], addDur(efArr[i], s.lagDays));
          return calcDiff(efArr[s.succIdx], addDur(esArr[i], s.lagDays));
        })
      );
      ff = Math.max(0, minSuccDiff);
    }

    const esStr = dayNumberToJalali(esArr[i]);
    const efStr = dayNumberToJalali(efArr[i]);
    const lsStr = dayNumberToJalali(lsArr[i]);
    const lfStr = dayNumberToJalali(lfArr[i]);

    const isSummary = !hierarchy[i].isLeaf && hierarchy[i].childIndices.length > 0;
    const hasChildCritical =
      isSummary &&
      hierarchy[i].childIndices.some(cIdx => {
        const cTf = calCtx.active
          ? diffWorkingDaysBetweenDayNums(efArr[cIdx], lfArr[cIdx], calendarOptions)
          : lfArr[cIdx] - efArr[cIdx];
        return cTf <= 0;
      });

    const isCritical = isSummary ? hasChildCritical : tf <= 0;

    cloned[i] = {
      ...cloned[i],
      durationDays: durArr[i],
      activityType: isMilestoneArr[i] ? 'MILESTONE' : (cloned[i].activityType || 'NORMAL'),
      isSummary,
      earlyStartDate: esStr,
      earlyFinishDate: efStr,
      lateStartDate: lsStr,
      lateFinishDate: lfStr,
      totalFloatDays: tf,
      freeFloatDays: ff,
      isCriticalPath: isCritical,
      ...(applyDatesToBaseline || (!cloned[i].baselineStartDate && !cloned[i].baselineEndDate)
        ? {
            baselineStartDate: esStr,
            baselineEndDate: efStr
          }
        : {})
    };
  }

  return cloned;
}

/**
 * Resolves the effective coefficient for a BOQ Estimate Item based on:
 * - Item Type (STARRED / INVOICE -> independentCoefficient || 1)
 * - Normal Item -> Regional * Overhead * Equipment * Others * General * Chapter * (Discipline Contractor Coeff OR Global Contractor Coeff)
 */
export function detectChapterCodeFromItemCode(rawCode?: string): string {
  const clean = toEnglishDigits(String(rawCode || '')).replace(/\D/g, '');
  if (!clean) return '01';
  if (clean.length >= 2) {
    const ch = parseInt(clean.slice(0, 2), 10);
    if (!isNaN(ch) && ch >= 1 && ch <= 35) return String(ch).padStart(2, '0');
  }
  return clean.slice(0, 2).padStart(2, '0') || '01';
}

export function getEstimateItemMultiplier(
  item: EstimateItem,
  project: Project
): number {
  if (item.itemType === 'STARRED' || item.itemType === 'INVOICE') {
    return Number(item.independentCoefficient || 1) || 1;
  }
  const c = project.coefficients;
  if (!c) return 1;

  // Check if item belongs to a specific PriceList with its own contractorCoefficient
  const matchingPl = (project.priceLists || []).find(
    pl =>
      (item.priceListId && pl.id === item.priceListId) ||
      (item.discipline && pl.discipline === item.discipline)
  );
  const contractorMult =
    matchingPl?.contractorCoefficient !== undefined && matchingPl.contractorCoefficient > 0
      ? Number(matchingPl.contractorCoefficient)
      : Number(c.contractor || 1);

  let base =
    (Number(c.regional) || 1) *
    (Number(c.overhead) || 1) *
    contractorMult *
    (Number(c.equipment) || 1) *
    (Number(c.others) || 1);

  (c.generalCoefficients || []).forEach(gc => {
    base *= Number(gc.value || 1);
  });

  const cleanCode = toEnglishDigits(String(item.code || item.itemCode || '')).replace(/\D/g, '');
  const chapterCode = cleanCode.length >= 2 ? cleanCode.slice(0, 2) : cleanCode.padStart(2, '0');
  const chMatch = (c.chapterCoefficients || []).find(cc => cc.chapterCode === chapterCode);
  if (chMatch) {
    base *= Number(chMatch.multiplier || 1);
  }

  return Math.round(base * 10000) / 10000;
}

/**
 * Generates a standard PMBOK-compliant WBS & CPM Schedule (`CbsMappingItem[]`)
 * from a Unit-Price Contract's BOQ Estimate Items (`EstimateItem[]`).
 * Groups items by Discipline (Level 1) and Price-List Chapter (Level 2 Work Packages),
 * links `mappedBoqCodes`, builds logical FS/SS dependencies, and calculates Financial & Physical weights.
 */
export function generateStandardWbsFromBoq(
  boqItems: EstimateItem[],
  project: Project
): CbsMappingItem[] {
  const safeBoqItems = (Array.isArray(boqItems) ? boqItems : []).filter((x): x is EstimateItem => Boolean(x && typeof x === 'object'));
  if (safeBoqItems.length === 0) return [];

  const startDate = project.startDate || '1403/01/15';
  const endDate = project.endDate || '1403/12/29';
  const startDay = dateToDayNum(startDate, jalaliToDayNumber(1403, 1, 15));
  const endDay = Math.max(startDay + 60, dateToDayNum(endDate, startDay + 365));
  const totalContractDays = Math.max(60, endDay - startDay);

  // Enrich each BOQ item with discipline & chapter
  interface EnrichedBoq {
    item: EstimateItem;
    discipline: DisciplineKey;
    disciplineTitle: string;
    chapterCode: string;
    chapterTitle: string;
    baseAmount: number;
  }

  const enriched: EnrichedBoq[] = safeBoqItems.map(it => {
    const matchingPl = (project.priceLists || []).find(p => p.id === it.priceListId);
    const disc: DisciplineKey =
      (it.discipline as DisciplineKey) ||
      (matchingPl?.discipline as DisciplineKey) ||
      detectDisciplineFromText(`${matchingPl?.title || ''} ${it.description || ''}`);
    const discTitle = DISCIPLINE_META[disc]?.shortTitle || 'ابنیه';

    const digits = toEnglishDigits(String(it.code || it.itemCode || '')).replace(/\D/g, '');
    const chCode = digits.length >= 2 ? digits.slice(0, 2) : digits ? digits.padStart(2, '0') : '01';
    const chTitle = getDisciplineChapterTitle(disc, chCode);
    const baseAmt = Math.round(Number(it.quantity || 0) * Number(it.unitPrice || 0)) || Number(it.total || 0);

    return {
      item: it,
      discipline: disc,
      disciplineTitle: discTitle,
      chapterCode: chCode,
      chapterTitle: chTitle,
      baseAmount: baseAmt
    };
  });

  const totalBoqBase = enriched.reduce((s, e) => s + e.baseAmount, 0) || 1;

  // Group by Discipline -> Chapter
  const discOrder: DisciplineKey[] = ['CIVIL', 'ROAD', 'MECHANICAL', 'ELECTRICAL'];
  const byDisc = new Map<DisciplineKey, Map<string, EnrichedBoq[]>>();

  enriched.forEach(e => {
    if (!byDisc.has(e.discipline)) {
      byDisc.set(e.discipline, new Map());
    }
    const chMap = byDisc.get(e.discipline)!;
    const list = chMap.get(e.chapterCode) || [];
    list.push(e);
    chMap.set(e.chapterCode, list);
  });

  const activeDisciplines = discOrder.filter(d => byDisc.has(d));
  const multiDiscipline = activeDisciplines.length > 1;

  const resultWbs: CbsMappingItem[] = [];

  activeDisciplines.forEach((disc, dIdx) => {
    const chMap = byDisc.get(disc)!;
    const sortedChapters = Array.from(chMap.keys()).sort();
    const discMeta = DISCIPLINE_META[disc];
    const discWbsCode = multiDiscipline ? String(dIdx + 1).padStart(2, '0') : '';

    // Calculate discipline window within contract duration
    // e.g. Civil starts at 0%, Mechanical starts at 25%, Electrical starts at 35%
    const discStartOffsetRatio =
      disc === 'CIVIL' || disc === 'ROAD' ? 0 : disc === 'MECHANICAL' ? 0.22 : 0.32;
    const discEndOffsetRatio =
      disc === 'CIVIL' ? (multiDiscipline ? 0.88 : 1.0) : 1.0;

    const discStartDay = startDay + Math.round(totalContractDays * discStartOffsetRatio);
    const discEndDay = startDay + Math.round(totalContractDays * discEndOffsetRatio);
    const discSpanDays = Math.max(30, discEndDay - discStartDay);

    if (multiDiscipline) {
      const discTotalAmt = sortedChapters.reduce(
        (s, ch) => s + (chMap.get(ch) || []).reduce((acc, r) => acc + r.baseAmount, 0),
        0
      );
      const discFinWeight = Number(((discTotalAmt / totalBoqBase) * 100).toFixed(2));
      const allDiscCodes = sortedChapters.flatMap(ch => (chMap.get(ch) || []).map(r => String(r.item.code || '')));

      resultWbs.push({
        cbsCode: discWbsCode,
        description: `بخش ${discMeta.title} (دفترچه ${discMeta.shortTitle})`,
        unit: 'پروژه',
        quantity: 1,
        unitPrice: discTotalAmt,
        allocatedAmount: discTotalAmt,
        financialWeightPercent: discFinWeight,
        weightPercent: discFinWeight,
        discipline: disc,
        disciplineTitle: discMeta.shortTitle,
        mappedBoqCodes: Array.from(new Set(allDiscCodes)),
        baselineStartDate: dayNumberToJalali(discStartDay),
        baselineEndDate: dayNumberToJalali(discEndDay),
        durationDays: discSpanDays,
        itemType: 'NORMAL',
        costCategory:
          disc === 'MECHANICAL'
            ? 'تاسیسات مکانیکی و پایپینگ'
            : disc === 'ELECTRICAL'
              ? 'تاسیسات برقی و ابزاردقیق'
              : 'ابنیه و سیویل'
      });
    }

    const chCount = sortedChapters.length;
    sortedChapters.forEach((chCode, cIdx) => {
      const chRows = chMap.get(chCode) || [];
      const chAmt = chRows.reduce((s, r) => s + r.baseAmount, 0);
      const chFinWeight = Number(((chAmt / totalBoqBase) * 100).toFixed(2));
      const chTitle = chRows[0]?.chapterTitle || `فصل ${chCode}`;
      const wbsCode = multiDiscipline ? `${discWbsCode}.${chCode}` : chCode;

      // Distribute chapters across the discipline span with realistic overlap (SS or FS)
      const stepRatio = chCount > 1 ? 0.65 / Math.max(1, chCount - 1) : 0;
      const durRatio = chCount === 1 ? 1.0 : Math.max(0.25, Math.min(0.45, 1.3 / chCount));
      const chStart = discStartDay + Math.round(discSpanDays * (cIdx * stepRatio));
      const chDur = Math.max(14, Math.round(discSpanDays * durRatio));
      const chEnd = Math.min(endDay, chStart + chDur);

      // Build logical predecessor code
      let predStr = '';
      if (cIdx > 0) {
        const prevChCode = sortedChapters[cIdx - 1];
        const prevWbsCode = multiDiscipline ? `${discWbsCode}.${prevChCode}` : prevChCode;
        const overlapLag = Math.max(5, Math.round(chDur * 0.35));
        predStr = cIdx === 1 ? `${prevWbsCode}FS` : `${prevWbsCode}SS+${overlapLag}d`;
      } else if (multiDiscipline && dIdx > 0) {
        // First chapter of Mechanical/Electrical depends on first chapter of Civil
        const firstCivilMap = byDisc.get(activeDisciplines[0]);
        const firstCivilCh = firstCivilMap ? Array.from(firstCivilMap.keys()).sort()[0] : '01';
        const firstCivilWbs = `01.${firstCivilCh}`;
        predStr = `${firstCivilWbs}FS+10d`;
      }

      const mappedCodes = Array.from(new Set(chRows.map(r => String(r.item.code || ''))));
      const hasStarred = chRows.some(r => r.item.itemType === 'STARRED');
      const hasInvoice = chRows.some(r => r.item.itemType === 'INVOICE');

      resultWbs.push({
        cbsCode: wbsCode,
        description: `فصل ${chCode} (${discMeta.shortTitle}): ${chTitle}`,
        unit: 'بسته کاری',
        quantity: 1,
        unitPrice: chAmt,
        allocatedAmount: chAmt,
        financialWeightPercent: Math.max(0.05, chFinWeight),
        weightPercent: Math.max(0.05, chFinWeight),
        predecessorCodes: predStr,
        discipline: disc,
        disciplineTitle: discMeta.shortTitle,
        mappedBoqCodes: mappedCodes,
        baselineStartDate: dayNumberToJalali(chStart),
        baselineEndDate: dayNumberToJalali(chEnd),
        durationDays: Math.max(1, chEnd - chStart),
        itemType: hasInvoice ? 'INVOICE' : hasStarred ? 'STARRED' : 'NORMAL',
        costCategory:
          disc === 'MECHANICAL'
            ? 'تاسیسات مکانیکی و پایپینگ'
            : disc === 'ELECTRICAL'
              ? 'تاسیسات برقی و ابزاردقیق'
              : chCode === '01' || chCode === '02' || chCode === '03'
                ? 'عملیات خاکی و زیرسازی'
                : chCode === '05' || chCode === '06' || chCode === '07' || chCode === '08' || chCode === '09'
                  ? 'سازه و اسکلت'
                  : 'ابنیه و سیویل'
      });
    });
  });

  // Run full CPM pass to populate ES, EF, LS, LF, Total Float, Free Float, and Critical Path
  return calculateCpmNetwork(resultWbs, startDate, endDate, true);
}

export interface OperationalWorkPackageTemplate {
  wbsCode: string;
  parentCode: string;
  discipline: DisciplineKey;
  title: string;
  costCategory: string;
  defaultWeight: number;
  startOffsetRatio: number;
  durationRatio: number;
  predecessorCodes: string;
}

export const STANDARD_OPERATIONAL_WBS_TEMPLATES: OperationalWorkPackageTemplate[] = [
  // 01. سیویل، سازه و معماری (CIVIL)
  {
    wbsCode: '01.01',
    parentCode: '01',
    discipline: 'CIVIL',
    title: 'تجهیز کارگاه، تخریب و آماده‌سازی بستر',
    costCategory: 'عمومی و تجهیز کارگاه',
    defaultWeight: 4,
    startOffsetRatio: 0.0,
    durationRatio: 0.12,
    predecessorCodes: ''
  },
  {
    wbsCode: '01.02',
    parentCode: '01',
    discipline: 'CIVIL',
    title: 'خاکبرداری، گودبرداری، پی‌کنی و عملیات خاکی',
    costCategory: 'عملیات خاکی و زیرسازی',
    defaultWeight: 8,
    startOffsetRatio: 0.06,
    durationRatio: 0.16,
    predecessorCodes: '01.01SS+10d'
  },
  {
    wbsCode: '01.03',
    parentCode: '01',
    discipline: 'CIVIL',
    title: 'بتن مگر، زیرسازی و عایق رطوبتی پی',
    costCategory: 'عملیات خاکی و زیرسازی',
    defaultWeight: 5,
    startOffsetRatio: 0.18,
    durationRatio: 0.12,
    predecessorCodes: '01.02FS'
  },
  {
    wbsCode: '01.04',
    parentCode: '01',
    discipline: 'CIVIL',
    title: 'قالب‌بندی فونداسیون و اسکلت بتنی',
    costCategory: 'سازه و اسکلت',
    defaultWeight: 10,
    startOffsetRatio: 0.26,
    durationRatio: 0.28,
    predecessorCodes: '01.03FS'
  },
  {
    wbsCode: '01.05',
    parentCode: '01',
    discipline: 'CIVIL',
    title: 'آرماتوربندی، برش، خم و کارهای فولادی سازه',
    costCategory: 'سازه و اسکلت',
    defaultWeight: 18,
    startOffsetRatio: 0.27,
    durationRatio: 0.30,
    predecessorCodes: '01.04SS+5d'
  },
  {
    wbsCode: '01.06',
    parentCode: '01',
    discipline: 'CIVIL',
    title: 'بتن‌ریزی فونداسیون، ستون‌ها، دیوارهای برشی و سقف‌ها',
    costCategory: 'سازه و اسکلت',
    defaultWeight: 16,
    startOffsetRatio: 0.30,
    durationRatio: 0.32,
    predecessorCodes: '01.05SS+7d'
  },
  {
    wbsCode: '01.07',
    parentCode: '01',
    discipline: 'CIVIL',
    title: 'دیوارچینی، اندود، کاشی‌کاری، نما و نازک‌کاری معماری',
    costCategory: 'ابنیه و سیویل',
    defaultWeight: 13,
    startOffsetRatio: 0.50,
    durationRatio: 0.38,
    predecessorCodes: '01.06SS+25d'
  },
  // 02. تاسیسات مکانیکی (MECHANICAL)
  {
    wbsCode: '02.01',
    parentCode: '02',
    discipline: 'MECHANICAL',
    title: 'لوله‌کشی آب، فاضلاب، آتش‌نشانی و مدارهای پایپینگ',
    costCategory: 'تاسیسات مکانیکی و پایپینگ',
    defaultWeight: 6,
    startOffsetRatio: 0.45,
    durationRatio: 0.32,
    predecessorCodes: '01.06SS+20d'
  },
  {
    wbsCode: '02.02',
    parentCode: '02',
    discipline: 'MECHANICAL',
    title: 'کانال‌کشی هوا، عایق‌کاری حرارتی و تهویه مطبوع',
    costCategory: 'تاسیسات مکانیکی و پایپینگ',
    defaultWeight: 4,
    startOffsetRatio: 0.55,
    durationRatio: 0.28,
    predecessorCodes: '02.01SS+14d'
  },
  {
    wbsCode: '02.03',
    parentCode: '02',
    discipline: 'MECHANICAL',
    title: 'تأمین و نصب تجهیزات مکانیکی، موتورخانه و شیرآلات (پایه/ستاره‌دار/فاکتوری)',
    costCategory: 'تامین تجهیزات و مصالح',
    defaultWeight: 5,
    startOffsetRatio: 0.72,
    durationRatio: 0.25,
    predecessorCodes: '02.01FS, 02.02SS+15d'
  },
  // 03. تاسیسات برقی (ELECTRICAL)
  {
    wbsCode: '03.01',
    parentCode: '03',
    discipline: 'ELECTRICAL',
    title: 'لوله‌گذاری، سینی کابل، سیم‌کشی و کابل‌کشی فشار ضعیف و متوسط',
    costCategory: 'تاسیسات برقی و ابزاردقیق',
    defaultWeight: 6,
    startOffsetRatio: 0.48,
    durationRatio: 0.32,
    predecessorCodes: '01.06SS+20d'
  },
  {
    wbsCode: '03.02',
    parentCode: '03',
    discipline: 'ELECTRICAL',
    title: 'نصب تابلوهای برق، روشنایی، ارتینگ و جریان ضعیف (پایه/ستاره‌دار/فاکتوری)',
    costCategory: 'تاسیسات برقی و ابزاردقیق',
    defaultWeight: 5,
    startOffsetRatio: 0.74,
    durationRatio: 0.26,
    predecessorCodes: '03.01FS, 01.07FF'
  }
];

/**
 * Classifies any Unit-Price BOQ item (Normal, Starred ⭐, or Invoice 🧾) into one of the standard
 * Operational Construction Work Packages (01.01 .. 03.02) using engineering keywords, discipline, and chapter code.
 */
export function classifyBoqItemToOperationalPackage(
  item: EstimateItem,
  project: Project
): string {
  if (item.wbsCode && item.wbsCode.trim()) return item.wbsCode.trim();

  const matchingPl = (project.priceLists || []).find(p => p.id === item.priceListId);
  const disc: DisciplineKey =
    (item.discipline as DisciplineKey) ||
    (matchingPl?.discipline as DisciplineKey) ||
    detectDisciplineFromText(`${matchingPl?.title || ''} ${item.disciplineTitle || ''} ${item.description || ''}`);

  const desc = String(item.description || '').toLowerCase();
  const digits = toEnglishDigits(String(item.code || item.itemCode || '')).replace(/\D/g, '');
  const ch = digits.length >= 2 ? digits.slice(0, 2) : '01';

  if (disc === 'MECHANICAL') {
    if (desc.includes('کانال') || desc.includes('دمپر') || desc.includes('دریچه هوا') || desc.includes('پشم شیشه') || ch === '02' || ch === '03') {
      return '02.02';
    }
    if (
      item.itemType === 'INVOICE' ||
      item.itemType === 'STARRED' ||
      desc.includes('پمپ') ||
      desc.includes('چیلر') ||
      desc.includes('بویلر') ||
      desc.includes('دیگ') ||
      desc.includes('فن کویل') ||
      desc.includes('هواساز') ||
      desc.includes('موتورخانه') ||
      desc.includes('شیرفلکه') ||
      desc.includes('تجهیزات') ||
      parseInt(ch, 10) >= 8
    ) {
      return '02.03';
    }
    return '02.01';
  }

  if (disc === 'ELECTRICAL') {
    if (
      item.itemType === 'INVOICE' ||
      item.itemType === 'STARRED' ||
      desc.includes('تابلو') ||
      desc.includes('چراغ') ||
      desc.includes('روشنایی') ||
      desc.includes('کلید') ||
      desc.includes('پریز') ||
      desc.includes('اعلام حریق') ||
      desc.includes('دوربین') ||
      desc.includes('ارت') ||
      desc.includes('دیزل') ||
      desc.includes('یو پی اس') ||
      parseInt(ch, 10) >= 4
    ) {
      return '03.02';
    }
    return '03.01';
  }

  // CIVIL or ROAD
  if (desc.includes('تجهیز کارگاه') || desc.includes('برچیدن') || desc.includes('تخریب') || ch === '01') {
    return '01.01';
  }
  if (
    desc.includes('خاکبرداری') ||
    desc.includes('گودبرداری') ||
    desc.includes('پی کنی') ||
    desc.includes('پی‌کنی') ||
    desc.includes('خاکریزی') ||
    desc.includes('تسطیح') ||
    desc.includes('حمل خاک') ||
    ch === '02' ||
    ch === '03'
  ) {
    return '01.02';
  }
  if (desc.includes('مگر') || desc.includes('بتن نظافت') || desc.includes('لاشه') || desc.includes('شفته') || ch === '04' || ch === '05') {
    return '01.03';
  }
  if (desc.includes('قالب') || ch === '06') {
    return '01.04';
  }
  if (
    desc.includes('آرماتور') ||
    desc.includes('میلگرد') ||
    desc.includes('فولادی') ||
    desc.includes('پروفیل') ||
    desc.includes('ورق فولادی') ||
    desc.includes('اسکلت فلزی') ||
    ch === '07' ||
    ch === '09'
  ) {
    return '01.05';
  }
  if (desc.includes('بتن') || ch === '08') {
    return '01.06';
  }
  return '01.07';
}

/**
 * Generates an Operational Construction WBS Schedule (Civil / Mechanical / Electrical work packages:
 * Excavation, Lean Concrete, Formwork, Rebar, Concrete Pouring, Architectural, Piping, HVAC, Electrical)
 * and automatically maps BOQ items (Normal, Starred ⭐, Invoice 🧾) into their respective work packages.
 */
export function generateOperationalWbsSchedule(
  boqItems: EstimateItem[],
  project: Project
): CbsMappingItem[] {
  const startDate = project.startDate || '1403/01/15';
  const endDate = project.endDate || '1403/12/29';
  const startDay = dateToDayNum(startDate, jalaliToDayNumber(1403, 1, 15));
  const endDay = Math.max(startDay + 60, dateToDayNum(endDate, startDay + 365));
  const totalContractDays = Math.max(60, endDay - startDay);
  const fallbackBudget = Number(project.baseBudget || project.initialBudget || 10000000000);

  // Bucket BOQ items into operational work packages
  const pkgMap = new Map<string, { items: EstimateItem[]; totalBaseAmt: number }>();
  STANDARD_OPERATIONAL_WBS_TEMPLATES.forEach(t => {
    pkgMap.set(t.wbsCode, { items: [], totalBaseAmt: 0 });
  });

  let totalBoqBase = 0;
  (boqItems || []).forEach(it => {
    if (!it) return;
    const pkgCode = classifyBoqItemToOperationalPackage(it, project);
    let bucket = pkgMap.get(pkgCode) || pkgMap.get('01.07');
    if (!bucket) {
      bucket = { items: [], totalBaseAmt: 0 };
      pkgMap.set('01.07', bucket);
    }
    const amt = Math.round(Number(it.quantity || 0) * Number(it.unitPrice || 0)) || Number(it.total || 0) || 0;
    bucket.items.push(it);
    bucket.totalBaseAmt += amt;
    totalBoqBase += amt;
  });

  const hasBoq = boqItems && boqItems.length > 0 && totalBoqBase > 0;
  const effectiveTotalBudget = hasBoq ? totalBoqBase : fallbackBudget;

  // Determine which templates to include:
  // If BOQ exists, include all packages that have matched items OR belong to Civil core if all Civil packages are empty,
  // or if user wants full operational breakdown, keep all packages that belong to active disciplines (or all 3 disciplines if standalone).
  const activeTemplates = STANDARD_OPERATIONAL_WBS_TEMPLATES.filter(t => {
    if (!hasBoq) return true;
    const b = pkgMap.get(t.wbsCode);
    if (b && b.items.length > 0) return true;
    // Also keep core Civil construction sequence (01.02..01.06) if Civil discipline exists in project so user can map items to them
    const hasDiscInBoq = boqItems.some(it => {
      const pCode = classifyBoqItemToOperationalPackage(it, project);
      return pCode.startsWith(t.parentCode);
    });
    const hasDiscInPriceLists = (project.priceLists || []).some(pl => pl.discipline === t.discipline);
    return hasDiscInBoq || hasDiscInPriceLists;
  });

  const finalTemplates = activeTemplates.length > 0 ? activeTemplates : STANDARD_OPERATIONAL_WBS_TEMPLATES;

  // Group by parent discipline ('01' CIVIL, '02' MECHANICAL, '03' ELECTRICAL)
  const parentDefs: { code: string; disc: DisciplineKey; title: string; costCategory: string }[] = [
    { code: '01', disc: 'CIVIL', title: 'بخش سیویل، سازه و معماری (ابنیه)', costCategory: 'ابنیه و سیویل' },
    { code: '02', disc: 'MECHANICAL', title: 'بخش تاسیسات مکانیکی (لوله‌کشی، تهویه و موتورخانه)', costCategory: 'تاسیسات مکانیکی و پایپینگ' },
    { code: '03', disc: 'ELECTRICAL', title: 'بخش تاسیسات برقی و جریان ضعیف', costCategory: 'تاسیسات برقی و ابزاردقیق' }
  ];

  // Calculate raw weights for active leaf packages
  const rawLeafWeights = finalTemplates.map(t => {
    const b = pkgMap.get(t.wbsCode);
    if (hasBoq && b && b.totalBaseAmt > 0) {
      return (b.totalBaseAmt / effectiveTotalBudget) * 100;
    }
    return hasBoq ? Math.max(1, t.defaultWeight * 0.25) : t.defaultWeight;
  });
  const sumRawLeafW = rawLeafWeights.reduce((s, w) => s + w, 0) || 100;
  const normalizedLeafWeights = rawLeafWeights.map(w => Number(((w / sumRawLeafW) * 100).toFixed(2)));
  // Fix rounding drift on the largest leaf
  const drift = Number((100 - normalizedLeafWeights.reduce((s, w) => s + w, 0)).toFixed(2));
  if (normalizedLeafWeights.length > 0 && Math.abs(drift) > 0) {
    let maxIdx = 0;
    normalizedLeafWeights.forEach((v, i) => {
      if (v > normalizedLeafWeights[maxIdx]) maxIdx = i;
    });
    normalizedLeafWeights[maxIdx] = Number((normalizedLeafWeights[maxIdx] + drift).toFixed(2));
  }

  const activeCodeSet = new Set(finalTemplates.map(t => t.wbsCode));
  const resultWbs: CbsMappingItem[] = [];

  parentDefs.forEach(pDef => {
    const childTemplates = finalTemplates
      .map((t, globalIdx) => ({ t, w: normalizedLeafWeights[globalIdx] }))
      .filter(x => x.t.parentCode === pDef.code);

    if (childTemplates.length === 0) return;

    const discMeta = DISCIPLINE_META[pDef.disc];
    const parentWeight = Number(childTemplates.reduce((s, c) => s + c.w, 0).toFixed(2));
    const parentMappedCodes = Array.from(
      new Set(
        childTemplates.flatMap(c => (pkgMap.get(c.t.wbsCode)?.items || []).map(it => it.code))
      )
    );
    const parentBoqAmt = childTemplates.reduce(
      (s, c) => s + (pkgMap.get(c.t.wbsCode)?.totalBaseAmt || 0),
      0
    );
    const parentAmt =
      hasBoq && parentBoqAmt > 0
        ? parentBoqAmt
        : Math.round(effectiveTotalBudget * (parentWeight / 100));

    const minStartRatio = Math.min(...childTemplates.map(c => c.t.startOffsetRatio));
    const maxEndRatio = Math.max(...childTemplates.map(c => c.t.startOffsetRatio + c.t.durationRatio));
    const pStartDay = startDay + Math.round(totalContractDays * minStartRatio);
    const pEndDay = Math.min(endDay, startDay + Math.round(totalContractDays * Math.min(1, maxEndRatio)));

    // Push Level 1 Discipline Summary Row
    resultWbs.push({
      cbsCode: pDef.code,
      description: pDef.title,
      unit: 'پروژه',
      quantity: 1,
      unitPrice: parentAmt,
      allocatedAmount: parentAmt,
      financialWeightPercent: parentWeight,
      weightPercent: parentWeight,
      discipline: pDef.disc,
      disciplineTitle: discMeta.shortTitle,
      mappedBoqCodes: parentMappedCodes,
      baselineStartDate: dayNumberToJalali(pStartDay),
      baselineEndDate: dayNumberToJalali(pEndDay),
      durationDays: Math.max(14, pEndDay - pStartDay),
      itemType: 'NORMAL',
      costCategory: pDef.costCategory
    });

    // Push Level 2 Operational Work Packages (خاکبرداری، بتن مگر، قالب‌بندی، آرماتوربندی، بتن‌ریزی...)
    childTemplates.forEach(({ t, w }) => {
      const b = pkgMap.get(t.wbsCode);
      const matchedItems = b?.items || [];
      const mappedCodes = Array.from(new Set(matchedItems.map(it => it.code)));
      const leafAmt =
        hasBoq && b && b.totalBaseAmt > 0
          ? b.totalBaseAmt
          : Math.round(effectiveTotalBudget * (w / 100));
      const finWeight =
        hasBoq && effectiveTotalBudget > 0 && b && b.totalBaseAmt > 0
          ? Number(((b.totalBaseAmt / effectiveTotalBudget) * 100).toFixed(2))
          : w;

      const cStartDay = startDay + Math.round(totalContractDays * t.startOffsetRatio);
      const cDurDays = Math.max(7, Math.round(totalContractDays * t.durationRatio));
      const cEndDay = Math.min(endDay, cStartDay + cDurDays);

      // Filter predecessor tokens to only active WBS codes
      const filteredPredLinks = parsePredecessorString(t.predecessorCodes).filter(l =>
        activeCodeSet.has(l.targetCode)
      );
      const cleanPredStr = formatPredecessorLinks(filteredPredLinks);

      const hasInvoice = matchedItems.some(it => it.itemType === 'INVOICE');
      const hasStarred = matchedItems.some(it => it.itemType === 'STARRED');

      resultWbs.push({
        cbsCode: t.wbsCode,
        description: t.title,
        unit: 'بسته کاری',
        quantity: 1,
        unitPrice: leafAmt,
        allocatedAmount: leafAmt,
        financialWeightPercent: finWeight,
        weightPercent: w,
        predecessorCodes: cleanPredStr,
        discipline: t.discipline,
        disciplineTitle: discMeta.shortTitle,
        mappedBoqCodes: mappedCodes,
        baselineStartDate: dayNumberToJalali(cStartDay),
        baselineEndDate: dayNumberToJalali(cEndDay),
        durationDays: Math.max(1, cEndDay - cStartDay),
        itemType: hasInvoice ? 'INVOICE' : hasStarred ? 'STARRED' : 'NORMAL',
        costCategory: t.costCategory
      });
    });
  });

  return calculateCpmNetwork(resultWbs, startDate, endDate, true);
}

/**
 * Exports Unit-Price BOQ Estimate Items to a multi-sheet Excel file (separated by Discipline + All Items sheet)
 */
export function exportUnitPriceBoqToExcel(
  boqItems: EstimateItem[],
  project: Project,
  isSampleTemplate: boolean = false
): void {
  const wb = XLSX.utils.book_new();

  const sourceItems: EstimateItem[] =
    boqItems.length > 0 && !isSampleTemplate
      ? boqItems
      : [
          {
            id: 's1',
            projectId: project.id || '1',
            discipline: 'CIVIL',
            disciplineTitle: 'ابنیه',
            code: '020301',
            description: 'خاکبرداری و پی‌کنی در زمین‌های درجه ۲ و ۳ با ماشین',
            unit: 'مترمکعب',
            quantity: 1500,
            unitPrice: 420000,
            itemType: 'NORMAL',
            independentCoefficient: 1
          },
          {
            id: 's2',
            projectId: project.id || '1',
            discipline: 'CIVIL',
            disciplineTitle: 'ابنیه',
            code: '070102',
            description: 'تهیه، برش، خم و کارگذاری آرماتور آجدار در فونداسیون و اسکلت',
            unit: 'کیلوگرم',
            quantity: 45000,
            unitPrice: 365000,
            itemType: 'NORMAL',
            independentCoefficient: 1
          },
          {
            id: 's3',
            projectId: project.id || '1',
            discipline: 'CIVIL',
            disciplineTitle: 'ابنیه',
            code: '080103*',
            description: 'تهیه و اجرای بتن مسلح عیار ۴۰۰ با افزودنی فوق‌روان‌کننده (ستاره‌دار)',
            unit: 'مترمکعب',
            quantity: 800,
            unitPrice: 52000000,
            itemType: 'STARRED',
            independentCoefficient: 1.15
          },
          {
            id: 's4',
            projectId: project.id || '1',
            discipline: 'MECHANICAL',
            disciplineTitle: 'تاسیسات مکانیکی',
            code: '010201',
            description: 'تهیه و نصب لوله‌های فولادی سیاه بدون درز رده ۴۰',
            unit: 'مترطول',
            quantity: 650,
            unitPrice: 5800000,
            itemType: 'NORMAL',
            independentCoefficient: 1
          },
          {
            id: 's5',
            projectId: project.id || '1',
            discipline: 'ELECTRICAL',
            disciplineTitle: 'تاسیسات برقی',
            code: '020102',
            description: 'سیم‌کشی و کابل‌کشی فشار ضعیف با هادی مسی',
            unit: 'مترطول',
            quantity: 3200,
            unitPrice: 2650000,
            itemType: 'NORMAL',
            independentCoefficient: 1
          }
        ];

  const formatRow = (it: EstimateItem, idx: number) => {
    const disc: DisciplineKey =
      (it.discipline as DisciplineKey) || detectDisciplineFromText(it.disciplineTitle || it.description || '');
    const discMeta = DISCIPLINE_META[disc];
    const digits = toEnglishDigits(String(it.code || '')).replace(/\D/g, '');
    const chCode = digits.length >= 2 ? digits.slice(0, 2) : '01';
    const chTitle = getDisciplineChapterTitle(disc, chCode);
    const baseAmt = Math.round(Number(it.quantity || 0) * Number(it.unitPrice || 0));
    const mult = getEstimateItemMultiplier(it, project);
    const finalAmt = Math.round(baseAmt * mult);

    return {
      'ردیف': idx + 1,
      'دفترچه فهرست بها (رشته)': discMeta.shortTitle,
      'کد فصل': chCode,
      'عنوان فصل': chTitle,
      'کد ردیف فهرست بها': it.code,
      'شرح ردیف فهرست بها': it.description,
      'نوع ردیف (پایه / ستاره‌دار / فاکتوری)':
        it.itemType === 'STARRED' ? 'ستاره‌دار' : it.itemType === 'INVOICE' ? 'فاکتوری' : 'پایه فهرست بها',
      'واحد': it.unit,
      'مقدار برآوردی': Number(it.quantity || 0),
      'بهای واحد پایه (ریال)': Number(it.unitPrice || 0),
      'ضریب مستقل (ویژه ستاره‌دار)': Number(it.independentCoefficient || 1),
      'مبلغ کل پایه (ریال)': baseAmt,
      'ضریب موثر ردیف/دفترچه': mult,
      'مبلغ کل با ضریب پیمان (ریال)': finalAmt
    };
  };

  const allSheetRows = sourceItems.map((it, i) => formatRow(it, i));
  const wsAll = XLSX.utils.json_to_sheet(allSheetRows);
  wsAll['!cols'] = [
    { wch: 7 }, { wch: 18 }, { wch: 10 }, { wch: 24 }, { wch: 18 },
    { wch: 48 }, { wch: 22 }, { wch: 14 }, { wch: 15 }, { wch: 20 },
    { wch: 20 }, { wch: 22 }, { wch: 18 }, { wch: 24 }
  ];
  XLSX.utils.book_append_sheet(wb, wsAll, 'کل_برآورد_فهرست_بها');

  // Also add discipline-specific sheets if multi-discipline or sample template
  const discGroups: Record<string, EstimateItem[]> = {};
  sourceItems.forEach(it => {
    const d = (it.discipline as DisciplineKey) || 'CIVIL';
    if (!discGroups[d]) discGroups[d] = [];
    discGroups[d].push(it);
  });

  Object.entries(discGroups).forEach(([dKey, list]) => {
    const meta = DISCIPLINE_META[dKey as DisciplineKey];
    if (!meta || list.length === 0) return;
    const sheetRows = list.map((it, i) => formatRow(it, i));
    const ws = XLSX.utils.json_to_sheet(sheetRows);
    ws['!cols'] = wsAll['!cols'];
    XLSX.utils.book_append_sheet(wb, ws, meta.sheetName.slice(0, 31));
  });

  const fileName = isSampleTemplate
    ? 'Standard_UnitPrice_BOQ_Estimate_Template.xlsx'
    : `BOQ_Estimate_${project.contractNumber || 'Contract'}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

/**
 * Parses uploaded Unit-Price BOQ Excel file (supports multi-sheet per discipline OR single sheet with discipline column)
 */
export function parseUnitPriceBoqFromExcel(
  arrayBuffer: ArrayBuffer,
  project: Project
): EstimateItem[] {
  const data = new Uint8Array(arrayBuffer);
  const wb = XLSX.read(data, { type: 'array', dense: true });
  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    throw new Error('فایل اکسل برآورد تهی است.');
  }

  const normHeader = (val: any): string =>
    toEnglishDigits(String(val ?? ''))
      .replace(/[\u064A\u0649]/g, '\u06CC')
      .replace(/\u0643/g, '\u06A9')
      .replace(/[\u200C\u200B\u00A0_()[\]{}\-/:،,;]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

  const parseNum = (val: any, def = 0): number => {
    if (val === undefined || val === null || val === '') return def;
    if (typeof val === 'number') return isNaN(val) ? def : val;
    const cleaned = toEnglishDigits(String(val))
      .replace(/[\u066B\u0639]/g, '.')
      .replace(/[,٬،\s]/g, '')
      .replace(/[^0-9.-]/g, '');
    const n = parseFloat(cleaned);
    return isNaN(n) ? def : n;
  };

  // If workbook has both 'کل_برآورد_فهرست_بها' and discipline sheets, prefer reading only 'کل_برآورد_فهرست_بها' to avoid duplicating rows
  const hasMasterSheet = wb.SheetNames.some(s => s.includes('کل_برآورد'));
  const sheetsToRead = hasMasterSheet
    ? wb.SheetNames.filter(s => s.includes('کل_برآورد'))
    : wb.SheetNames.filter(s => !s.includes('راهنما') && !s.includes('خلاصه'));

  const result: EstimateItem[] = [];
  const projId = String(project.id || 'temp').trim();

  sheetsToRead.forEach(sheetName => {
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }) as any[][];
    if (!rows || rows.length === 0) return;

    const sheetDisc = detectDisciplineFromText(sheetName);

    let headerIdx = 0;
    let bestScore = 0;
    for (let i = 0; i < Math.min(rows.length, 30); i++) {
      const r = rows[i];
      if (!Array.isArray(r)) continue;
      const nonEmpty = r.map(normHeader).filter(Boolean);
      let score = 0;
      for (const c of nonEmpty) {
        if (c.includes('کد') || c.includes('شماره') || c.includes('ردیف')) score += 2;
        if (c.includes('شرح') || c.includes('عنوان')) score += 3;
        if (c.includes('بها') || c.includes('فی') || c.includes('مبلغ')) score += 3;
        if (c.includes('مقدار') || c.includes('حجم') || c.includes('واحد')) score += 2;
      }
      if (score > bestScore) {
        bestScore = score;
        headerIdx = i;
      }
    }

    const headerRow = (rows[headerIdx] || []).map(normHeader);
    const findCol = (terms: string[], ex?: string[]) => {
      const nTerms = terms.map(normHeader);
      const nEx = (ex || []).map(normHeader);
      return headerRow.findIndex(
        h => Boolean(h) && nTerms.some(t => h.includes(t)) && !nEx.some(e => h.includes(e))
      );
    };

    const discCol = findCol(['دفترچه', 'رشته', 'دیسیپلین', 'discipline']);
    const codeCol = findCol(['کد ردیف', 'شماره ردیف', 'کد آیتم', 'کد', 'item code', 'code'], ['فصل', 'شرح']);
    const descCol = findCol(['شرح ردیف', 'شرح آیتم', 'شرح', 'عنوان ردیف', 'description'], ['فصل', 'کد']);
    const typeCol = findCol(['نوع ردیف', 'نوع آیتم', 'نوع', 'type']);
    const unitCol = findCol(['واحد سنجش', 'واحد', 'unit'], ['بها', 'قیمت', 'فی', 'مبلغ']);
    const qtyCol = findCol(['مقدار برآوردی', 'مقدار', 'حجم', 'تعداد', 'quantity', 'qty']);
    const priceCol = findCol(['بهای واحد پایه', 'بهای واحد', 'فی واحد', 'بهای پایه', 'فی', 'قیمت واحد', 'unit price'], ['کل', 'ضریب']);
    const coeffCol = findCol(['ضریب مستقل', 'ضریب ستاره', 'independent']);
    const totalCol = findCol(['مبلغ کل پایه', 'مبلغ پایه', 'مبلغ کل', 'جمع پایه', 'total'], ['با ضریب', 'بهای واحد', 'فی']);

    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.length === 0) continue;

      const rawCode = codeCol !== -1 ? toEnglishDigits(String(r[codeCol] || '')).trim() : '';
      const rawDesc = descCol !== -1 ? String(r[descCol] || '').trim() : '';
      if (!rawCode && !rawDesc) continue;
      if (rawDesc.includes('جمع کل') || rawCode.includes('جمع')) continue;

      const rowDiscText = discCol !== -1 ? String(r[discCol] || '') : '';
      const disc: DisciplineKey = rowDiscText
        ? detectDisciplineFromText(rowDiscText)
        : sheetDisc;
      const discTitle = DISCIPLINE_META[disc]?.shortTitle || 'ابنیه';

      const code = rawCode || `0101${String(result.length + 1).padStart(2, '0')}`;
      const desc = rawDesc || `ردیف فهرست بها ${code}`;
      const unit = unitCol !== -1 && r[unitCol] ? String(r[unitCol]).trim() : 'مترمکعب';
      const qty = qtyCol !== -1 ? parseNum(r[qtyCol], 1) : 1;
      let uPrice = priceCol !== -1 ? parseNum(r[priceCol], 0) : 0;
      let total = totalCol !== -1 ? parseNum(r[totalCol], 0) : 0;

      if (total === 0 && uPrice > 0) total = Math.round(qty * uPrice);
      if (uPrice === 0 && total > 0 && qty > 0) uPrice = Math.round(total / qty);

      const rawTypeStr = typeCol !== -1 ? String(r[typeCol] || '').toLowerCase() : '';
      const itemType: 'NORMAL' | 'STARRED' | 'INVOICE' =
        rawTypeStr.includes('ستاره') || code.includes('*') || desc.includes('ستاره‌دار')
          ? 'STARRED'
          : rawTypeStr.includes('فاکتور') || desc.includes('فاکتوری')
            ? 'INVOICE'
            : 'NORMAL';

      const indCoeff = coeffCol !== -1 ? parseNum(r[coeffCol], 1) : 1;

      // Match priceListId from project.priceLists
      const matchingPl = (project.priceLists || []).find(
        pl =>
          pl.discipline === disc ||
          detectDisciplineFromText(pl.title || '') === disc
      );

      result.push({
        id: `est_${projId}_${disc}_${result.length + 1}_${code.replace(/\W/g, '')}`,
        projectId: projId,
        priceListId: matchingPl?.id,
        discipline: disc,
        disciplineTitle: discTitle,
        code,
        itemCode: code,
        description: desc,
        unit,
        quantity: qty,
        unitPrice: uPrice,
        total,
        itemType,
        independentCoefficient: indCoeff,
        status: WorkflowStatus.APPROVED_BY_EMPLOYER,
        isFinalFrozen: true
      });
    }
  });

  if (result.length === 0) {
    throw new Error('هیچ ردیف برآورد معتبری در فایل اکسل یافت نشد.');
  }

  return result;
}

/**
 * Exports Standard PMBOK / CPM WBS Schedule to Excel (with Predecessors, Float, Critical Path, Financial & Physical Weights, Mapped BOQ Codes)
 */
export function exportStandardWbsScheduleToExcel(
  wbsList: CbsMappingItem[],
  project: Project,
  isSampleTemplate: boolean = false
): void {
  const wb = XLSX.utils.book_new();
  const startDate = project.startDate || '1403/01/15';
  const endDate = project.endDate || '1403/12/29';

  const sourceList: CbsMappingItem[] =
    wbsList.length > 0 && !isSampleTemplate
      ? calculateCpmNetwork(wbsList, startDate, endDate, false)
      : generateOperationalWbsSchedule([], project);

  const hierarchy = analyzeScheduleHierarchy(sourceList);

  const rows = sourceList.map((w, i) => {
    const h = hierarchy[i];
    const isMain = h ? h.isMainLevel : true;
    const lvl = h ? h.level : 1;
    return {
      'ردیف': i + 1,
      'کد WBS': w.cbsCode,
      'سطح WBS': isMain ? 'سطح ۱ (اصلی / خلاصه)' : `سطح ${lvl} (بسته کاری)`,
      'شرح فعالیت / بسته کاری (WBS Activity)': w.description || '',
      'رشته / دفترچه': w.disciplineTitle || 'ابنیه',
      'کدهای برآورد مرتبط (BOQ Link)': (w.mappedBoqCodes || []).join(', '),
      'پیش‌نیازها (FS/SS/FF + Lag)': w.predecessorCodes || '',
      'مدت (روز)': w.durationDays || 30,
      'تاریخ شروع مبنا (ES)': w.baselineStartDate || startDate,
      'تاریخ پایان مبنا (EF)': w.baselineEndDate || endDate,
      'شروع دیرترین (LS)': w.lateStartDate || w.baselineStartDate || startDate,
      'پایان دیرترین (LF)': w.lateFinishDate || w.baselineEndDate || endDate,
      'شناوری کل - Total Float (روز)': w.totalFloatDays ?? 0,
      'مسیر بحرانی (Critical Path)': w.isCriticalPath ? 'بله (بحرانی)' : 'خیر',
      'بودجه تخصیصی پایه - BAC (ریال)': Number(w.allocatedAmount || 0),
      'وزن مالی / ریالی (٪)': Number(w.financialWeightPercent ?? w.weightPercent ?? 0),
      'وزن فیزیکی / زمانی (٪)': Number(w.weightPercent || 0)
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 7 }, { wch: 14 }, { wch: 20 }, { wch: 46 }, { wch: 18 },
    { wch: 24 }, { wch: 22 }, { wch: 12 }, { wch: 16 }, { wch: 16 },
    { wch: 16 }, { wch: 16 }, { wch: 20 }, { wch: 18 }, { wch: 24 },
    { wch: 18 }, { wch: 18 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'برنامه_زمانبندی_CPM_WBS');

  const fileName = isSampleTemplate
    ? 'Standard_CPM_WBS_Schedule_Template.xlsx'
    : `CPM_WBS_Schedule_${project.contractNumber || 'Contract'}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

/**
 * Calculates Actual Progress of WBS Activities from Technical Office Metres & BOQ Estimates.
 * Supports:
 * 1. Explicit WBS tagging on Metre rows (`metre.wbsCode === act.code`)
 * 2. Mapped BOQ codes (`act.mappedBoqCodes`)
 * 3. Operational work-package classification or chapter fallback
 */
export function calculateWbsActualProgressFromMetres(
  activities: PlanningActivity[],
  estimates: EstimateItem[],
  metres: MetreRow[],
  projectId: string
): PlanningActivity[] {
  const safeActs = (Array.isArray(activities) ? activities : []).filter((a): a is PlanningActivity => Boolean(a && typeof a === 'object'));
  const pid = String(projectId || '').trim();
  const projEsts = (Array.isArray(estimates) ? estimates : [])
    .filter((e): e is EstimateItem => Boolean(e && typeof e === 'object') && String(e.projectId || '').trim() === pid);

  // Strictly gate Planning/WBS actual progress to Employer-approved / finalized minutes only
  // (exclude DRAFT, IN_REVIEW, APPROVED_INTERNAL, SENT_TO_CONSULTANT, APPROVED_BY_CONSULTANT, SENT_TO_EMPLOYER, REJECTED, archived, superseded)
  const minuteStatusById = new Map<string, { invalid: boolean }>();
  try {
    const rawMins = typeof localStorage !== 'undefined' ? localStorage.getItem('hamyar_minutes') : null;
    const parsedMins = rawMins ? JSON.parse(rawMins) : [];
    if (Array.isArray(parsedMins)) {
      parsedMins.forEach((min: any) => {
        if (!min || !min.id) return;
        const st = String(min.status || '').trim().toUpperCase();
        const isEmployerApproved =
          Boolean(min.isFinalFrozen) ||
          st === 'APPROVED_BY_EMPLOYER' ||
          st === 'APPROVED_FINAL' ||
          st === 'FINAL_APPROVED' ||
          st === 'APPROVED' ||
          st === 'تایید نهایی کارفرما' ||
          st === 'تایید نهایی' ||
          st === 'مصوب';
        const invalid = Boolean(min.isArchived || min.isSuperseded === true || !isEmployerApproved);
        minuteStatusById.set(String(min.id), { invalid });
      });
    }
  } catch {
    // ignore storage read error
  }

  let projCbsNodes: any[] = [];
  try {
    const rawNodes = typeof localStorage !== 'undefined' ? localStorage.getItem('hamyar_cbs_nodes') : null;
    const parsedNodes = rawNodes ? JSON.parse(rawNodes) : [];
    if (Array.isArray(parsedNodes)) {
      projCbsNodes = parsedNodes.filter(
        (n: any) => n && !n.isArchived && (!n.projectId || String(n.projectId).trim() === pid),
      );
    }
  } catch {
    // ignore storage read error
  }

  const cbsNodeById = new Map<string, any>();
  const cbsNodeByCode = new Map<string, any>();
  projCbsNodes.forEach((n: any) => {
    if (n.id) cbsNodeById.set(String(n.id), n);
    const norm = toEnglishDigits(String(n.code || '')).trim().toLowerCase();
    if (norm) cbsNodeByCode.set(norm, n);
  });

  const projMetres = (Array.isArray(metres) ? metres : []).filter((m): m is MetreRow => {
    if (!m || typeof m !== 'object') return false;
    if (String(m.projectId || '').trim() !== pid) return false;
    if (m.isArchived) return false;
    if (m.minuteId && minuteStatusById.get(String(m.minuteId))?.invalid) return false;
    return true;
  });

  if (projEsts.length === 0 && projMetres.length === 0) return safeActs;

  // Map each BOQ item code -> { estimatedAmount, executedAmount }
  const codeStats = new Map<string, { estAmt: number; execAmt: number; chapter: string; disc: string }>();
  // Track explicit WBS/CBS node progress and executed amounts directly from Metre rows
  const explicitWbsExecMap = new Map<string, number>();
  const explicitCbsPctMap = new Map<string, number>();
  const explicitCbsQtyMap = new Map<string, number>();
  const explicitCbsAmtMap = new Map<string, number>();

  projEsts.forEach(est => {
    const clean = toEnglishDigits(String(est.code || est.itemCode || '')).trim();
    if (!clean) return;
    const estAmt = Math.round(Number(est.quantity || 0) * Number(est.unitPrice || 0)) || Number(est.total || 0);
    const digits = clean.replace(/\D/g, '');
    const ch = digits.length >= 2 ? digits.slice(0, 2) : '01';
    const disc = est.discipline || 'CIVIL';
    const prev = codeStats.get(clean) || { estAmt: 0, execAmt: 0, chapter: ch, disc };
    prev.estAmt += estAmt;
    codeStats.set(clean, prev);
  });

  projMetres.forEach(m => {
    const clean = toEnglishDigits(String(m.itemCode || '')).trim();
    const normCodeLower = clean.toLowerCase();
    const cQty = m.contractorTotal !== undefined ? m.contractorTotal : m.partialTotal;
    const consQty = m.consultantTotal !== undefined ? m.consultantTotal : cQty;
    const empQty = m.employerTotal !== undefined ? m.employerTotal : consQty;
    const finalQty = Number(empQty ?? m.partialTotal ?? 0);

    const estMatch = clean
      ? projEsts.find(e => toEnglishDigits(String(e.code || '')).trim() === clean)
      : undefined;
    const matchedCbs =
      (m.cbsNodeId ? cbsNodeById.get(String(m.cbsNodeId)) : undefined) ||
      (normCodeLower ? cbsNodeByCode.get(normCodeLower) : undefined);

    const matchedCbsBudget = matchedCbs
      ? Number(matchedCbs.budget ?? matchedCbs.totalPrice ?? 0) ||
        (Number(matchedCbs.quantity || 0) * Number(matchedCbs.unitPrice || 0))
      : 0;

    const unitStr = String(m.unit || matchedCbs?.unit || '').trim();
    const isPctBasis =
      m.cbsEntryBasis === 'PERCENT' ||
      unitStr === 'درصد' ||
      unitStr === '%' ||
      unitStr === '٪';

    let uPrice = Number(m.unitPrice || estMatch?.unitPrice || 0);
    if (uPrice <= 0 && matchedCbs) {
      if (isPctBasis && matchedCbsBudget > 0) {
        uPrice = matchedCbsBudget / 100;
      } else if (Number(matchedCbs.unitPrice || 0) > 0) {
        uPrice = Number(matchedCbs.unitPrice);
      } else if (matchedCbsBudget > 0 && Number(matchedCbs.quantity || 0) > 0) {
        uPrice = matchedCbsBudget / Number(matchedCbs.quantity);
      }
    }

    const execAmt = isPctBasis && matchedCbsBudget > 0 && Number(m.unitPrice || 0) <= 0
      ? Math.round((finalQty / 100) * matchedCbsBudget)
      : Math.round(finalQty * uPrice);

    const cbsKeys = Array.from(
      new Set(
        [
          m.cbsNodeId ? String(m.cbsNodeId).trim().toLowerCase() : '',
          matchedCbs?.id ? String(matchedCbs.id).trim().toLowerCase() : '',
          normCodeLower,
          matchedCbs?.code ? toEnglishDigits(String(matchedCbs.code)).trim().toLowerCase() : '',
        ].filter(Boolean),
      ),
    );

    if (matchedCbs || m.cbsNodeId || m.cbsEntryBasis) {
      cbsKeys.forEach((ck) => {
        explicitCbsAmtMap.set(ck, (explicitCbsAmtMap.get(ck) || 0) + execAmt);
        if (isPctBasis) {
          explicitCbsPctMap.set(ck, (explicitCbsPctMap.get(ck) || 0) + finalQty);
          const targetQ = Number(matchedCbs?.quantity || 0);
          if (targetQ > 0) {
            explicitCbsQtyMap.set(ck, (explicitCbsQtyMap.get(ck) || 0) + (finalQty / 100) * targetQ);
          }
        } else {
          explicitCbsQtyMap.set(ck, (explicitCbsQtyMap.get(ck) || 0) + finalQty);
          const targetQ = Number(matchedCbs?.quantity || 0);
          if (targetQ > 0) {
            explicitCbsPctMap.set(ck, (explicitCbsPctMap.get(ck) || 0) + (finalQty / targetQ) * 100);
          }
        }
      });
    }

    const rawWbsCode = m.wbsCode !== undefined && m.wbsCode !== null ? String(m.wbsCode).trim() : '';
    if (rawWbsCode) {
      const cleanWbs = toEnglishDigits(rawWbsCode);
      explicitWbsExecMap.set(cleanWbs, (explicitWbsExecMap.get(cleanWbs) || 0) + execAmt);
    }

    if (!clean) return;
    const digits = clean.replace(/\D/g, '');
    const ch = digits.length >= 2 ? digits.slice(0, 2) : '01';
    const disc = m.discipline || estMatch?.discipline || 'CIVIL';

    const fallbackEstAmt = matchedCbsBudget > 0 ? matchedCbsBudget : uPrice * Math.max(1, finalQty);
    const prev = codeStats.get(clean) || { estAmt: fallbackEstAmt, execAmt: 0, chapter: ch, disc };
    prev.execAmt += execAmt;
    codeStats.set(clean, prev);
  });

  return safeActs.map(act => {
    if (String(act.projectId || '').trim() !== pid) return act;

    const cleanActCode = toEnglishDigits(String(act.code || '')).trim();
    const linkedContractCode = toEnglishDigits(String((act as any).linkedContractCode || '')).trim();
    const mapped = Array.isArray(act.mappedBoqCodes) ? act.mappedBoqCodes.filter(Boolean) : [];
    const normalizedMappedCodes = mapped
      .map((c) => toEnglishDigits(String(c)).trim().toLowerCase())
      .filter(Boolean);

    const actLookupKeys = Array.from(
      new Set(
        [
          act.cbsNodeId ? String(act.cbsNodeId).trim().toLowerCase() : '',
          linkedContractCode ? linkedContractCode.toLowerCase() : '',
          ...normalizedMappedCodes,
          act.id ? String(act.id).trim().toLowerCase() : '',
          cleanActCode.toLowerCase(),
        ].filter(Boolean),
      ),
    );

    // 0. Check direct CBS package linkage first (cbsNodeId / linkedContractCode / mappedBoqCodes / CBS code)
    let matchedCbsPct: number | undefined;
    let matchedCbsQty = 0;
    let matchedCbsExecAmt = 0;
    for (const ak of actLookupKeys) {
      const pVal = explicitCbsPctMap.get(ak);
      const qVal = explicitCbsQtyMap.get(ak);
      const aVal = explicitCbsAmtMap.get(ak);
      if (pVal !== undefined && pVal !== 0) {
        matchedCbsPct = matchedCbsPct !== undefined ? Math.max(matchedCbsPct, pVal) : pVal;
      }
      if (qVal !== undefined && qVal > matchedCbsQty) matchedCbsQty = qVal;
      if (aVal !== undefined && aVal > matchedCbsExecAmt) matchedCbsExecAmt = aVal;
    }

    const actCbsNode =
      (act.cbsNodeId ? cbsNodeById.get(String(act.cbsNodeId)) : undefined) ||
      (linkedContractCode ? cbsNodeByCode.get(linkedContractCode.toLowerCase()) : undefined) ||
      (normalizedMappedCodes.length === 1 ? cbsNodeByCode.get(normalizedMappedCodes[0]) : undefined) ||
      (cleanActCode ? cbsNodeByCode.get(cleanActCode.toLowerCase()) : undefined);
    const actBudget =
      Number(act.allocatedAmount || 0) ||
      Number(actCbsNode?.budget ?? actCbsNode?.totalPrice ?? 0) ||
      (Number(act.totalQuantity || actCbsNode?.quantity || 0) * Number(act.unitPrice || actCbsNode?.unitPrice || 0));

    if (matchedCbsPct !== undefined || matchedCbsExecAmt > 0 || matchedCbsQty > 0) {
      let cbsPct = 0;
      if (matchedCbsPct !== undefined && matchedCbsPct > 0) {
        cbsPct = matchedCbsPct;
      } else if (actBudget > 0 && matchedCbsExecAmt > 0) {
        cbsPct = (matchedCbsExecAmt / actBudget) * 100;
      } else if (Number(act.totalQuantity || 0) > 0 && matchedCbsQty > 0) {
        cbsPct = (matchedCbsQty / Number(act.totalQuantity)) * 100;
      }
      const clampedPct = Math.min(100, Math.max(0, Number(cbsPct.toFixed(2))));
      if (clampedPct > 0 || matchedCbsQty > 0) {
        const nextStatus: PlanningActivity['status'] =
          clampedPct >= 100
            ? 'COMPLETED'
            : clampedPct > 0
              ? clampedPct < (act.plannedProgress || 0) - 5
                ? 'DELAYED'
                : 'IN_PROGRESS'
              : act.status;
        return {
          ...act,
          actualProgress: clampedPct,
          executedQuantity: matchedCbsQty > 0 ? Math.round(matchedCbsQty * 1000) / 1000 : act.executedQuantity,
          status: nextStatus,
        };
      }
    }

    // For CBS-structured projects or explicitly CBS-linked activities with zero approved metres,
    // reset to 0% rather than leaking progress from unrelated packages via chapter-code guessing.
    const isCbsStructuredProject = projCbsNodes.length > 0;
    const hasExplicitCbsLink = Boolean(act.cbsNodeId || linkedContractCode || actCbsNode);
    if (isCbsStructuredProject && hasExplicitCbsLink) {
      return {
        ...act,
        actualProgress: 0,
        executedQuantity: 0,
        status: act.status === 'COMPLETED' ? 'NOT_STARTED' : act.status,
      };
    }

    let matchedEst = 0;
    let matchedExec = 0;

    // 1. Check explicit WBS tag on Metre rows first
    const explicitExec = explicitWbsExecMap.get(cleanActCode) || 0;

    // 2. Check mappedBoqCodes
    if (mapped.length > 0) {
      mapped.forEach(c => {
        const clean = toEnglishDigits(String(c)).trim();
        const st = codeStats.get(clean);
        if (st) {
          matchedEst += st.estAmt;
          matchedExec += st.execAmt;
        }
      });
      if (explicitExec > matchedExec) {
        matchedExec = explicitExec;
      }
    } else if (explicitExec > 0) {
      matchedExec = explicitExec;
      matchedEst = actBudget || explicitExec;
    } else if (!isCbsStructuredProject) {
      // 3. Fallback (Fehrast-Baha only): match by chapter code in act.code (e.g. "01.02" -> chapter "02")
      const parts = cleanActCode.split(/[.\-/_]+/);
      const candidateCh = parts[parts.length - 1].padStart(2, '0');
      codeStats.forEach((st, itemCode) => {
        if (itemCode === cleanActCode || st.chapter === candidateCh) {
          if (!act.discipline || act.discipline === st.disc) {
            matchedEst += st.estAmt;
            matchedExec += st.execAmt;
          }
        }
      });
    }

    if (matchedEst > 0) {
      const pct = Math.min(100, Math.max(0, Number(((matchedExec / matchedEst) * 100).toFixed(1))));
      const nextStatus: PlanningActivity['status'] =
        pct >= 100
          ? 'COMPLETED'
          : pct > 0
            ? pct < (act.plannedProgress || 0) - 5
              ? 'DELAYED'
              : 'IN_PROGRESS'
            : act.status;
      return {
        ...act,
        actualProgress: pct,
        status: nextStatus
      };
    }

    return act;
  });
}
