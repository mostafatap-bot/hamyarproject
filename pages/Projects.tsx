
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Plus, X, Trash2, Edit3, Building2, UserCircle, AlertTriangle, Upload, FileSpreadsheet,
  Loader2, Percent, Info, Users, Save, CheckCircle, Calendar, DollarSign, MapPin, 
  Layers, Globe, Clock, Sliders, FileText, Check, Activity, Paperclip, MessageSquare, 
  History, Settings, ShieldCheck, ChevronRight, Download, Network, Printer, Search, FolderKanban, Sparkles,
  Scale, TrendingUp, Award, BookOpen, Eye, Filter, RefreshCw, Briefcase, CheckCircle2, Lock,
  ArrowLeft, ArrowRight, Link2, MoreHorizontal, Archive, RotateCcw, ArrowUpDown
} from 'lucide-react';
import { MOCK_PROJECTS } from '../constants';
import { Project, PriceList, PriceListItem, GeneralCoefficient, ChapterCoefficient, ContractWarranty, ContractRevision, CbsMappingItem, EstimateItem, WorkflowStatus, PlanningActivity } from '../types';
import * as XLSX from 'xlsx';
import { SystemAdminService } from '../services/systemAdminService';
import { DatabaseBackupService } from '../services/databaseBackupService';
import { DocumentCascadeService } from '../services/documentCascadeService';
import { ModuleId, OrganizationType } from '../systemAdminTypes';
import { formatShamsiDate, calculateShamsiDayDiff, getTodayShamsi, calculateActivityPlannedProgress, addDaysToShamsiDate, parseShamsiDate, jalaliToDayNumber } from '../utils/dateUtils';
import { ShamsiDatePicker } from '../components/ShamsiDatePicker';
import { ContractWizardModal, WizardAdvancedExtras } from '../components/contracts/ContractWizardModal';
import {
  ContractSafeDeleteModal,
  normalizeContractVerificationToken,
} from '../components/contracts/ContractSafeDeleteModal';
import { ContractArchiveModal } from '../components/contracts/ContractArchiveModal';
import { ContractBackupImportModal } from '../components/contracts/ContractBackupImportModal';
import { AdminPasswordGateModal } from '../components/contracts/AdminPasswordGateModal';
import { ContractDatasheetPrintModal } from '../components/contracts/ContractDatasheetPrintModal';
import { ContractEditRequestModal } from '../components/contracts/ContractEditRequestModal';
import { ContractGovernancePanel } from '../components/contracts/ContractGovernancePanel';
import { Contract360Drawer } from '../components/contracts/Contract360Drawer';
import { MyContractRequestsPanel } from '../components/contracts/MyContractRequestsPanel';
import { ArchiveScopeType, ContractsPortfolioView } from '../components/contracts/ContractsPortfolioView';
import { ContractBackupService } from '../services/contractBackupService';
import { ContractGovernanceService } from '../services/contractGovernanceService';
import {
  checkAndNotifyExpiringWarranties,
  computeContractEvmSnapshot,
  computeContractLegalFinancials,
  computeGuaranteeAndRetentionStatus,
  ContractGuaranteeRetentionStatus,
  isRevisionApproved,
} from '../services/contractLegalMetricsService';
import {
  CbsContract,
  ContractChangeAuditRecord,
  ContractChangeRequest,
  ContractFieldDiff,
} from '../types';
import { syncProjectMappingToCbsNodes } from '../utils/cbsSync';
import { PlanningV2Store } from '../src/planning/v2';
import { buildContractDatasheetReportParts } from '../services/dccOriginPrintDispatcher';
import { escapeHtml, triggerSynchronousPortalPrint } from '../services/officialReportTemplate';
import {
  DISCIPLINE_META,
  DisciplineKey,
  detectDisciplineFromText,
  getDisciplineChapterTitle
} from '../src/utils/adjustmentDisciplineHelpers';
import {
  calculateCpmNetwork,
  generateStandardWbsFromBoq,
  generateOperationalWbsSchedule,
  exportUnitPriceBoqToExcel,
  parseUnitPriceBoqFromExcel,
  exportStandardWbsScheduleToExcel,
  getEstimateItemMultiplier,
  detectChapterCodeFromItemCode
} from '../src/utils/cpmAndBoqWbsEngine';

interface FixedCoefficientDescriptor {
  label: string;
  key: 'regional' | 'overhead' | 'contractor' | 'equipment' | 'others';
}

const FIXED_COEFFICIENT_DESCRIPTORS: FixedCoefficientDescriptor[] = [
  { label: 'ضریب منطقه‌ای', key: 'regional' },
  { label: 'ضریب بالاسری', key: 'overhead' },
  { label: 'ضریب پیمانکار', key: 'contractor' },
  { label: 'ضریب تجهیز کارگاه', key: 'equipment' },
  { label: 'سایر ضرایب', key: 'others' },
];

type PortfolioCurrency = 'ریال' | 'تومان';
type RiskFilterType = 'ALL' | 'WARRANTIES' | 'ARTICLE29' | 'WBS';
type ContractSortType = 'NEWEST' | 'BUDGET_DESC' | 'RISK_DESC' | 'SPI_ASC';

const normalizeCurrencyUnit = (raw?: string): PortfolioCurrency => {
  const s = String(raw || '').trim();
  return s.includes('ریال') ? 'ریال' : 'تومان';
};

const convertToPortfolioCurrency = (
  amount: number,
  fromCurrency: string | undefined,
  targetCurrency: PortfolioCurrency
): number => {
  const val = Number(amount || 0);
  if (!Number.isFinite(val) || val === 0) return 0;
  const src = normalizeCurrencyUnit(fromCurrency);
  if (src === targetCurrency) return val;
  return src === 'ریال' && targetCurrency === 'تومان'
    ? Math.round(val / 10)
    : Math.round(val * 10);
};

const getContractTypeLabel = (type?: string): string => {
  switch (type) {
    case 'CBS':
      return 'ساختار شکست (CBS)';
    case 'LUMP_SUM':
      return 'سرجمع (مقطوع)';
    case 'COST_PLUS':
      return 'مدیریت پیمان';
    default:
      return 'فهرست بهایی';
  }
};

const getContractStatusMeta = (status?: string): { label: string; dotClass: string; textClass: string } => {
  switch (status) {
    case 'REGISTERED':
      return { label: 'ثبت اولیه', dotClass: 'bg-sky-500', textClass: 'text-sky-700 dark:text-sky-400' };
    case 'ACTIVE':
      return { label: 'ابلاغ و فعال', dotClass: 'bg-emerald-500', textClass: 'text-emerald-700 dark:text-emerald-400' };
    case 'PENDING':
      return { label: 'تعلیق شده', dotClass: 'bg-amber-500', textClass: 'text-amber-700 dark:text-amber-400' };
    case 'COMPLETED':
      return { label: 'تحویل / تکمیل', dotClass: 'bg-violet-500', textClass: 'text-violet-700 dark:text-violet-400' };
    case 'ARCHIVED':
    default:
      return { label: 'بایگانی‌شده', dotClass: 'bg-stone-400', textClass: 'text-stone-500 dark:text-slate-400' };
  }
};

const DEPENDENCY_BUCKETS: { id: string; label: string; keys: string[] }[] = [
  {
    id: 'statements',
    label: 'صورت‌وضعیت‌ها، تعدیل و صورت‌مجالس',
    keys: ['hamyar_cbs_statements', 'hamyar_statements', 'hamyar_adjustments', 'hamyar_variations', 'hamyar_minutes', 'hamyar_metres'],
  },
  {
    id: 'daily',
    label: 'گزارش‌های روزانه و مجوزهای کارگاهی',
    keys: ['hamyar_daily_reports', 'hamyar_permits'],
  },
  {
    id: 'qc_hse',
    label: 'اسناد کنترل کیفیت (QC) و ایمنی (HSE)',
    keys: [
      'hamyar_qc_inspections', 'hamyar_qc_ncrs', 'hamyar_qc_lab_tests', 'hamyar_qc_checklists',
      'hamyar_hse_work_permits', 'hamyar_hse_incidents', 'hamyar_hse_environmental',
      'hamyar_hse_periodic_reports', 'hamyar_hse_plans', 'hamyar_hse_ncrs', 'hamyar_hse_certificates',
    ],
  },
  {
    id: 'materials',
    label: 'اسناد مصالح و انبار',
    keys: ['hamyar_mrs', 'hamyar_mivs', 'hamyar_mrvs', 'hamyar_stocktaking'],
  },
  {
    id: 'comms_dcc',
    label: 'مکاتبات، نقشه‌ها و کنترل مدارک (DCC)',
    keys: [
      'hamyar_official_letters', 'hamyar_communications_letters', 'hamyar_communications_meetings',
      'hamyar_meetings', 'hamyar_drawings', 'hamyar_dcc_documents', 'hamyar_dcc_custom_docs', 'hamyar_dcc_transmittals',
    ],
  },
  {
    id: 'claims_planning',
    label: 'گزارش‌های برنامه‌ریزی و ادعاها',
    keys: [
      'hamyar_planning_reports', 'hamyar_planning_delays', 'hamyar_periodic_plans',
      'hamyar_progress_trackings', 'hamyar_delay_claims', 'delay_claims_list',
      'hamyar_loss_claims', 'loss_claims_list',
    ],
  },
];

interface ProjectDependencySummary {
  totalRecords: number;
  hasExecutionRecords: boolean;
  breakdown: { id: string; label: string; count: number }[];
}

export interface WbsHierarchyNodeInfo {
  index: number;
  rawCode: string;
  normalizedSegments: string[];
  level: number;
  parentIndex: number;
  isMainLevel: boolean;
  childIndices: number[];
}

const toEnglishDigitsStr = (str: string): string =>
  String(str || '')
    .replace(/[۰-۹]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1776 + 48))
    .replace(/[٠-٩]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 1632 + 48));

const normalizeCodeSegment = (seg: string): string => {
  const clean = toEnglishDigitsStr(seg).trim().toLowerCase();
  if (!clean) return '';
  return clean.replace(/^0+(?=\d)/, '');
};

/**
 * Analyzes any WBS / CBS / Price-List schedule array to accurately identify:
 * - Level 1 (Main Levels / سطوح اصلی) vs Level 2+ (Sub-Levels / سطوح فرعی)
 * - Parent-child relationships across dotted codes (01, 01.01, 1.00, 1.01), dashed/slashed codes,
 *   and 2-digit chapter codes (01, 02) paired with 6-digit item codes (010101).
 */
const analyzeWbsHierarchy = <T extends { wbsCode?: string; cbsCode?: string; code?: string }>(items: T[]): WbsHierarchyNodeInfo[] => {
  if (!items || items.length === 0) return [];

  const rawCodes = items.map(it => toEnglishDigitsStr(String(it.wbsCode || it.cbsCode || it.code || '')).trim());

  // Check if list mixes short 1-2 digit numeric chapter codes (e.g. "01", "02") and 4+ digit item codes (e.g. "010101") without delimiters
  const shortChapterSet = new Set<string>();
  rawCodes.forEach(c => {
    if (/^\d{1,2}$/.test(c)) {
      shortChapterSet.add(normalizeCodeSegment(c));
    }
  });

  // First pass: split into raw segments
  const rawSegmentsList: string[][] = rawCodes.map((c, idx) => {
    if (!c) return [`row_${idx + 1}`];
    if (/[.\-/_]/.test(c)) {
      const parts = c.split(/[.\-/_]+/).map(s => s.trim()).filter(Boolean);
      return parts.length > 0 ? parts : [c];
    }
    // Check if 4+ digit numeric code starts with a 2-digit chapter that exists in shortChapterSet
    if (/^\d{4,8}\*?$/.test(c) && shortChapterSet.size > 0) {
      const chapPrefix = normalizeCodeSegment(c.slice(0, 2));
      if (shortChapterSet.has(chapPrefix)) {
        return [c.slice(0, 2), c.slice(2)];
      }
    }
    return [c];
  });

  // Handle "01.00" or "1.0" main-header convention:
  // If a code ends with ".00" or ".0" and the prefix without ".00" does not exist as a standalone single-segment code, treat it as the main header segment.
  const singleSegNormSet = new Set<string>();
  rawSegmentsList.forEach(parts => {
    if (parts.length === 1) {
      singleSegNormSet.add(normalizeCodeSegment(parts[0]));
    }
  });

  const normalizedSegmentsList: string[][] = rawSegmentsList.map(parts => {
    if (parts.length > 1 && /^0+$/.test(parts[parts.length - 1])) {
      const prefixNorm = parts.slice(0, -1).map(normalizeCodeSegment);
      if (prefixNorm.length === 1 && !singleSegNormSet.has(prefixNorm[0])) {
        return prefixNorm;
      }
    }
    return parts.map(normalizeCodeSegment);
  });

  // Map normalized segment path key -> first matching index
  const pathToIndexMap = new Map<string, number>();
  normalizedSegmentsList.forEach((segs, idx) => {
    const key = segs.join('.');
    if (key && !pathToIndexMap.has(key)) {
      pathToIndexMap.set(key, idx);
    }
  });

  const minSegLen = Math.min(...normalizedSegmentsList.map(s => Math.max(1, s.length)));

  const nodes: WbsHierarchyNodeInfo[] = normalizedSegmentsList.map((segs, idx) => {
    let parentIndex = -1;
    if (segs.length > 1) {
      for (let k = segs.length - 1; k >= 1; k--) {
        const prefixKey = segs.slice(0, k).join('.');
        const candidateIdx = pathToIndexMap.get(prefixKey);
        if (candidateIdx !== undefined && candidateIdx !== idx) {
          parentIndex = candidateIdx;
          break;
        }
      }
    }
    const level = Math.max(1, segs.length - minSegLen + 1);
    return {
      index: idx,
      rawCode: rawCodes[idx],
      normalizedSegments: segs,
      level,
      parentIndex,
      isMainLevel: level === 1 && parentIndex === -1,
      childIndices: []
    };
  });

  // Ensure if parentIndex !== -1, level is at least parent.level + 1 and isMainLevel is false
  nodes.forEach(n => {
    if (n.parentIndex !== -1 && nodes[n.parentIndex]) {
      n.level = Math.max(n.level, nodes[n.parentIndex].level + 1);
      n.isMainLevel = false;
      nodes[n.parentIndex].childIndices.push(n.index);
    }
  });

  // Safety fallback: if no node was marked isMainLevel (e.g. unusual numbering), mark all nodes with parentIndex === -1 as main level
  if (!nodes.some(n => n.isMainLevel)) {
    nodes.forEach(n => {
      if (n.parentIndex === -1) n.isMainLevel = true;
    });
  }

  return nodes;
};

/**
 * Distributes `targetTotal` (e.g. 100%) across `scores` proportionally while guaranteeing:
 * 1. NO item EVER receives 0% (strictly >= minFloor, e.g. 0.01% or 0.05%).
 * 2. The sum of returned weights equals `targetTotal` (to 2 decimal places).
 */
const distributeWeightsZeroSafe = (scores: number[], targetTotal: number): number[] => {
  const n = scores.length;
  if (n === 0) return [];
  const safeTarget = Math.max(0.01, Number(targetTotal.toFixed(2)));
  if (n === 1) return [safeTarget];

  // Ensure every score is strictly positive (> 0) so no row ever gets 0%
  const positiveScores = scores.filter(s => Number.isFinite(s) && s > 0);
  let cleanScores: number[];
  if (positiveScores.length === 0) {
    cleanScores = scores.map(() => 1);
  } else {
    const minPos = Math.min(...positiveScores);
    const sumPos = positiveScores.reduce((a, b) => a + b, 0);
    // Fallback for 0-score rows: give them a sensible positive baseline so they never become 0%
    const fallbackScore = Math.max(minPos * 0.5, sumPos / (n * 15), 0.01);
    cleanScores = scores.map(s => (Number.isFinite(s) && s > 0 ? s : fallbackScore));
  }

  const totalScore = cleanScores.reduce((a, b) => a + b, 0);
  // Determine minimum allowed floor per item so sum of floors <= safeTarget
  const minFloor = safeTarget >= n * 0.05 ? 0.05 : safeTarget >= n * 0.01 ? 0.01 : Number(Math.max(0.001, safeTarget / (n * 2)).toFixed(3));

  const weights = cleanScores.map(s => {
    const raw = (s / totalScore) * safeTarget;
    return Math.max(minFloor, Math.round(raw * 100) / 100);
  });

  // Reconcile rounding difference so sum(weights) === safeTarget without dropping any item to 0
  if (safeTarget >= n * minFloor) {
    const currentSum = Math.round(weights.reduce((a, b) => a + b, 0) * 100) / 100;
    let diff = Math.round((safeTarget - currentSum) * 100) / 100;

    if (Math.abs(diff) >= 0.01) {
      if (diff > 0) {
        // Add positive remainder to the largest weight item
        let maxIdx = 0;
        for (let i = 1; i < n; i++) {
          if (weights[i] > weights[maxIdx]) maxIdx = i;
        }
        weights[maxIdx] = Number((weights[maxIdx] + diff).toFixed(2));
      } else {
        // Subtract negative excess from largest items while keeping every item >= minFloor
        let excess = Math.round(Math.abs(diff) * 100); // in cents (0.01 units)
        const order = weights
          .map((w, idx) => ({ w, idx }))
          .sort((a, b) => b.w - a.w)
          .map(x => x.idx);

        for (const idx of order) {
          if (excess <= 0) break;
          const maxReducibleCents = Math.floor(Math.round((weights[idx] - minFloor) * 100));
          if (maxReducibleCents > 0) {
            const takeCents = Math.min(excess, maxReducibleCents);
            weights[idx] = Number((weights[idx] - takeCents / 100).toFixed(2));
            excess -= takeCents;
          }
        }
      }
    }
  }

  return weights;
};

/**
 * Sums physical weight percentages ONLY across Main Levels (سطوح اصلی)
 * so sub-levels (سطوح فرعی) are never double-counted.
 */
const calculateWbsMainWeightsSum = <T extends { cbsCode?: string; code?: string; weightPercent?: number }>(items: T[]): number => {
  if (!items || items.length === 0) return 0;
  const nodes = analyzeWbsHierarchy(items);
  const sum = nodes
    .filter(n => n.isMainLevel)
    .reduce((acc, n) => acc + (Number(items[n.index]?.weightPercent) || 0), 0);
  return Math.round(sum * 100) / 100;
};

/**
 * Sums budget/allocated amounts ONLY across Main Levels (سطوح اصلی).
 * If a main-level row has 0 direct budget, rolls up its sub-levels' budgets automatically.
 */
const calculateWbsMainBudgetSum = <T extends { cbsCode?: string; code?: string; allocatedAmount?: number; price?: number; quantity?: number; unitPrice?: number }>(items: T[]): number => {
  if (!items || items.length === 0) return 0;
  const nodes = analyzeWbsHierarchy(items);

  const getDirectAmt = (idx: number): number => {
    const it = items[idx];
    if (!it) return 0;
    const direct = Number(it.allocatedAmount ?? it.price ?? 0);
    if (direct > 0) return direct;
    const qty = Number(it.quantity ?? 0);
    const up = Number(it.unitPrice ?? 0);
    return qty > 0 && up > 0 ? qty * up : 0;
  };

  const getEffectiveNodeAmt = (idx: number): number => {
    const direct = getDirectAmt(idx);
    if (direct > 0) return direct;
    const children = nodes[idx]?.childIndices || [];
    if (children.length === 0) return 0;
    return children.reduce((s, cIdx) => s + getEffectiveNodeAmt(cIdx), 0);
  };

  return nodes
    .filter(n => n.isMainLevel)
    .reduce((acc, n) => acc + getEffectiveNodeAmt(n.index), 0);
};

/**
 * Normalizes a WBS / CBS schedule array (`CbsMappingItem[]`) or PriceList items (`PriceListItem[]`):
 * - Main Levels (سطوح اصلی) normalize to exact 100.00%
 * - Sub-Levels (سطوح فرعی) normalize proportionally under their parent's weight (or level)
 * - Strictly guarantees NO row ever receives 0%
 */
const normalizeHierarchicalItems = <T extends { cbsCode?: string; code?: string; weightPercent?: number; allocatedAmount?: number; price?: number; quantity?: number; unitPrice?: number }>(
  items: T[]
): T[] => {
  if (!items || items.length === 0) return [];
  const cloned = items.map(it => ({ ...it }));
  const nodes = analyzeWbsHierarchy(cloned);

  const getDirectAmt = (idx: number): number => {
    const it = cloned[idx];
    const direct = Number(it.allocatedAmount ?? it.price ?? 0);
    if (direct > 0) return direct;
    const qty = Number(it.quantity ?? 0);
    const up = Number(it.unitPrice ?? 0);
    return qty > 0 && up > 0 ? qty * up : 0;
  };

  const getEffectiveAmt = (idx: number): number => {
    const direct = getDirectAmt(idx);
    if (direct > 0) return direct;
    const children = nodes[idx]?.childIndices || [];
    if (children.length === 0) return 0;
    return children.reduce((s, cIdx) => s + getEffectiveAmt(cIdx), 0);
  };

  const getEffectiveWeight = (idx: number): number => {
    const direct = Number(cloned[idx]?.weightPercent || 0);
    if (direct > 0) return direct;
    const children = nodes[idx]?.childIndices || [];
    if (children.length === 0) return 0;
    return children.reduce((s, cIdx) => s + getEffectiveWeight(cIdx), 0);
  };

  const computeGroupScores = (indices: number[]): number[] => {
    const amts = indices.map(i => getEffectiveAmt(i));
    const weights = indices.map(i => getEffectiveWeight(i));
    const allHaveAmt = amts.every(a => a > 0);
    const anyHasAmt = amts.some(a => a > 0);
    const anyHasWeight = weights.some(w => w > 0);

    if (allHaveAmt) {
      return amts;
    }
    if (anyHasWeight && !anyHasAmt) {
      return weights;
    }
    if (anyHasWeight && anyHasAmt) {
      // Hybrid case: some rows have amount=0 & weight>0, others have amount>0
      const totalPosAmt = amts.reduce((a, b) => a + b, 0) || 1;
      const avgWeight = 100 / Math.max(1, indices.length);
      return indices.map((_, k) => {
        if (amts[k] > 0 && weights[k] <= 0) return (amts[k] / totalPosAmt) * 100;
        if (weights[k] > 0) return weights[k];
        if (amts[k] > 0) return (amts[k] / totalPosAmt) * 100;
        return avgWeight;
      });
    }
    return amts;
  };

  // 1. Normalize Main Levels (سطوح اصلی) to exact 100%
  const mainIndices = nodes.filter(n => n.isMainLevel).map(n => n.index);
  const mainScores = computeGroupScores(mainIndices);
  const mainNormalizedWeights = distributeWeightsZeroSafe(mainScores, 100);
  mainIndices.forEach((mIdx, k) => {
    cloned[mIdx].weightPercent = mainNormalizedWeights[k];
  });

  // 2. Normalize Sub-Levels (سطوح فرعی) level by level so children sum to their parent's weight (and never 0%)
  const maxLevel = Math.max(...nodes.map(n => n.level));
  for (let lvl = 2; lvl <= maxLevel; lvl++) {
    const levelNodes = nodes.filter(n => !n.isMainLevel && n.level === lvl);
    if (levelNodes.length === 0) continue;

    // Group by parentIndex (or -1 for orphan sub-levels)
    const byParent = new Map<number, number[]>();
    levelNodes.forEach(n => {
      const listForP = byParent.get(n.parentIndex) || [];
      listForP.push(n.index);
      byParent.set(n.parentIndex, listForP);
    });

    byParent.forEach((childIdxList, pIdx) => {
      const targetSum = pIdx !== -1 && cloned[pIdx]
        ? Math.max(childIdxList.length * 0.01, Number(cloned[pIdx].weightPercent || 0))
        : Math.min(100, Math.max(childIdxList.length * 1, childIdxList.reduce((s, idx) => s + (Number(cloned[idx].weightPercent) || 5), 0)));
      const childScores = computeGroupScores(childIdxList);
      const childWeights = distributeWeightsZeroSafe(childScores, targetSum);
      childIdxList.forEach((cIdx, k) => {
        cloned[cIdx].weightPercent = childWeights[k];
      });
    });
  }

  return cloned;
};

const calculateCbsRootWeightsSum = (items: PriceListItem[]): number => calculateWbsMainWeightsSum(items);

const calculateCbsRootBudgetSum = (items: PriceListItem[]): number => calculateWbsMainBudgetSum(items);

const inferRowItemType = (code?: string, desc?: string, rawType?: string): 'NORMAL' | 'STARRED' | 'INVOICE' => {
  const t = String(rawType || '').trim().toLowerCase();
  if (t.includes('ستاره') || t.includes('starred') || t === '*' || t === 'star') return 'STARRED';
  if (t.includes('فاکتور') || t.includes('invoice') || t.includes('fact')) return 'INVOICE';
  if (t === 'normal' || t.includes('پایه') || t.includes('معمولی')) return 'NORMAL';

  const c = String(code || '').trim().toLowerCase();
  const d = String(desc || '').trim().toLowerCase();
  if (c.includes('*') || c.includes('ستاره') || d.includes('ستاره دار') || d.includes('ستاره‌دار')) return 'STARRED';
  if (c.startsWith('ف') || c.startsWith('f-') || c.startsWith('f_') || d.includes('فاکتوری') || d.includes('طبق فاکتور')) return 'INVOICE';
  return 'NORMAL';
};

const inferRowCostCategory = (code?: string, desc?: string, rawCat?: string): string => {
  const cat = String(rawCat || '').trim();
  if (cat) return cat;
  const d = String(desc || '').toLowerCase();
  const c = String(code || '').trim();
  if (d.includes('تجهیز کارگاه') || d.includes('برچیدن') || c.startsWith('28')) return 'عمومی و تجهیز کارگاه';
  if (d.includes('برق') || d.includes('کابل') || d.includes('تابلو') || d.includes('روشنایی') || d.includes('ارتینگ') || d.includes('ابزاردقیق')) return 'تاسیسات برقی و ابزاردقیق';
  if (d.includes('لوله') || d.includes('پمپ') || d.includes('مکانیک') || d.includes('شیرآلات') || d.includes('تهویه') || d.includes('کانال') || d.includes('پایپینگ')) return 'تاسیسات مکانیکی و پایپینگ';
  if (d.includes('خرید') || d.includes('تامین') || d.includes('فاکتور') || d.includes('دستگاه')) return 'تامین تجهیزات و مصالح';
  if (d.includes('اسکلت') || d.includes('فولاد') || d.includes('فلزی') || d.includes('آرماتور') || d.includes('بتن') || d.includes('قالب')) return 'سازه و اسکلت';
  if (d.includes('خاک') || d.includes('پی‌کنی') || d.includes('گود') || d.includes('تخریب') || d.includes('آسفالت') || d.includes('راه')) return 'عملیات خاکی و زیرسازی';
  return 'ابنیه و سیویل';
};

export default function Projects() {
  const [projects, setProjects] = useState<Project[]>(() => {
    try {
      const saved = localStorage.getItem('hamyar_projects');
      if (saved) {
        const loaded = JSON.parse(saved);
        if (Array.isArray(loaded)) {
          const cleaned = loaded.filter((p: any) => p.id !== '2' && !String(p.title || '').includes('تصفیه‌خانه مرکزی') && !String(p.title || '').includes('تسویه خانه مرکزی') && !String(p.title || '').includes('نیایش'));
          if (cleaned.length !== loaded.length) {
            localStorage.setItem('hamyar_projects', JSON.stringify(cleaned));
          }
          return cleaned;
        }
      }
      if (localStorage.getItem('system_admin_seed_initialized_v7') === 'true' || localStorage.getItem('hamyar_purge_non_hr_data_v1') === 'true') {
        return [];
      }
    } catch(e) {}
    return MOCK_PROJECTS;
  });

  const [isModalOpen, setIsModalOpen] = useState(false);
  const currentUser = useMemo(() => SystemAdminService.getCurrentUser(), []);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<string | null>(null);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [cbsUploadSuccessMsg, setCbsUploadSuccessMsg] = useState<string | null>(null);
  const [wbsUploadSuccessMsg, setWbsUploadSuccessMsg] = useState<string | null>(null);
  const [isClearWbsModalOpen, setIsClearWbsModalOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wbsFileInputRef = useRef<HTMLInputElement>(null);
  const [activeModalTab, setActiveModalTab] = useState<string>('info');
  const [isSmartWizardOpen, setIsSmartWizardOpen] = useState<boolean>(false);
  const [canCreate, setCanCreate] = useState(false);
  const [canAssignProjectOrgs, setCanAssignProjectOrgs] = useState(false);
  const [orgAssignModalProject, setOrgAssignModalProject] = useState<Project | null>(null);
  const [orgAssignForm, setOrgAssignForm] = useState<{
    employerOrgId: string;
    consultantOrgId: string;
    contractorOrgId: string;
  }>({ employerOrgId: '', consultantOrgId: '', contractorOrgId: '' });
  const [orgAssignSuccessToast, setOrgAssignSuccessToast] = useState<string | null>(null);
  const [plTitleInput, setPlTitleInput] = useState('');
  const [plYearInput, setPlYearInput] = useState('1403');

  // Estimate upload states & refs
  const estimateFileInputRef = useRef<HTMLInputElement>(null);
  const [estimateUploadSuccessMsg, setEstimateUploadSuccessMsg] = useState<string | null>(null);
  const [isUploadingEstimate, setIsUploadingEstimate] = useState(false);
  const [estimateTitleInput, setEstimateTitleInput] = useState('');
  const [estimateYearInput, setEstimateYearInput] = useState('1403');
  const [uploadedEstimateItems, setUploadedEstimateItems] = useState<EstimateItem[]>([]);

  // Interactive BOQ-to-WBS Mapping Modal State
  const [mappingModalWbsIdx, setMappingModalWbsIdx] = useState<number | null>(null);
  const [mappingModalSearch, setMappingModalSearch] = useState<string>('');
  const [mappingModalDiscFilter, setMappingModalDiscFilter] = useState<'ALL' | DisciplineKey>('ALL');
  const [mappingModalTypeFilter, setMappingModalTypeFilter] = useState<'ALL' | 'NORMAL' | 'STARRED' | 'INVOICE'>('ALL');
  const [unitPriceWizardStep, setUnitPriceWizardStep] = useState<1 | 2 | 3 | 4>(1);

  // Interactive CBS inputs state
  const [newArea, setNewArea] = useState('');
  const [newZone, setNewZone] = useState('');
  const [newFacility, setNewFacility] = useState('');
  const [newDiscipline, setNewDiscipline] = useState('');
  const [newSystem, setNewSystem] = useState('');
  const [newSubsystem, setNewSubsystem] = useState('');
  const [newProjectCode, setNewProjectCode] = useState('');
  const [newCostCenter, setNewCostCenter] = useState('');
  const [newNote, setNewNote] = useState('');

  useEffect(() => {
    const user = SystemAdminService.getCurrentUser();
    if (user) {
      const canAssign = SystemAdminService.canUserAssignProjectOrganizations(user);
      const hasPermCreate = SystemAdminService.checkPermission(user.id, ModuleId.PROJECT_DEFINITION, 'create');
      setCanAssignProjectOrgs(canAssign);
      // Two-Tier Governance: Only SYSTEM_ADMIN and Employer Project Manager (مدیر پروژه کارفرما) can register/delete contracts and assign participating organizations
      setCanCreate(user.role === 'SYSTEM_ADMIN' || (canAssign && hasPermCreate));
    }
  }, []);

  const handleOpenOrgAssignModal = (proj: Project) => {
    const resolved = SystemAdminService.resolveProjectParticipatingOrgs(proj);
    setOrgAssignModalProject(proj);
    setOrgAssignForm({
      employerOrgId: resolved.employerOrg?.id || proj.employerOrgId || '',
      consultantOrgId: resolved.consultantOrg?.id || proj.consultantOrgId || '',
      contractorOrgId: resolved.contractorOrg?.id || proj.contractorOrgId || '',
    });
  };

  const handleSaveOrgAssignments = (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgAssignModalProject) return;

    const isAdminActor = DocumentCascadeService.isSystemAdminUser(currentUser);
    const canAssignOrgs = SystemAdminService.canUserAssignProjectOrganizations(currentUser);
    const isPendingDraft =
      orgAssignModalProject.approvalStatus === 'PENDING_APPROVAL' ||
      orgAssignModalProject.approvalStatus === 'REJECTED';
    const isOwnedDraft =
      isPendingDraft &&
      canAssignOrgs &&
      (String(orgAssignModalProject.employerOrgId || '').trim() === String(currentUser?.orgId || '').trim() ||
        String(orgAssignModalProject.createdByOrgId || '').trim() === String(currentUser?.orgId || '').trim() ||
        String(orgAssignModalProject.createdByUsername || '').trim().toLowerCase() ===
          String(currentUser?.username || '').trim().toLowerCase());

    if (!isAdminActor && !isOwnedDraft) {
      showToast(
        'تغییر سازمان‌های طرف قرارداد برای پیمان‌های ابلاغ‌شده فقط توسط مدیر کل سیستم (یا از طریق ثبت درخواست ویرایش پیمان) امکان‌پذیر است.',
        'error'
      );
      setOrgAssignModalProject(null);
      return;
    }

    const allOrgs = SystemAdminService.getOrganizations();
    const empOrg = allOrgs.find(o => o.id === orgAssignForm.employerOrgId);
    const conOrg = allOrgs.find(o => o.id === orgAssignForm.consultantOrgId);
    const ctrOrg = allOrgs.find(o => o.id === orgAssignForm.contractorOrgId);

    SystemAdminService.syncProjectParticipatingOrgs(orgAssignModalProject.id, {
      employerOrgId: orgAssignForm.employerOrgId,
      consultantOrgId: orgAssignForm.consultantOrgId,
      contractorOrgId: orgAssignForm.contractorOrgId,
      employerName: empOrg?.name || orgAssignModalProject.employerName,
      consultantName: conOrg?.name || orgAssignModalProject.consultantName,
      contractorName: ctrOrg?.name || orgAssignModalProject.contractorName,
      removeUnselected: true,
    });

    const updatedList = projects.map(p =>
      p.id === orgAssignModalProject.id
        ? {
            ...p,
            employerOrgId: orgAssignForm.employerOrgId,
            consultantOrgId: orgAssignForm.consultantOrgId,
            contractorOrgId: orgAssignForm.contractorOrgId,
            employerName: empOrg?.name || p.employerName,
            consultantName: conOrg?.name || p.consultantName,
            contractorName: ctrOrg?.name || p.contractorName,
            updatedAt: Date.now(),
          }
        : p
    );
    setProjects(updatedList);
    localStorage.setItem('hamyar_projects', JSON.stringify(updatedList));

    // Synchronize updated organization bindings into hamyar_cbs_contracts as well
    try {
      const rawCbs = localStorage.getItem('hamyar_cbs_contracts');
      if (rawCbs) {
        const parsedCbs = JSON.parse(rawCbs);
        if (Array.isArray(parsedCbs)) {
          let cbsChanged = false;
          const nextCbs = parsedCbs.map((c: any) => {
            if (String(c?.projectId || '').trim() !== String(orgAssignModalProject.id).trim()) return c;
            cbsChanged = true;
            return {
              ...c,
              employerOrgId: orgAssignForm.employerOrgId,
              consultantOrgId: orgAssignForm.consultantOrgId,
              contractorOrgId: orgAssignForm.contractorOrgId,
              employerName: empOrg?.name || c.employerName,
              consultantName: conOrg?.name || c.consultantName,
              contractorName: ctrOrg?.name || c.contractorName,
              updatedAt: Date.now(),
            };
          });
          if (cbsChanged) {
            localStorage.setItem('hamyar_cbs_contracts', JSON.stringify(nextCbs));
            window.dispatchEvent(new CustomEvent('cbs-contracts-updated', { detail: { projectId: orgAssignModalProject.id } }));
          }
        }
      }
    } catch (err) {
      console.error('Error syncing org assignments to hamyar_cbs_contracts:', err);
    }

    window.dispatchEvent(new Event('projects-updated'));
    window.dispatchEvent(new Event('storage'));
    void DatabaseBackupService.flushPendingSync([
      'hamyar_projects',
      'hamyar_cbs_contracts',
      'system_admin_projects',
      'system_admin_access',
      'system_admin_organizations',
      'system_admin_users',
      'hamyar_hr_personnel',
    ]);
    setOrgAssignModalProject(null);
    setOrgAssignSuccessToast(
      `سازمان‌های طرف قرارداد و دسترسی مدیران پروژه برای پیمان «${orgAssignModalProject.title}» با موفقیت ثبت و همگام‌سازی شد.`
    );
    setTimeout(() => setOrgAssignSuccessToast(null), 4500);
  };
  
  const initialFormState: Project = {
    id: '',
    title: '',
    contractNumber: '',
    startDate: '',
    endDate: '',
    siteDeliveryDate: '',
    contractType: 'فهرست بهایی',
    priceLists: [],
    employerName: '',
    consultantName: '',
    contractorName: '',
    initialBudget: 0,
    baseBudget: 0,
    status: 'REGISTERED',
    resources: [],
    coefficients: { regional: 1, overhead: 1.3, contractor: 1, equipment: 1, others: 1, generalCoefficients: [], chapterCoefficients: [] },
    allowConsultantEmployerCreation: false,

    // CBS Specific defaults
    projectType: 'EPC',
    location: '',
    calendar: 'تقویم کارگاهی (۶ روزه - ۴۴ ساعت در هفته)',
    currency: 'ریال',
    uom: 'مترمکعب',
    language: 'فارسی',
    timezone: 'UTC+03:30 (Tehran)',
    areas: [],
    zones: [],
    facilities: [],
    disciplines: [],
    systems: [],
    subsystems: [],
    projectCodes: [],
    costCenters: [],
    notesList: [],
    attachmentsList: [],
    revisionHistoryList: [
      { id: 'rev_1', version: 'V1.0', author: 'مدیر پروژه', changes: 'تعریف و راه‌اندازی اولیه پروژه', date: getTodayShamsi() }
    ],
    auditLogsList: [
      { id: 'log_1', user: 'مدیر پروژه', action: 'CREATE_PROJECT', details: 'اطلاعات اولیه پروژه و ساختار شکست هزینه پایه‌ریزی شد.', date: getTodayShamsi() }
    ],
    lumpSumTerms: {
      variationValuationBasis: 'CONTRACT_BREAKDOWN',
      variationReferencePriceList: 'فهرست بهای واحد پایه سال ۱۴۰۳',
      variationPlusMinusPercent: 0,
      maxVariationCeilingPercent: 10,
      adjustmentType: 'FIXED_NO_ADJUSTMENT',
      milestonePaymentPolicy: 'پرداخت‌ها صرفاً بر اساس تحقق درصد پیشرفت فیزیکی بسته‌های کاری (WBS) و تأیید مراحل تحویل (Milestones) توسط دستگاه نظارت انجام می‌گردد.'
    },
    costPlusTerms: {
      feeModel: 'FLAT_PERCENT',
      baseManagementFeePercent: 12,
      materialsFeePercent: 8,
      laborSubcontractorFeePercent: 15,
      machineryEquipmentFeePercent: 10,
      fixedMonthlyFeeAmount: 0,
      revolvingFundAmount: 0,
      revolvingFundReplenishPercent: 70,
      reimbursableCostsPolicy: 'خرید مصالح و تجهیزات به نام کارفرما، دستمزد مستقیم اکیپ‌های اجرایی، پیمانکاران جزء تأییدشده، کرایه ماشین‌آلات و تجهیز کارگاه طبق فاکتور و اسناد مثبته.',
      nonReimbursableCostsPolicy: 'هزینه‌های بالاسری دفتر مرکزی پیمانکار، حقوق مدیران ستادی، مالیات تکلیفی حق‌الزحمه مدیریت و جرایم ناشی از قصور پیمانکار.'
    },
    unitPriceTerms: {
      unbudgetedBasePriceListPolicy: 'REQUIRE_VARIATION_APPROVAL',
      applyContractCoefficientsToUnbudgetedBaseItems: true,
    },
    defaultSettings: {
      allowOverBudget: false,
      requireWorkflowApproval: true,
      autoLockFrozenItems: true,
      notifyOnStatusChange: true
    }
  };

  const [formData, setFormData] = useState<Project>(initialFormState);

  // Unified Contract warranties and revisions forms state
  const [isAddWarrantyOpen, setIsAddWarrantyOpen] = useState(false);
  const [warrantyForm, setWarrantyForm] = useState<Partial<ContractWarranty>>({
    type: 'PERFORMANCE_BOND',
    issuerBank: '',
    referenceNumber: '',
    amount: 0,
    issueDate: '',
    expiryDate: '',
    status: 'ACTIVE',
    description: ''
  });

  const [isAddRevisionOpen, setIsAddRevisionOpen] = useState(false);
  const [revisionForm, setRevisionForm] = useState<Partial<ContractRevision>>({
    version: '',
    type: 'AMENDMENT',
    date: '',
    approvedDate: '',
    changesDescription: '',
    amountDifference: 0,
    durationDifference: 0,
    status: 'APPROVED',
    orderNumber: '',
    clauseRef: 'ماده ۲۹ شرایط عمومی پیمان'
  });

  // Editing state for Warranty & Revision
  const [editingWarranty, setEditingWarranty] = useState<ContractWarranty | null>(null);
  const [editingRevision, setEditingRevision] = useState<ContractRevision | null>(null);

  // Main Page View Mode & Filters
  const [mainViewTab, setMainViewTab] = useState<'registry' | 'dashboard' | 'governance' | 'my_requests'>('registry');
  const [archiveScope, setArchiveScope] = useState<ArchiveScopeType>('ACTIVE');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterContractType, setFilterContractType] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [riskFilter, setRiskFilter] = useState<RiskFilterType>('ALL');
  const [sortBy, setSortBy] = useState<ContractSortType>('NEWEST');
  const [portfolioCurrency, setPortfolioCurrency] = useState<PortfolioCurrency>(() => {
    const rialCount = projects.filter(p => normalizeCurrencyUnit(p.currency) === 'ریال').length;
    const tomanCount = projects.length - rialCount;
    return rialCount >= tomanCount ? 'ریال' : 'تومان';
  });
  const [archiveModalProject, setArchiveModalProject] = useState<Project | null>(null);
  const [drawer360ProjectId, setDrawer360ProjectId] = useState<string | null>(null);
  const [isBackupImportModalOpen, setIsBackupImportModalOpen] = useState<boolean>(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState<string>('');
  const [storageTick, setStorageTick] = useState<number>(0);
  const [actionToast, setActionToast] = useState<{ text: string; tone: 'success' | 'warning' | 'error' } | null>(null);

  // Governance & Security States (Approvals, Change Requests, Audit Logs, Admin Password Gate)
  const [changeRequests, setChangeRequests] = useState<ContractChangeRequest[]>(() =>
    ContractGovernanceService.getChangeRequests()
  );
  const [auditRecords, setAuditRecords] = useState<ContractChangeAuditRecord[]>(() =>
    ContractGovernanceService.getAuditRecords()
  );
  const [adminPasswordGate, setAdminPasswordGate] = useState<{
    title: string;
    description: string;
    actionLabel: string;
    actionContext: string;
    tone?: 'danger' | 'warning' | 'primary';
    onVerified: () => void | Promise<void>;
  } | null>(null);
  const [pendingEditRequestDraft, setPendingEditRequestDraft] = useState<{
    liveProject: Project;
    proposedProject: Project;
    diffs: ContractFieldDiff[];
    syncPayload: NonNullable<ContractChangeRequest['proposedSyncPayload']>;
  } | null>(null);

  useEffect(() => {
    const refreshGovernance = () => {
      setChangeRequests(ContractGovernanceService.getChangeRequests());
      setAuditRecords(ContractGovernanceService.getAuditRecords());
    };
    window.addEventListener('contract-governance-updated', refreshGovernance);
    window.addEventListener('storage', refreshGovernance);
    return () => {
      window.removeEventListener('contract-governance-updated', refreshGovernance);
      window.removeEventListener('storage', refreshGovernance);
    };
  }, []);

  const showToast = (text: string, tone: 'success' | 'warning' | 'error' = 'success') => {
    setActionToast({ text, tone });
    window.setTimeout(() => {
      setActionToast(prev => (prev?.text === text ? null : prev));
    }, 4500);
  };

  // File Upload State
  const [attachmentPurpose, setAttachmentPurpose] = useState('');
  const [attachmentCategory, setAttachmentCategory] = useState<string>('AGREEMENT');
  const attachmentFileInputRef = useRef<HTMLInputElement>(null);

  // Audit & Tab Search/Filter States
  const [auditSearchQuery, setAuditSearchQuery] = useState('');
  const [auditUserFilter, setAuditUserFilter] = useState('ALL');
  const [expandedPlId, setExpandedPlId] = useState<string | null>(null);
  const [datasheetPreviewProject, setDatasheetPreviewProject] = useState<Project | null>(null);
  const [wbsSearchQuery, setWbsSearchQuery] = useState('');
  const [structureSearchQuery, setStructureSearchQuery] = useState('');
  const [estimateSearchQuery, setEstimateSearchQuery] = useState('');
  const [estimateTypeFilter, setEstimateTypeFilter] = useState<'ALL' | 'NORMAL' | 'STARRED' | 'INVOICE'>('ALL');
  const [unifiedViewMode, setUnifiedViewMode] = useState<'ALL' | 'BOQ_CBS' | 'WBS_GANTT'>('BOQ_CBS');
  const [wbsLevelFilter, setWbsLevelFilter] = useState<'ALL' | 'MAIN' | 'SUB'>('ALL');
  const [wbsPage, setWbsPage] = useState<number>(1);
  const [structurePage, setStructurePage] = useState<number>(1);
  const [boqDisciplineFilter, setBoqDisciplineFilter] = useState<'ALL' | DisciplineKey>('ALL');
  const [boqPage, setBoqPage] = useState<number>(1);
  const boqFileInputRef = useRef<HTMLInputElement>(null);

  // Signed Shamsi Day Difference Helper
  const getSignedShamsiDiff = (fromDateStr: string, toDateStr: string): number => {
    const f = parseShamsiDate(fromDateStr);
    const t = parseShamsiDate(toDateStr);
    if (!f || !t) return 0;
    return jalaliToDayNumber(t.year, t.month, t.day) - jalaliToDayNumber(f.year, f.month, f.day);
  };

  // Cached external storage index (parsed ONCE per storage update instead of inside render loops)
  const externalProjectIndex = useMemo(() => {
    const cbsStatementsByProject = new Map<string, any[]>();
    const cbsNodesByProject = new Map<string, any[]>();
    const regularStatementsByProject = new Map<string, any[]>();
    const planningActivitiesByProject = new Map<string, any[]>();
    const variationsByProject = new Map<string, any[]>();
    const dependencySummaryByProject = new Map<string, ProjectDependencySummary>();

    const safeReadArray = (key: string): any[] => {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    };

    const extractPid = (rec: any): string =>
      String(rec?.projectId ?? rec?.contractId ?? rec?.project_id ?? '').trim();

    const indexInto = (map: Map<string, any[]>, items: any[]) => {
      for (const item of items) {
        const pid = extractPid(item);
        if (!pid) continue;
        const bucket = map.get(pid);
        if (bucket) bucket.push(item);
        else map.set(pid, [item]);
      }
    };

    const cbsStmtsAll = safeReadArray('hamyar_cbs_statements');
    const cbsNodesAll = safeReadArray('hamyar_cbs_nodes');
    const regStmtsAll = safeReadArray('hamyar_statements');
    const planActsAll = safeReadArray('hamyar_planning_activities');
    const variationsAll = safeReadArray('hamyar_variations');

    indexInto(cbsStatementsByProject, cbsStmtsAll);
    indexInto(cbsNodesByProject, cbsNodesAll);
    indexInto(regularStatementsByProject, regStmtsAll);
    indexInto(planningActivitiesByProject, planActsAll);
    indexInto(variationsByProject, variationsAll);

    // Pre-aggregate downstream execution document counts per project for Archive/Delete Guard
    const bucketCountsByProject = new Map<string, Map<string, number>>();
    const addCount = (pid: string, bucketId: string, delta = 1) => {
      let pm = bucketCountsByProject.get(pid);
      if (!pm) {
        pm = new Map<string, number>();
        bucketCountsByProject.set(pid, pm);
      }
      pm.set(bucketId, (pm.get(bucketId) || 0) + delta);
    };

    const alreadyRead: Record<string, any[]> = {
      hamyar_cbs_statements: cbsStmtsAll,
      hamyar_statements: regStmtsAll,
      hamyar_variations: variationsAll,
    };

    for (const bucket of DEPENDENCY_BUCKETS) {
      for (const key of bucket.keys) {
        const rows = alreadyRead[key] ?? safeReadArray(key);
        for (const row of rows) {
          const pid = extractPid(row);
          if (pid) addCount(pid, bucket.id, 1);
        }
      }
    }

    // Count planning activities that actually have recorded execution progress (>0%)
    for (const act of planActsAll) {
      if (Number(act?.actualProgress || 0) > 0) {
        const pid = extractPid(act);
        if (pid) addCount(pid, 'planning_progress', 1);
      }
    }

    const bucketLabelMap = new Map<string, string>(DEPENDENCY_BUCKETS.map(b => [b.id, b.label]));
    bucketLabelMap.set('planning_progress', 'فعالیت‌های زمان‌بندی با پیشرفت واقعی ثبت‌شده');

    for (const [pid, counts] of bucketCountsByProject.entries()) {
      const breakdown: { id: string; label: string; count: number }[] = [];
      let totalRecords = 0;
      for (const [bid, count] of counts.entries()) {
        if (count > 0) {
          totalRecords += count;
          breakdown.push({ id: bid, label: bucketLabelMap.get(bid) || bid, count });
        }
      }
      dependencySummaryByProject.set(pid, {
        totalRecords,
        hasExecutionRecords: totalRecords > 0,
        breakdown,
      });
    }

    return {
      cbsStatementsByProject,
      cbsNodesByProject,
      regularStatementsByProject,
      planningActivitiesByProject,
      variationsByProject,
      dependencySummaryByProject,
    };
  }, [storageTick, projects]);

  const getProjectDependencySummary = (projectId?: string | null): ProjectDependencySummary => {
    if (!projectId) return { totalRecords: 0, hasExecutionRecords: false, breakdown: [] };
    return (
      externalProjectIndex.dependencySummaryByProject.get(String(projectId).trim()) || {
        totalRecords: 0,
        hasExecutionRecords: false,
        breakdown: [],
      }
    );
  };

  // 1. Unified Contract-Type-Aware Legal & Financial Metrics (4 Iranian Contract Patterns)
  const getProjectFinancials = (p: Project) => {
    const pid = String(p.id).trim();
    return computeContractLegalFinancials(p, {
      cbsStatements: externalProjectIndex.cbsStatementsByProject.get(pid) || [],
      cbsNodes: externalProjectIndex.cbsNodesByProject.get(pid) || [],
      regularStatements: externalProjectIndex.regularStatementsByProject.get(pid) || [],
      variations: externalProjectIndex.variationsByProject.get(pid) || [],
    });
  };

  // 2. Time, Schedule & EVM Metrics per Project/Contract (using cached index & APPROVED revisions only)
  const getProjectTimeAndEvmMetrics = (p: Project) => {
    const today = getTodayShamsi();
    const startDate = p.startDate || today;
    const initialEndDate = p.endDate || addDaysToShamsiDate(startDate, 365);
    const initialDuration = calculateShamsiDayDiff(startDate, initialEndDate) || 365;
    const extensionDays = (p.revisions || [])
      .filter((r) => isRevisionApproved(r))
      .reduce((s, r) => s + Number(r.durationDifference || 0), 0);
    const totalDuration = Math.max(1, initialDuration + extensionDays);
    const currentEndDate = extensionDays !== 0 && p.endDate ? addDaysToShamsiDate(p.endDate, extensionDays) : initialEndDate;

    const elapsedRaw = getSignedShamsiDiff(startDate, today);
    const elapsedDays = Math.max(0, Math.min(totalDuration, elapsedRaw));
    const remainingDays = getSignedShamsiDiff(today, currentEndDate);
    const elapsedPct = Math.min(100, Math.max(0, Math.round((elapsedDays / totalDuration) * 100)));

    // WBS / CBS Mapping Health (Sum ONLY Main Levels / سطوح اصلی)
    const wbsItems = (p.wbsScheduleMapping && p.wbsScheduleMapping.length > 0)
      ? p.wbsScheduleMapping
      : (p.cbsMapping || []);
    const wbsRowCount = wbsItems.length;
    const wbsTotalWeight = calculateWbsMainWeightsSum(wbsItems);
    const isWbsBalanced = wbsRowCount > 0 && Math.abs(wbsTotalWeight - 100) <= 0.5;

    // Planned vs Actual Progress from cached planning activities / CBS statements
    const pid = String(p.id).trim();
    let plannedProgress = elapsedPct;
    let actualProgress = 0;
    const projActs = externalProjectIndex.planningActivitiesByProject.get(pid) || [];
    if (projActs.length > 0) {
      const actNodes = analyzeWbsHierarchy(projActs);
      const mainActs = actNodes.filter(n => n.isMainLevel).map(n => projActs[n.index]);
      const evalActs = mainActs.length > 0 ? mainActs : projActs;
      const totalW = evalActs.reduce((s: number, a: any) => s + (Number(a.weightPercent) || 0), 0) || 100;
      plannedProgress = Number(
        (evalActs.reduce((s: number, a: any) => s + ((Number(a.plannedProgress) || 0) * (Number(a.weightPercent) || 0)), 0) / totalW).toFixed(1)
      );
      actualProgress = Number(
        (evalActs.reduce((s: number, a: any) => s + ((Number(a.actualProgress) || 0) * (Number(a.weightPercent) || 0)), 0) / totalW).toFixed(1)
      );
    }
    if (actualProgress === 0 && (p.contractType === 'CBS' || p.contractType === 'LUMP_SUM' || p.contractType === 'COST_PLUS')) {
      const projStmts = externalProjectIndex.cbsStatementsByProject.get(pid) || [];
      if (projStmts.length > 0) {
        const maxCumProg = Math.max(...projStmts.map((s: any) => Number(s.cumulativeProgressPercent || 0)), 0);
        if (maxCumProg > 0) {
          actualProgress = Number(maxCumProg.toFixed(1));
        }
      }
    }

    const spi = plannedProgress > 0 ? Number((actualProgress / plannedProgress).toFixed(2)) : 1.0;

    return {
      startDate,
      initialEndDate,
      currentEndDate,
      initialDuration,
      extensionDays,
      totalDuration,
      elapsedDays,
      remainingDays,
      elapsedPct,
      wbsRowCount,
      wbsTotalWeight,
      isWbsBalanced,
      plannedProgress,
      actualProgress,
      spi,
    };
  };

  // 3. Warranty Expiry Radar Helper
  const getWarrantyStatusInfo = (w: ContractWarranty) => {
    const today = getTodayShamsi();
    const daysLeft = getSignedShamsiDiff(today, w.expiryDate);
    if (w.status === 'RELEASED') {
      return { daysLeft, label: 'آزاد شده / مسترد', tone: 'released' as const };
    }
    if (w.status === 'EXPIRED' || daysLeft < 0) {
      return { daysLeft, label: `منقضی (${Math.abs(daysLeft).toLocaleString('fa-IR')} روز پیش)`, tone: 'expired' as const };
    }
    if (daysLeft <= 30) {
      return { daysLeft, label: `${daysLeft.toLocaleString('fa-IR')} روز تا سررسید (نیاز به تمدید)`, tone: 'warning' as const };
    }
    return { daysLeft, label: `${daysLeft.toLocaleString('fa-IR')} روز معتبر`, tone: 'valid' as const };
  };

  // 4. Auto-Normalize WBS Weights to 100% (Main Levels -> 100%, Sub-Levels -> Parent Weight, Zero-Safe)
  const handleNormalizeWbsWeights = () => {
    const list = [...(formData.wbsScheduleMapping || [])];
    if (list.length === 0) return;
    const normalized = normalizeHierarchicalItems(list);
    syncUnifiedWbsCbsAndEstimates(normalized, { persistStores: true });
    setWbsUploadSuccessMsg('اوزان فیزیکی و مالی به صورت هوشمند نرمال‌سازی شد: مجموع سطوح اصلی دقیقاً ۱۰۰٪ تنظیم گردید، سطوح فرعی با سقف والد تراز شدند و هیچ ردیفی دارای وزن صفر (۰٪) نیست.');
  };

  // 5. Export Full Contract Registry to Excel
  const handleExportProjectsExcel = (list: Project[]) => {
    if (!list || list.length === 0) {
      showToast('قراردادی در فهرست فعلی برای خروجی اکسل وجود ندارد.', 'warning');
      return;
    }
    const rows = list.map((p, idx) => {
      const fin = getProjectFinancials(p);
      const tm = getProjectTimeAndEvmMetrics(p);
      return {
        'ردیف': idx + 1,
        'شماره قرارداد': p.contractNumber || `PRJ-${p.id}`,
        'عنوان رسمی پروژه / پیمان': p.title,
        'الگوی پیمان': getContractTypeLabel(p.contractType),
        'واحد پولی': normalizeCurrencyUnit(p.currency),
        'کارفرما': p.employerName,
        'مشاور': p.consultantName,
        'پیمانکار اجرایی': p.contractorName,
        'تاریخ ابلاغ': p.issueDate || p.startDate || '-',
        'تاریخ تحویل کارگاه': p.siteDeliveryDate || '-',
        'تاریخ شروع': p.startDate || '-',
        'تاریخ پایان اولیه': p.endDate || '-',
        'تمدید مصوب (روز)': tm.extensionDays,
        'تاریخ پایان جاری': tm.currentEndDate,
        'مبلغ اولیه پیمان': fin.initialBudget,
        'خالص تغییرات الحاقیه‌ها': fin.revisionsDelta,
        'درصد خالص تغییرات (٪)': fin.netPct,
        'سقف جاری پیمان': fin.currentCeiling,
        'افزایش ماده ۲۹ (٪)': fin.positivePct,
        'کاهش ماده ۲۹ (٪)': fin.negativePct,
        'کارهای جدید بند ج (٪)': fin.newWorkPct,
        'کارکرد تاییدشده': fin.certifiedWork,
        'مانده تعهدات': fin.remainingBacklog,
        'پیشرفت برنامه‌ای (٪)': tm.plannedProgress,
        'پیشرفت واقعی (٪)': tm.actualProgress,
        'شاخص زمان‌بندی (SPI)': tm.spi,
        'تعداد تضامین و بیمه‌نامه‌ها': (p.warranties || []).length,
        'وضعیت پیمان': getContractStatusMeta(p.status).label,
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'دفتر_ثبت_قراردادها');
    XLSX.writeFile(wb, `دفتر_جامع_ثبت_قراردادها_${getTodayShamsi().replace(/\//g, '-')}.xlsx`);
    showToast(`فایل اکسل شامل ${list.length.toLocaleString('fa-IR')} قرارداد با موفقیت دانلود شد.`, 'success');
  };

  // 6. Formal A4 Printable Contract Summary HTML Generator & Handlers
  const generateContractDatasheetHtml = (p: Project) => {
    return buildContractDatasheetReportParts(p, 'portrait').standaloneHtml;
  };

  // Opens the interactive A4 Contract Datasheet Preview Modal immediately
  const handlePrintProjectContractSummary = (p: Project) => {
    setDatasheetPreviewProject(p);
  };

  // Executes automatic print from inside the Datasheet Modal
  const handleExecuteDirectPrint = (p: Project) => {
    const parts = buildContractDatasheetReportParts(p, 'portrait');
    triggerSynchronousPortalPrint(parts.portalCss, parts.bodyHtml, parts.title, parts.standaloneHtml, parts.docCode);
  };

  // Downloads standalone printable HTML/PDF Datasheet (100% reliable even when iframe blocks print)
  const handleDownloadContractDatasheetHtml = (p: Project) => {
    const html = generateContractDatasheetHtml(p);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeNum = String(p.contractNumber || p.id || 'contract').replace(/[^a-zA-Z0-9\u0600-\u06FF_-]/g, '_');
    a.href = url;
    a.download = `شناسنامه_رسمی_پیمان_${safeNum}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Downloads multi-sheet Excel Datasheet for a single contract
  const handleExportSingleContractDatasheetExcel = (p: Project) => {
    const fin = getProjectFinancials(p);
    const tm = getProjectTimeAndEvmMetrics(p);
    const wb = XLSX.utils.book_new();

    const summaryRows = [
      { 'عنوان شاخص': 'شماره قرارداد', 'مقدار': p.contractNumber || `PRJ-${p.id}` },
      { 'عنوان شاخص': 'عنوان پیمان / پروژه', 'مقدار': p.title },
      { 'عنوان شاخص': 'الگوی قراردادی', 'مقدار': p.contractType },
      { 'عنوان شاخص': 'کارفرما', 'مقدار': p.employerName || '—' },
      { 'عنوان شاخص': 'مشاور', 'مقدار': p.consultantName || '—' },
      { 'عنوان شاخص': 'پیمانکار', 'مقدار': p.contractorName || '—' },
      { 'عنوان شاخص': 'تاریخ ابلاغ / شروع / پایان اولیه', 'مقدار': `${p.issueDate || '—'} / ${p.startDate || '—'} / ${p.endDate || '—'}` },
      { 'عنوان شاخص': 'تاریخ پایان جاری (با تمدید)', 'مقدار': `${tm.currentEndDate} (مدت کل: ${tm.totalDuration} روز)` },
      { 'عنوان شاخص': 'مبلغ اولیه پیمان', 'مقدار': fin.initialBudget },
      { 'عنوان شاخص': 'تغییرات الحاقیه (ماده ۲۹)', 'مقدار': `${fin.revisionsDelta} (${fin.positivePct}%)` },
      { 'عنوان شاخص': 'سقف مبلغ جاری پیمان', 'مقدار': fin.currentCeiling },
      { 'عنوان شاخص': 'کارکرد تاییدشده تجمعی', 'مقدار': fin.certifiedWork },
      { 'عنوان شاخص': 'مانده تعهدات (Backlog)', 'مقدار': fin.remainingBacklog },
      { 'عنوان شاخص': 'پیشرفت برنامه‌ای / واقعی / SPI', 'مقدار': `${tm.plannedProgress}% / ${tm.actualProgress}% / SPI: ${tm.spi}` }
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'شناسنامه_پیمان');

    const wbsList = (p.wbsScheduleMapping && p.wbsScheduleMapping.length > 0) ? p.wbsScheduleMapping : (p.cbsMapping || []);
    if (wbsList.length > 0) {
      const wbsRows = wbsList.map((w, i) => ({
        'ردیف': i + 1,
        'کد WBS/CBS': w.cbsCode,
        'شرح فعالیت': w.description,
        'واحد': w.unit,
        'مقدار': w.quantity,
        'بهای واحد': w.unitPrice,
        'مبلغ کل': w.allocatedAmount,
        'وزن فیزیکی (٪)': w.weightPercent,
        'شروع مبنا': w.baselineStartDate,
        'پایان مبنا': w.baselineEndDate,
        'مدت (روز)': w.durationDays
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(wbsRows), 'ساختار_شکست_WBS');
    }

    if ((p.revisions || []).length > 0) {
      const revRows = (p.revisions || []).map(r => ({
        'عنوان الحاقیه': r.version,
        'شماره ابلاغ': r.orderNumber || '—',
        'مستند قانونی': r.clauseRef || 'ماده ۲۹',
        'تاریخ ابلاغ': r.date,
        'تغییر مبلغ': r.amountDifference,
        'تغییر زمان (روز)': r.durationDifference,
        'شرح': r.changesDescription
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(revRows), 'الحاقیه_ها');
    }

    if ((p.warranties || []).length > 0) {
      const warRows = (p.warranties || []).map(w => ({
        'نوع سند': w.type,
        'شماره مرجع': w.referenceNumber,
        'صادرکننده': w.issuerBank,
        'مبلغ تضمین': w.amount,
        'تاریخ صدور': w.issueDate,
        'تاریخ انقضا': w.expiryDate,
        'وضعیت': w.status
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(warRows), 'تضامین_و_بیمه');
    }

    const safeNum = String(p.contractNumber || p.id || 'contract').replace(/[^a-zA-Z0-9\u0600-\u06FF_-]/g, '_');
    XLSX.writeFile(wb, `شناسنامه_جامع_پیمان_${safeNum}.xlsx`);
  };

  // 7. Compound Contract Coefficient Helper
  const getCompoundContractCoefficient = (proj: Project = formData): number => {
    const c = proj.coefficients;
    if (!c) return 1;
    const baseMult =
      (Number(c.regional) || 1) *
      (Number(c.overhead) || 1) *
      (Number(c.contractor) || 1) *
      (Number(c.equipment) || 1) *
      (Number(c.others) || 1);
    const genMult = (c.generalCoefficients || []).reduce((acc, g) => acc * (Number(g.value) || 1), 1);
    return Math.round(baseMult * genMult * 10000) / 10000;
  };

  // 7B. Cost-Plus (مدیریت پیمان) Fee & Ceiling Calculation Helpers
  const getRowCostPlusFeePercent = (row: CbsMappingItem, proj: Project = formData): number => {
    if (row.isFeeExempt) return 0;
    const terms = proj.costPlusTerms || {};
    if (row.costPlusFeePercent !== undefined && row.costPlusFeePercent >= 0) {
      return Number(row.costPlusFeePercent);
    }
    const baseFee = terms.baseManagementFeePercent !== undefined ? Number(terms.baseManagementFeePercent) : 12;
    if (terms.feeModel === 'TIERED_BY_CATEGORY') {
      const cat = inferRowCostCategory(String(row.cbsCode || ''), String(row.description || ''), row.costCategory);
      if (cat.includes('تجهیزات') || cat.includes('مصالح')) {
        return terms.materialsFeePercent !== undefined ? Number(terms.materialsFeePercent) : 8;
      }
      if (cat.includes('عمومی') || cat.includes('ماشین')) {
        return terms.machineryEquipmentFeePercent !== undefined ? Number(terms.machineryEquipmentFeePercent) : 10;
      }
      return terms.laborSubcontractorFeePercent !== undefined ? Number(terms.laborSubcontractorFeePercent) : 15;
    }
    return baseFee;
  };

  const getCostPlusSummary = (proj: Project = formData) => {
    const financialList =
      Array.isArray(proj.cbsMapping) && proj.cbsMapping.length > 0
        ? (proj.cbsMapping as CbsMappingItem[])
        : ((proj.wbsScheduleMapping || []) as CbsMappingItem[]);
    const hierarchy = analyzeWbsHierarchy(financialList);
    const terms = proj.costPlusTerms || {};
    const baseFeePct = terms.baseManagementFeePercent !== undefined ? Number(terms.baseManagementFeePercent) : 12;

    const resolveRowDirectCost = (r: CbsMappingItem, rowFeePct: number): number => {
      if (r.directCostAmount !== undefined && Number.isFinite(Number(r.directCostAmount))) {
        return Math.max(0, Math.round(Number(r.directCostAmount)));
      }
      if (r.estimatedCeiling !== undefined && Number.isFinite(Number(r.estimatedCeiling))) {
        return Math.max(0, Math.round(Number(r.estimatedCeiling)));
      }
      if (r.costPlusBudgetMode === 'DIRECT_COST') {
        return Math.max(0, Math.round(Number(r.allocatedAmount || 0)));
      }
      const rawAmt = Math.max(0, Number(r.allocatedAmount || 0));
      if (r.costPlusBudgetMode === 'FEE_INCLUSIVE' && rowFeePct > 0 && rawAmt > 0) {
        return Math.round(rawAmt / (1 + rowFeePct / 100));
      }
      return Math.round(rawAmt);
    };

    let directMainCost = 0;
    let totalFeeAmount = 0;
    if (financialList.length > 0) {
      financialList.forEach((r, idx) => {
        const isMain = hierarchy[idx] ? hierarchy[idx].isMainLevel : true;
        if (!isMain) return;
        const rowFeePct = getRowCostPlusFeePercent(r, proj);
        const rowDirect = resolveRowDirectCost(r, rowFeePct);
        directMainCost += rowDirect;
        totalFeeAmount += Math.round(rowDirect * (rowFeePct / 100));
      });
    }

    const fallbackDirectCost = directMainCost > 0 ? directMainCost : Number(proj.baseBudget || proj.initialBudget || 0);
    if (directMainCost <= 0) {
      totalFeeAmount = Math.round(fallbackDirectCost * (baseFeePct / 100));
    }

    // Add fixed monthly fee if feeModel === 'FIXED_FEE_PLUS_PERCENT'
    const durDays = calculateShamsiDayDiff(proj.startDate || '1403/01/15', proj.endDate || '1403/12/29') || 365;
    const approxMonths = Math.max(1, Math.round(durDays / 30));
    const fixedMonthlyFee = terms.feeModel === 'FIXED_FEE_PLUS_PERCENT' ? Math.round(Number(terms.fixedMonthlyFeeAmount || 0) * approxMonths) : 0;
    totalFeeAmount += fixedMonthlyFee;

    const effectiveFeePct = fallbackDirectCost > 0 ? Number(((totalFeeAmount / fallbackDirectCost) * 100).toFixed(2)) : baseFeePct;
    const totalEmployerCeiling = fallbackDirectCost + totalFeeAmount;

    return {
      directCost: fallbackDirectCost,
      totalFeeAmount,
      effectiveFeePct,
      totalEmployerCeiling,
      approxMonths,
      fixedMonthlyFee
    };
  };

  // 8A. Dedicated BOQ Estimate Synchronization Engine for Unit-Price Contracts (فهرست بهایی)
  const syncBoqEstimateItems = (
    nextBoqItems: EstimateItem[],
    options?: {
      updateBudget?: boolean;
      useCompoundCoeff?: boolean;
      persistStores?: boolean;
      autoGenerateWbsIfEmpty?: boolean;
    }
  ) => {
    const targetProjId = String(formData.id || editingProject?.id || 'temp').trim();
    const basePls = (formData.priceLists || []).filter(
      pl => pl.type !== 'CBS' && !String(pl.title || '').includes('ساختار شکست')
    );

    const enrichedBoq: EstimateItem[] = nextBoqItems.map((it, idx) => {
      const cleanCode = toEnglishDigitsStr(String(it.code || it.itemCode || `0101${String(idx + 1).padStart(2, '0')}`)).trim();
      const matchingPl = basePls.find(
        pl =>
          (it.priceListId && pl.id === it.priceListId) ||
          (it.discipline && pl.discipline === it.discipline) ||
          (pl.items || []).some(pIt => toEnglishDigitsStr(String(pIt.code || '')).trim() === cleanCode.replace(/\*/g, ''))
      );
      const disc: DisciplineKey =
        (it.discipline as DisciplineKey) ||
        (matchingPl?.discipline as DisciplineKey) ||
        detectDisciplineFromText(`${matchingPl?.title || ''} ${it.disciplineTitle || ''} ${it.description || ''}`);
      const discTitle = DISCIPLINE_META[disc]?.shortTitle || 'ابنیه';
      const qty = Number(it.quantity ?? 1);
      const uPrice = Number(it.unitPrice ?? 0);
      const total = Math.round(qty * uPrice) || Number(it.total || 0);
      const itemType = it.itemType || inferRowItemType(cleanCode, it.description);
      const indCoeff = Number(it.independentCoefficient ?? 1) || 1;

      return {
        ...it,
        id: it.id || `est_${targetProjId}_${disc}_${idx + 1}_${cleanCode.replace(/\W/g, '')}`,
        projectId: targetProjId,
        priceListId: it.priceListId || matchingPl?.id,
        discipline: disc,
        disciplineTitle: discTitle,
        code: cleanCode,
        itemCode: cleanCode,
        description: it.description || `ردیف ${cleanCode}`,
        unit: it.unit || 'مترمکعب',
        quantity: qty,
        unitPrice: uPrice,
        total,
        itemType,
        independentCoefficient: indCoeff,
        status: it.status || WorkflowStatus.APPROVED_BY_EMPLOYER,
        isFinalFrozen: it.isFinalFrozen !== undefined ? it.isFinalFrozen : true
      };
    });

    setUploadedEstimateItems(enrichedBoq);

    const totalBaseSum = enrichedBoq.reduce((s, it) => s + Number(it.total || 0), 0);
    const totalWithEffectiveMult = enrichedBoq.reduce(
      (s, it) => s + Math.round(Number(it.total || 0) * getEstimateItemMultiplier(it, formData)),
      0
    );

    setFormData(prev => {
      let nextInitial = prev.initialBudget;
      let nextBase = prev.baseBudget;
      if (options?.updateBudget && totalBaseSum > 0) {
        nextBase = totalBaseSum;
        nextInitial = options?.useCompoundCoeff ? totalWithEffectiveMult : totalBaseSum;
      }
      return {
        ...prev,
        boqEstimateItems: enrichedBoq,
        baseBudget: nextBase,
        initialBudget: nextInitial
      };
    });

    if (options?.persistStores && targetProjId && targetProjId !== 'temp') {
      try {
        const existingEstRaw = localStorage.getItem('hamyar_estimates');
        const existingEst = existingEstRaw ? JSON.parse(existingEstRaw) : [];
        const cleanEst = Array.isArray(existingEst)
          ? existingEst.filter((e: any) => String(e.projectId).trim() !== targetProjId)
          : [];
        localStorage.setItem('hamyar_estimates', JSON.stringify([...enrichedBoq, ...cleanEst]));
        window.dispatchEvent(new Event('storage'));
        window.dispatchEvent(new CustomEvent('estimates-updated', { detail: { projectId: targetProjId } }));
      } catch (err) {}
    }

    if (options?.autoGenerateWbsIfEmpty && enrichedBoq.length > 0 && (!formData.wbsScheduleMapping || formData.wbsScheduleMapping.length === 0)) {
      const generatedWbs = generateStandardWbsFromBoq(enrichedBoq, formData);
      syncUnifiedWbsCbsAndEstimates(generatedWbs, { persistStores: options?.persistStores });
    }
  };

  // 8B. Unified WBS, CBS & CPM Schedule Synchronization Engine
  const syncUnifiedWbsCbsAndEstimates = (
    rawList: CbsMappingItem[],
    options?: {
      updateBudget?: boolean;
      useCompoundCoeff?: boolean;
      persistStores?: boolean;
      customTitle?: string;
      customYear?: string;
      applyCpmDatesToBaseline?: boolean;
    }
  ) => {
    const baseStart = formData.startDate || '1403/01/15';
    const baseEnd = formData.endDate || '1403/12/29';
    const defaultDur = calculateShamsiDayDiff(baseStart, baseEnd) || 180;
    const targetProjId = String(formData.id || editingProject?.id || 'temp').trim();
    const isUnitPrice = formData.contractType === 'فهرست بهایی';

    const preEnriched: CbsMappingItem[] = rawList.map((row, idx) => {
      const code = String(row.cbsCode || `0${idx + 1}`).trim();
      const desc = String(row.description || `فعالیت / ردیف ${code}`).trim();
      const qty = Number(row.quantity !== undefined ? row.quantity : 1) || 1;
      let uPrice = Number(row.unitPrice || 0);
      let amt = Number(row.allocatedAmount || 0);
      if (amt === 0 && uPrice > 0) amt = Math.round(qty * uPrice);
      if (uPrice === 0 && amt > 0) uPrice = Math.round(amt / qty);

      const sDate = row.baselineStartDate ? formatShamsiDate(row.baselineStartDate) : baseStart;
      const eDate = row.baselineEndDate ? formatShamsiDate(row.baselineEndDate) : baseEnd;
      const dur = Number(row.durationDays) || calculateShamsiDayDiff(sDate, eDate) || defaultDur;
      const disc: DisciplineKey =
        (row.discipline as DisciplineKey) || detectDisciplineFromText(`${row.disciplineTitle || ''} ${desc}`);

      return {
        ...row,
        cbsCode: code,
        description: desc,
        discipline: disc,
        disciplineTitle: row.disciplineTitle || DISCIPLINE_META[disc]?.shortTitle || 'ابنیه',
        unit: row.unit || 'پروژه',
        quantity: qty,
        unitPrice: uPrice,
        allocatedAmount: amt,
        weightPercent: Number(row.weightPercent || 0),
        financialWeightPercent: Number(row.financialWeightPercent ?? row.weightPercent ?? 0),
        baselineStartDate: sDate,
        baselineEndDate: eDate,
        durationDays: dur,
        itemType: row.itemType || inferRowItemType(code, desc),
        costCategory: row.costCategory || inferRowCostCategory(code, desc)
      };
    });

    // Compute hierarchy & roll up parent allocatedAmount and weightPercent from leaf descendants if parent has 0
    const wbsHierarchy = analyzeWbsHierarchy(preEnriched);
    const getRolledUpAmt = (idx: number, visited = new Set<number>()): number => {
      if (visited.has(idx)) return Number(preEnriched[idx]?.allocatedAmount || 0);
      visited.add(idx);
      const node = wbsHierarchy[idx];
      if (!node || node.childIndices.length === 0) {
        return Number(preEnriched[idx]?.allocatedAmount || 0);
      }
      const childrenSum = node.childIndices.reduce((s, chIdx) => s + getRolledUpAmt(chIdx, new Set(visited)), 0);
      return childrenSum > 0 ? childrenSum : Number(preEnriched[idx]?.allocatedAmount || 0);
    };
    const getRolledUpWeight = (idx: number, visited = new Set<number>()): number => {
      if (visited.has(idx)) return Number(preEnriched[idx]?.weightPercent || 0);
      visited.add(idx);
      const node = wbsHierarchy[idx];
      if (!node || node.childIndices.length === 0) {
        return Number(preEnriched[idx]?.weightPercent || 0);
      }
      const childrenSum = node.childIndices.reduce((s, chIdx) => s + getRolledUpWeight(chIdx, new Set(visited)), 0);
      return childrenSum > 0 ? Number(childrenSum.toFixed(2)) : Number(preEnriched[idx]?.weightPercent || 0);
    };

    const rolledUpPreEnriched = preEnriched.map((r, idx) => {
      const effAmt = getRolledUpAmt(idx);
      const effWeight = getRolledUpWeight(idx);
      const qty = Number(r.quantity || 1) || 1;
      return {
        ...r,
        allocatedAmount: effAmt,
        unitPrice: effAmt > 0 && Number(r.unitPrice || 0) === 0 ? Math.round(effAmt / qty) : Number(r.unitPrice || 0),
        weightPercent: effWeight
      };
    });

    const mainBaseBudget = calculateWbsMainBudgetSum(rolledUpPreEnriched);
    const withFinancialWeights = rolledUpPreEnriched.map((r) => {
      const nodeAmt = Number(r.allocatedAmount || 0);
      const calcFinW = mainBaseBudget > 0 && nodeAmt > 0
        ? Number(((nodeAmt / mainBaseBudget) * 100).toFixed(2))
        : Number(r.financialWeightPercent || r.weightPercent || 0);
      return {
        ...r,
        financialWeightPercent: calcFinW
      };
    });

    // Run Full CPM Network Pass (Forward/Backward Pass, Total Float, Critical Path)
    const enrichedList = calculateCpmNetwork(
      withFinancialWeights,
      baseStart,
      baseEnd,
      Boolean(options?.applyCpmDatesToBaseline)
    );

    // 1. Sync BOQ Estimate Items state ONLY for non-Unit-Price contracts (Lump-Sum, Cost-Plus, CBS)
    // For Unit-Price contracts ('فهرست بهایی'), BOQ Estimate Items are managed independently in uploadedEstimateItems!
    const leafWbsItems = enrichedList.filter((_, idx) => !wbsHierarchy[idx] || wbsHierarchy[idx].childIndices.length === 0);
    let syncedEstimates: EstimateItem[] = uploadedEstimateItems;

    if (!isUnitPrice) {
      const basePriceLists = (formData.priceLists || []).filter(pl => pl.type !== 'CBS' && !String(pl.title || '').includes('ساختار شکست'));
      const resolvePlIdForCode = (rawCode: string): string | undefined => {
        const cleanC = String(rawCode || '').replace(/\*/g, '').trim();
        for (const pl of basePriceLists) {
          if ((pl.items || []).some(it => String(it.code || '').replace(/\*/g, '').trim() === cleanC)) {
            return pl.id;
          }
        }
        return basePriceLists.length === 1 ? basePriceLists[0].id : undefined;
      };

      syncedEstimates = leafWbsItems.map((r, i) => ({
        id: `est_sync_${targetProjId}_${i}_${r.cbsCode}`,
        projectId: targetProjId,
        discipline: r.discipline,
        disciplineTitle: r.disciplineTitle,
        code: r.cbsCode,
        description: r.description || '',
        unit: r.unit || 'پروژه',
        quantity: Number(r.quantity || 1),
        unitPrice: Number(r.unitPrice || 0),
        total: Number(r.allocatedAmount || 0),
        weightPercent: Number(r.weightPercent || 0),
        status: WorkflowStatus.APPROVED_BY_EMPLOYER,
        itemType: r.itemType || 'NORMAL',
        priceListId: resolvePlIdForCode(r.cbsCode),
        isFinalFrozen: true
      }));
      setUploadedEstimateItems(syncedEstimates);
    }

    // 2. Sync formData (wbsScheduleMapping, cbsMapping, priceLists for CBS/Breakdown, and optional budget)
    setFormData(prev => {
      const isBreakdown = prev.contractType === 'CBS' || prev.contractType === 'COST_PLUS';
      let nextPriceLists = [...(prev.priceLists || [])];

      if (isBreakdown || nextPriceLists.some(p => p.type === 'CBS')) {
        const structureItems: PriceListItem[] = enrichedList.map(r => ({
          code: r.cbsCode,
          description: r.description || '',
          unit: r.unit || 'پروژه',
          quantity: Number(r.quantity || 1),
          weightPercent: Number(r.weightPercent || 0),
          price: Number(r.allocatedAmount || 0)
        }));
        const existingIdx = nextPriceLists.findIndex(
          p => p.type === 'CBS' || p.type === prev.contractType || p.title?.includes('ساختار شکست')
        );
        const structTitle = options?.customTitle || plTitleInput.trim() || estimateTitleInput.trim() || 'ساختار شکست یکپارچه WBS/CBS';
        const structYear = options?.customYear || plYearInput.trim() || estimateYearInput.trim() || '1403';

        if (existingIdx !== -1) {
          nextPriceLists[existingIdx] = {
            ...nextPriceLists[existingIdx],
            title: options?.customTitle ? structTitle : nextPriceLists[existingIdx].title,
            items: structureItems
          };
        } else if (structureItems.length > 0) {
          nextPriceLists = [
            {
              id: `cbs_unified_${Date.now()}`,
              title: structTitle,
              year: structYear,
              type: prev.contractType || 'CBS',
              fileName: 'Unified_WBS_CBS.xlsx',
              uploadDate: new Date().toLocaleDateString('fa-IR'),
              items: structureItems
            },
            ...nextPriceLists
          ];
        }
        const targetId = prev.id;
        const listsToSync = nextPriceLists;
        setTimeout(() => updateCbsNodesFromProject(targetId, listsToSync), 0);
      }

      let nextInitial = prev.initialBudget;
      let nextBase = prev.baseBudget;
      if (options?.updateBudget && mainBaseBudget > 0 && !isUnitPrice) {
        const mult = options?.useCompoundCoeff ? getCompoundContractCoefficient(prev) : 1;
        nextBase = mainBaseBudget;
        nextInitial = Math.round(mainBaseBudget * mult);
      }

      return {
        ...prev,
        wbsScheduleMapping: enrichedList,
        cbsMapping: enrichedList,
        priceLists: nextPriceLists,
        baseBudget: nextBase,
        initialBudget: nextInitial
      };
    });

    // 3. Persist immediately to localStorage & broadcast events if requested
    if (options?.persistStores && targetProjId && targetProjId !== 'temp') {
      const today = getTodayShamsi();
      let existingProjActsMap = new Map<string, any>();
      try {
        const storedActs = JSON.parse(localStorage.getItem('hamyar_planning_activities') || '[]');
        if (Array.isArray(storedActs)) {
          storedActs
            .filter((a: any) => String(a.projectId).trim() === targetProjId)
            .forEach((a: any) => {
              if (a.code) existingProjActsMap.set(String(a.code).trim(), a);
            });
        }
      } catch {}

      // Export ONLY executable work packages (leaf nodes) to hamyar_planning_activities so summary tasks are never double-counted!
      const executableNodes = enrichedList.filter((_, idx) => !wbsHierarchy[idx] || wbsHierarchy[idx].childIndices.length === 0);
      const leafWeightScores = executableNodes.map(it => Math.max(0.01, Number(it.weightPercent || it.allocatedAmount || 1)));
      const normalizedLeafWeights = distributeWeightsZeroSafe(leafWeightScores, 100);

      const newPlanningActivities: PlanningActivity[] = executableNodes.map((item, idx) => {
        const sDate = item.baselineStartDate || baseStart;
        const eDate = item.baselineEndDate || baseEnd;
        const dur = item.durationDays || calculateShamsiDayDiff(sDate, eDate) || 30;
        const autoPlan = calculateActivityPlannedProgress(sDate, eDate, today);
        const plannedProgress = autoPlan.plannedProgress;
        const prevAct = existingProjActsMap.get(String(item.cbsCode).trim());
        const actualProgress = prevAct ? Number(prevAct.actualProgress || 0) : 0;
        const status = actualProgress >= 100
          ? 'COMPLETED'
          : (actualProgress > 0 || plannedProgress > 0)
            ? 'IN_PROGRESS'
            : 'NOT_STARTED';
        return {
          id: prevAct?.id || `act_${targetProjId}_${item.cbsCode}_${idx}_${Date.now()}`,
          projectId: targetProjId,
          code: item.cbsCode,
          title: item.description || `فعالیت ${item.cbsCode}`,
          cbsNodeId: item.cbsCode,
          weightPercent: normalizedLeafWeights[idx] ?? Number(item.weightPercent || 0),
          financialWeightPercent: Number(item.financialWeightPercent ?? item.weightPercent ?? 0),
          discipline: item.discipline,
          disciplineTitle: item.disciplineTitle,
          mappedBoqCodes: item.mappedBoqCodes || [],
          predecessorCodes: item.predecessorCodes || '',
          earlyStartDate: item.earlyStartDate || sDate,
          earlyFinishDate: item.earlyFinishDate || eDate,
          lateStartDate: item.lateStartDate || sDate,
          lateFinishDate: item.lateFinishDate || eDate,
          totalFloatDays: item.totalFloatDays ?? 0,
          freeFloatDays: item.freeFloatDays ?? 0,
          baselineStartDate: sDate,
          baselineEndDate: eDate,
          durationDays: dur,
          plannedProgress,
          actualProgress,
          isCriticalPath: item.isCriticalPath !== undefined ? item.isCriticalPath : Boolean(prevAct?.isCriticalPath),
          status,
          unit: item.unit || 'پروژه',
          totalQuantity: Number(item.quantity || 1),
          unitPrice: Number(item.unitPrice || 0),
          allocatedAmount: Number(item.allocatedAmount || 0)
        };
      });

      setProjects(currentProjects => {
        const next = currentProjects.map(p => {
          if (String(p.id).trim() === targetProjId) {
            return {
              ...p,
              wbsScheduleMapping: enrichedList,
              cbsMapping: enrichedList,
              ...(options?.updateBudget && mainBaseBudget > 0 && !isUnitPrice
                ? {
                    baseBudget: mainBaseBudget,
                    initialBudget: options?.useCompoundCoeff
                      ? Math.round(mainBaseBudget * getCompoundContractCoefficient(p))
                      : mainBaseBudget
                  }
                : {})
            };
          }
          return p;
        });
        localStorage.setItem('hamyar_projects', JSON.stringify(next));
        return next;
      });

      try {
        const storedActs = JSON.parse(localStorage.getItem('hamyar_planning_activities') || '[]');
        const otherActs = Array.isArray(storedActs)
          ? storedActs.filter((a: any) => String(a.projectId).trim() !== targetProjId)
          : [];
        localStorage.setItem('hamyar_planning_activities', JSON.stringify([...otherActs, ...newPlanningActivities]));
      } catch (err) {}

      if (!isUnitPrice) {
        try {
          const existingEstRaw = localStorage.getItem('hamyar_estimates');
          const existingEst = existingEstRaw ? JSON.parse(existingEstRaw) : [];
          const cleanEst = Array.isArray(existingEst)
            ? existingEst.filter((e: any) => String(e.projectId).trim() !== targetProjId)
            : [];
          localStorage.setItem('hamyar_estimates', JSON.stringify([...syncedEstimates, ...cleanEst]));
        } catch (err) {}
      }

      try {
        updateCbsNodesFromProject(targetProjId, formData.priceLists || [], enrichedList);
      } catch (err) {}

      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(new CustomEvent('planning-activities-updated', {
        detail: { projectId: targetProjId, activities: newPlanningActivities }
      }));
      window.dispatchEvent(new CustomEvent('wbs-updated', {
        detail: { projectId: targetProjId, mapping: enrichedList }
      }));
      if (!isUnitPrice) {
        window.dispatchEvent(new CustomEvent('estimates-updated', {
          detail: { projectId: targetProjId }
        }));
      }
      window.dispatchEvent(new CustomEvent('cbs-nodes-updated', {
        detail: { projectId: targetProjId }
      }));
      window.dispatchEvent(new CustomEvent('project-changed', {
        detail: { projectId: targetProjId }
      }));
    }
  };

  // 8C. Generate Standard PMBOK WBS & CPM Schedule from Unit-Price BOQ Chapters & Disciplines
  const handleGenerateStandardWbsFromBoq = () => {
    if (uploadedEstimateItems.length === 0) {
      showToast('ابتدا ردیف‌های برآورد فهرست‌بها را در بخش «۱. جدول برآورد مقادیر و بهای واحد (BOQ)» وارد یا از اکسل بارگذاری نمایید.', 'warning');
      return;
    }
    const generated = generateStandardWbsFromBoq(uploadedEstimateItems, formData);
    const normalized = normalizeHierarchicalItems(generated);
    const cpmCalculated = calculateCpmNetwork(
      normalized,
      formData.startDate || '1403/01/15',
      formData.endDate || '1403/12/29',
      true
    );
    syncUnifiedWbsCbsAndEstimates(cpmCalculated, { persistStores: true });
    setUnifiedViewMode('WBS_GANTT');
    setUnitPriceWizardStep(prev => (prev === 1 ? 2 : prev));
    const critCount = cpmCalculated.filter(r => r.isCriticalPath).length;
    setWbsUploadSuccessMsg(
      `ساختار شکست کار (WBS) و برنامه زمان‌بندی مسیر بحرانی (CPM) بر اساس فصول و دفترچه‌های برآورد پیمان تولید شد (${cpmCalculated.length.toLocaleString('fa-IR')} بسته کاری، ${critCount.toLocaleString('fa-IR')} فعالیت در مسیر بحرانی، جمع اوزان سطوح اصلی: ۱۰۰٪).`
    );
  };

  // 8C-2. Generate Operational Construction WBS (سیویل / مکانیکال / الکتریکال: خاکبرداری، بتن مگر، قالب‌بندی، آرماتوربندی، بتن‌ریزی...)
  const handleGenerateOperationalWbsFromBoq = () => {
    const generated = generateOperationalWbsSchedule(uploadedEstimateItems, formData);
    const normalized = normalizeHierarchicalItems(generated);
    const cpmCalculated = calculateCpmNetwork(
      normalized,
      formData.startDate || '1403/01/15',
      formData.endDate || '1403/12/29',
      true
    );
    syncUnifiedWbsCbsAndEstimates(cpmCalculated, { persistStores: true });
    setUnifiedViewMode('WBS_GANTT');
    setUnitPriceWizardStep(prev => (prev === 1 ? 2 : prev));
    const critCount = cpmCalculated.filter(r => r.isCriticalPath).length;
    const hasBoq = uploadedEstimateItems.length > 0;
    setWbsUploadSuccessMsg(
      hasBoq
        ? `ساختار شکست اجرایی کارگاهی (سیویل، مکانیکال، الکتریکال: خاکبرداری، بتن مگر، قالب‌بندی، آرماتوربندی، بتن‌ریزی و...) تولید و ${uploadedEstimateItems.length.toLocaleString('fa-IR')} ردیف برآورد (پایه، ستاره‌دار و فاکتوری) به صورت هوشمند به فعالیت‌های WBS تخصیص داده شد (${critCount.toLocaleString('fa-IR')} فعالیت در مسیر بحرانی).`
        : `ساختار شکست اجرایی کارگاهی استاندارد (سیویل / مکانیکال / الکتریکال) به همراه پیش‌نیازهای اجرایی (FS/SS) و مسیر بحرانی (CPM) ایجاد گردید. می‌توانید آیتم‌های فهرست‌بها، ستاره‌دار و فاکتوری را با دکمه «🔗 تخصیص آیتم‌ها» به هر فعالیت متصل نمایید.`
    );
  };

  // 8C-3. Interactive Toggle / Mapping of BOQ Items (Normal, Starred ⭐, Invoice 🧾) to an Operational WBS Work Package
  const handleToggleBoqItemInWbsPackage = (wbsRowIdx: number, itemCode: string) => {
    const current = [...(formData.wbsScheduleMapping || [])];
    if (!current[wbsRowIdx]) return;
    const cleanTarget = String(itemCode || '').trim();
    if (!cleanTarget) return;

    const existingCodes = Array.isArray(current[wbsRowIdx].mappedBoqCodes)
      ? [...current[wbsRowIdx].mappedBoqCodes!]
      : [];
    const existsIdx = existingCodes.findIndex(c => String(c).trim() === cleanTarget);
    if (existsIdx >= 0) {
      existingCodes.splice(existsIdx, 1);
    } else {
      existingCodes.push(cleanTarget);
    }

    // Recalculate allocatedAmount of this WBS row from its mapped BOQ items
    const boqMap = new Map<string, EstimateItem>();
    uploadedEstimateItems.forEach(it => {
      if (it.code) boqMap.set(String(it.code).trim(), it);
    });

    let sumBaseAmt = 0;
    let hasInvoice = false;
    let hasStarred = false;
    existingCodes.forEach(c => {
      const matched = boqMap.get(String(c).trim());
      if (matched) {
        sumBaseAmt +=
          Math.round(Number(matched.quantity || 0) * Number(matched.unitPrice || 0)) ||
          Number(matched.total || 0);
        if (matched.itemType === 'INVOICE') hasInvoice = true;
        if (matched.itemType === 'STARRED') hasStarred = true;
      }
    });

    current[wbsRowIdx] = {
      ...current[wbsRowIdx],
      mappedBoqCodes: existingCodes,
      ...(sumBaseAmt > 0
        ? {
            allocatedAmount: sumBaseAmt,
            unitPrice: sumBaseAmt
          }
        : {}),
      itemType: hasInvoice ? 'INVOICE' : hasStarred ? 'STARRED' : current[wbsRowIdx].itemType || 'NORMAL'
    };

    // Roll up parent summary rows' mappedBoqCodes and allocatedAmount if hierarchy exists
    const hier = analyzeWbsHierarchy(current);
    const maxLvl = Math.max(1, ...hier.map(h => h.level));
    for (let lvl = maxLvl; lvl >= 1; lvl--) {
      hier
        .filter(h => h.level === lvl && h.childIndices.length > 0)
        .forEach(h => {
          const childCodes = Array.from(
            new Set(h.childIndices.flatMap(cIdx => current[cIdx].mappedBoqCodes || []))
          );
          const childSumAmt = h.childIndices.reduce(
            (s, cIdx) => s + Number(current[cIdx].allocatedAmount || 0),
            0
          );
          current[h.index] = {
            ...current[h.index],
            mappedBoqCodes: childCodes,
            ...(childSumAmt > 0
              ? {
                  allocatedAmount: childSumAmt,
                  unitPrice: childSumAmt
                }
              : {})
          };
        });
    }

    // Recalculate weights from updated allocatedAmounts if total budget > 0
    const totalLeafAmt = current
      .filter((_, i) => !hier[i] || hier[i].childIndices.length === 0)
      .reduce((s, r) => s + Number(r.allocatedAmount || 0), 0);

    if (totalLeafAmt > 0) {
      current.forEach((r, i) => {
        const w = Number(((Number(r.allocatedAmount || 0) / totalLeafAmt) * 100).toFixed(2));
        current[i] = {
          ...r,
          financialWeightPercent: w,
          weightPercent: w
        };
      });
    }

    const normalized = normalizeHierarchicalItems(current);
    syncUnifiedWbsCbsAndEstimates(normalized, { persistStores: true });
  };

  // 8D. Run Explicit CPM Forward/Backward Pass Calculation on Current WBS Schedule
  const handleRunCpmCalculation = (applyDatesToBaseline: boolean = true) => {
    const current = [...(formData.wbsScheduleMapping || [])];
    if (current.length === 0) return;
    const cpmUpdated = calculateCpmNetwork(
      current,
      formData.startDate || '1403/01/15',
      formData.endDate || '1403/12/29',
      applyDatesToBaseline
    );
    syncUnifiedWbsCbsAndEstimates(cpmUpdated, {
      persistStores: true,
      applyCpmDatesToBaseline: applyDatesToBaseline
    });
    const critCount = cpmUpdated.filter(r => r.isCriticalPath).length;
    setWbsUploadSuccessMsg(
      `محاسبات شبکه تقدم و تاخر (CPM Forward & Backward Pass) انجام شد: تاریخ‌های زودترین (ES/EF)، دیرترین (LS/LF)، شناوری کل (Total Float) و مسیر بحرانی (${critCount.toLocaleString('fa-IR')} فعالیت بحرانی با شناوری صفر) به‌روزرسانی گردید.`
    );
  };

  // 8E. Sync Physical Weight % with Financial Weight %
  const handleSyncPhysicalWithFinancialWeights = () => {
    const current = [...(formData.wbsScheduleMapping || [])];
    if (current.length === 0) return;
    const withFinCopied = current.map(r => ({
      ...r,
      weightPercent: Number(r.financialWeightPercent || r.allocatedAmount || 1)
    }));
    const normalized = normalizeHierarchicalItems(withFinCopied);
    syncUnifiedWbsCbsAndEstimates(normalized, { persistStores: true });
    setWbsUploadSuccessMsg('اوزان فیزیکی (زمانی) با اوزان مالی (ریالی برآورد) همسان‌سازی و به ۱۰۰٪ در سطوح اصلی تراز گردید.');
  };

  const handleScaleWbsToContractBudget = () => {
    const targetBudget = Number(formData.initialBudget || 0);
    if (targetBudget <= 0) {
      showToast('لطفاً ابتدا «مبلغ اولیه پیمان» را در تب «۲. ارکان، مبالغ و کسورات قانونی» وارد نمایید.', 'warning');
      return;
    }
    const current = [...(formData.wbsScheduleMapping || [])];
    if (current.length === 0) return;
    const normalized = normalizeHierarchicalItems(current);
    const scaled = normalized.map(r => {
      const w = Number(r.weightPercent || 0);
      const newAmt = Math.round(targetBudget * (w / 100));
      const qty = Number(r.quantity || 1) || 1;
      return {
        ...r,
        allocatedAmount: newAmt,
        unitPrice: Math.round(newAmt / qty),
        weightPercent: w
      };
    });
    syncUnifiedWbsCbsAndEstimates(scaled, { persistStores: true });
    setWbsUploadSuccessMsg(`مبالغ برآورد، ساختار شکست (WBS/CBS) و اوزان فیزیکی متناسب با سقف بودجه اولیه پیمان (${targetBudget.toLocaleString('fa-IR')} ${formData.currency || 'تومان'}) تراز شدند (جمع سطوح اصلی: ۱۰۰٪).`);
  };

  const handleGenerateScheduleFromCbs = () => {
    const allLists = formData.priceLists || [];
    if (allLists.length === 0) {
      handleLoadDefaultCBS();
      return;
    }
    const targetPl = allLists.find(p => p.id === expandedPlId) || allLists[0];
    const items = targetPl?.items || [];
    if (items.length === 0) {
      handleLoadDefaultCBS();
      return;
    }
    const baseStart = formData.startDate || '1403/01/15';
    const baseEnd = formData.endDate || '1403/12/29';
    const autoDays = calculateShamsiDayDiff(baseStart, baseEnd) || 180;

    const rawMapped: CbsMappingItem[] = items.map((it, idx) => {
      const existing = (formData.wbsScheduleMapping || []).find(w => String(w.cbsCode).trim() === String(it.code).trim());
      const qty = Number(it.quantity || 1) || 1;
      const amt = Number(it.price || 0);
      const sDate = existing?.baselineStartDate || baseStart;
      const eDate = existing?.baselineEndDate || baseEnd;
      return {
        cbsCode: String(it.code || `0${idx + 1}`).trim(),
        description: it.description || `فعالیت ${it.code}`,
        unit: it.unit || 'پروژه',
        quantity: qty,
        unitPrice: Math.round(amt / qty),
        allocatedAmount: amt,
        weightPercent: Number(it.weightPercent || 0),
        baselineStartDate: sDate,
        baselineEndDate: eDate,
        durationDays: calculateShamsiDayDiff(sDate, eDate) || autoDays,
        itemType: inferRowItemType(it.code, it.description),
        costCategory: inferRowCostCategory(it.code, it.description)
      };
    });

    const mapped = normalizeHierarchicalItems(rawMapped);
    syncUnifiedWbsCbsAndEstimates(mapped, { persistStores: true });
    setWbsUploadSuccessMsg(`تعداد ${mapped.length} ردیف در جدول یکپارچه ساختار شکست (WBS/CBS)، برآورد و زمان‌بندی همگام‌سازی گردید (جمع اوزان سطوح اصلی: ۱۰۰٪).`);
  };

  const handleExportWbsScheduleExcel = () => {
    if (formData.contractType === 'فهرست بهایی' && unifiedViewMode === 'BOQ_CBS') {
      exportUnitPriceBoqToExcel(uploadedEstimateItems, formData, false);
      return;
    }
    const list = formData.wbsScheduleMapping || [];
    if (list.length === 0) return;
    exportStandardWbsScheduleToExcel(list, formData, false);
  };

  // 9. Tab 6 (National Price Lists Library) Interactive Helpers
  const handleDownloadPriceListTemplate = () => {
    const sample = [
      { 'کد ردیف (Item Code)': '010101', 'شرح ردیف فهرست بها (Description)': 'تخریب بناهای خشتی و گلی و حمل نخاله', 'واحد (Unit)': 'مترمکعب', 'بهای واحد - ریال (Unit Price)': 685000 },
      { 'کد ردیف (Item Code)': '020301', 'شرح ردیف فهرست بها (Description)': 'خاکبرداری در زمین‌های درجه ۲ و ۳ با ماشین', 'واحد (Unit)': 'مترمکعب', 'بهای واحد - ریال (Unit Price)': 420000 },
      { 'کد ردیف (Item Code)': '080102', 'شرح ردیف فهرست بها (Description)': 'تهیه و اجرای بتن مسلح با عیار ۳۵۰ کیلوگرم سیمان', 'واحد (Unit)': 'مترمکعب', 'بهای واحد - ریال (Unit Price)': 48500000 },
      { 'کد ردیف (Item Code)': '090101', 'شرح ردیف فهرست بها (Description)': 'تهیه و ساخت اسکلت فلزی از نیمرخ‌های نوردشده', 'واحد (Unit)': 'کیلوگرم', 'بهای واحد - ریال (Unit Price)': 590000 }
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'فهرست_بها_پایه');
    ws['!cols'] = [{ wch: 18 }, { wch: 48 }, { wch: 14 }, { wch: 24 }];
    XLSX.writeFile(wb, 'Standard_PriceList_Template.xlsx');
  };

  const handleLoadStandardNationalPriceList = (disciplineKey: string) => {
    const year = plYearInput.trim() || '1403';
    const presets: Record<string, { title: string; items: PriceListItem[] }> = {
      'ABNIEH': {
        title: 'فهرست بهای واحد پایه رشته ابنیه',
        items: [
          { code: '010101', description: 'تخریب بناهای خشتی و گلی و دیوارهای آجری', unit: 'مترمکعب', quantity: 1, weightPercent: 0, price: 685000 },
          { code: '020101', description: 'عملیات خاکی و پی‌کنی در زمین‌های معمولی با دست یا ماشین', unit: 'مترمکعب', quantity: 1, weightPercent: 0, price: 940000 },
          { code: '050101', description: 'قالب‌بندی فونداسیون و سازه‌های بتنی با قالب فلزی', unit: 'مترمربع', quantity: 1, weightPercent: 0, price: 3200000 },
          { code: '070102', description: 'تهیه، برش، خم و کارگذاری آرماتور آجدار در فونداسیون و اسکلت', unit: 'کیلوگرم', quantity: 1, weightPercent: 0, price: 365000 },
          { code: '080103', description: 'تهیه و اجرای بتن با عیار ۳۵۰ کیلوگرم سیمان در مترمکعب سازه', unit: 'مترمکعب', quantity: 1, weightPercent: 0, price: 48500000 },
          { code: '090101', description: 'تهیه، ساخت و نصب اسکلت فلزی جوشی و پیچ و مهره‌ای', unit: 'کیلوگرم', quantity: 1, weightPercent: 0, price: 590000 },
          { code: '110101', description: 'دیوارچینی با آجر سفالی و بلوک لیکا به همراه ملات ماسه سیمان', unit: 'مترمربع', quantity: 1, weightPercent: 0, price: 4100000 },
          { code: '180101', description: 'اندودکاری، گچ‌کاری و سفیدکاری سطوح داخلی', unit: 'مترمربع', quantity: 1, weightPercent: 0, price: 2450000 }
        ]
      },
      'MECH': {
        title: 'فهرست بهای واحد پایه رشته تاسیسات مکانیکی',
        items: [
          { code: '010201', description: 'تهیه و نصب لوله‌های فولادی سیاه و گالوانیزه بدون درز', unit: 'مترطول', quantity: 1, weightPercent: 0, price: 5800000 },
          { code: '020104', description: 'تهیه و نصب لوله‌های پنج‌لایه و پلی‌پروپیلن آبرسانی', unit: 'مترطول', quantity: 1, weightPercent: 0, price: 1950000 },
          { code: '050101', description: 'تهیه و نصب شیرآلات چدنی و برنجی صنعتی و ساختمانی', unit: 'عدد', quantity: 1, weightPercent: 0, price: 14500000 },
          { code: '090101', description: 'ساخت و نصب کانال‌های گالوانیزه هوا و سیستم تهویه مطبوع', unit: 'کیلوگرم', quantity: 1, weightPercent: 0, price: 820000 },
          { code: '120101', description: 'تهیه و نصب پمپ‌های سانتریفیوژ و بوسترپمپ آبرسانی و آتش‌نشانی', unit: 'دستگاه', quantity: 1, weightPercent: 0, price: 185000000 }
        ]
      },
      'ELEC': {
        title: 'فهرست بهای واحد پایه رشته تاسیسات برقی',
        items: [
          { code: '010101', description: 'تهیه و نصب لوله‌های فولادی و PVC برق‌رسانی توکار و روکار', unit: 'مترطول', quantity: 1, weightPercent: 0, price: 980000 },
          { code: '020102', description: 'سیم‌کشی و کابل‌کشی فشار ضعیف با هادی مسی افشان و مفتولی', unit: 'مترطول', quantity: 1, weightPercent: 0, price: 2650000 },
          { code: '040101', description: 'تهیه و نصب چراغ‌های روشنایی صنعتی و اداری LED', unit: 'عدد', quantity: 1, weightPercent: 0, price: 8400000 },
          { code: '070101', description: 'تهیه، مونتاژ و نصب تابلوهای برق توزیع و قدرت فشار ضعیف', unit: 'مترمربع', quantity: 1, weightPercent: 0, price: 95000000 },
          { code: '110101', description: 'اجرای سیستم شبکه زمین (ارتینگ) و هم‌بندی و صاعقه‌گیر', unit: 'حلقه/متر', quantity: 1, weightPercent: 0, price: 38000000 }
        ]
      },
      'ROAD': {
        title: 'فهرست بهای واحد پایه رشته راه، راه‌آهن و باند فرودگاه',
        items: [
          { code: '020101', description: 'خاکبرداری در زمین‌های معمولی و سنگی مسیر راه', unit: 'مترمکعب', quantity: 1, weightPercent: 0, price: 540000 },
          { code: '030101', description: 'خاکریزی و کوبیدن خاک به صورت لایه‌لایه تا تراکم ۹۵ درصد', unit: 'مترمکعب', quantity: 1, weightPercent: 0, price: 690000 },
          { code: '090101', description: 'تهیه، حمل و پخش قشر زیراساس (Sub-base) شنی و سنگی', unit: 'مترمکعب', quantity: 1, weightPercent: 0, price: 3200000 },
          { code: '100101', description: 'تهیه، حمل و پخش قشر اساس (Base) شکسته سنگی', unit: 'مترمکعب', quantity: 1, weightPercent: 0, price: 4500000 },
          { code: '110201', description: 'تهیه و پخش آسفالت گرم قشرهای بیندر و توپکا با فینیشر', unit: 'تن', quantity: 1, weightPercent: 0, price: 16500000 }
        ]
      },
      'WATER': {
        title: 'فهرست بهای واحد پایه رشته خطوط انتقال آب و شبکه‌های فاضلاب',
        items: [
          { code: '010101', description: 'حفر ترانشه لوله‌گذاری در زمین‌های دج و سست و تحکیم بستر', unit: 'مترمکعب', quantity: 1, weightPercent: 0, price: 890000 },
          { code: '020101', description: 'تهیه، حمل، ریسیدن و نصب لوله‌های پلی‌اتیلن و چدن داکتیل', unit: 'مترطول', quantity: 1, weightPercent: 0, price: 12400000 },
          { code: '040101', description: 'احداث حوضچه‌های شیرآلات و منهول‌های بتنی پیش‌ساخته و درجا', unit: 'عدد', quantity: 1, weightPercent: 0, price: 78000000 },
          { code: '060101', description: 'آزمایش هیدرواستاتیک خط لوله، شستشو و گندزدایی خط انتقال', unit: 'مترطول', quantity: 1, weightPercent: 0, price: 450000 }
        ]
      }
    };

    const chosen = presets[disciplineKey];
    if (!chosen) return;
    const newPl: PriceList = {
      id: `pl_std_${disciplineKey}_${Date.now()}`,
      title: chosen.title,
      year,
      type: 'فهرست بهایی',
      fileName: `سازمان_برنامه_و_بودجه_${year}.xlsx`,
      uploadDate: new Date().toLocaleDateString('fa-IR'),
      items: chosen.items
    };
    setFormData(prev => ({
      ...prev,
      priceLists: [...(prev.priceLists || []), newPl]
    }));
    setExpandedPlId(newPl.id);
    setCbsUploadSuccessMsg(`«${chosen.title} (سال ${year})» با ${chosen.items.length} سرفصل استاندارد سازمان برنامه و بودجه به پروژه اضافه شد.`);
  };

  const handleAddStructureItemRow = (plId: string) => {
    setFormData(prev => {
      const updated = (prev.priceLists || []).map(pl => {
        if (pl.id !== plId) return pl;
        const curr = pl.items || [];
        const newItem: PriceListItem = {
          code: `0${curr.length + 1}`,
          description: 'ردیف یا فعالیت جدید',
          unit: 'پروژه',
          quantity: 1,
          weightPercent: 5,
          price: 100000000
        };
        return { ...pl, items: [...curr, newItem] };
      });
      if (prev.contractType === 'CBS') {
        const targetId = prev.id;
        setTimeout(() => updateCbsNodesFromProject(targetId, updated), 0);
      }
      return { ...prev, priceLists: updated };
    });
  };

  const handleUpdateStructureItemRow = (plId: string, idx: number, field: keyof PriceListItem, value: any) => {
    setFormData(prev => {
      const updated = (prev.priceLists || []).map(pl => {
        if (pl.id !== plId) return pl;
        const items = [...(pl.items || [])];
        if (!items[idx]) return pl;
        items[idx] = { ...items[idx], [field]: value };
        return { ...pl, items };
      });
      if (prev.contractType === 'CBS') {
        const targetId = prev.id;
        setTimeout(() => updateCbsNodesFromProject(targetId, updated), 0);
      }
      return { ...prev, priceLists: updated };
    });
  };

  const handleRemoveStructureItemRow = (plId: string, idx: number) => {
    setFormData(prev => {
      const updated = (prev.priceLists || []).map(pl => {
        if (pl.id !== plId) return pl;
        const items = (pl.items || []).filter((_, i) => i !== idx);
        return { ...pl, items };
      });
      if (prev.contractType === 'CBS') {
        const targetId = prev.id;
        setTimeout(() => updateCbsNodesFromProject(targetId, updated), 0);
      }
      return { ...prev, priceLists: updated };
    });
  };

  const handleNormalizeCbsStructureWeights = (plId: string) => {
    setFormData(prev => {
      const updated = (prev.priceLists || []).map(pl => {
        if (pl.id !== plId) return pl;
        const items = [...(pl.items || [])];
        if (items.length === 0) return pl;
        const normalized = normalizeHierarchicalItems(items);
        return { ...pl, items: normalized };
      });
      if (prev.contractType === 'CBS') {
        const targetId = prev.id;
        setTimeout(() => updateCbsNodesFromProject(targetId, updated), 0);
      }
      return { ...prev, priceLists: updated };
    });
    setCbsUploadSuccessMsg('درصدهای وزنی فعالیت‌های ساختار شکست به صورت هوشمند نرمال‌سازی شد (جمع سطوح اصلی: ۱۰۰٪ و بدون هیچ ردیف صفر درصد).');
  };

  const handleScaleCbsStructureToBudget = (plId: string) => {
    const targetBudget = Number(formData.initialBudget || 0);
    if (targetBudget <= 0) {
      showToast('لطفاً ابتدا «مبلغ اولیه پیمان» را در تب «۲. ارکان، مبالغ و کسورات قانونی» وارد نمایید.', 'warning');
      return;
    }
    setFormData(prev => {
      const updated = (prev.priceLists || []).map(pl => {
        if (pl.id !== plId) return pl;
        const items = [...(pl.items || [])];
        if (items.length === 0) return pl;
        const normalized = normalizeHierarchicalItems(items);
        const scaled = normalized.map(it => {
          const w = Number(it.weightPercent || 0);
          return {
            ...it,
            price: Math.round(targetBudget * (w / 100)),
            weightPercent: w
          };
        });
        return { ...pl, items: scaled };
      });
      if (prev.contractType === 'CBS') {
        const targetId = prev.id;
        setTimeout(() => updateCbsNodesFromProject(targetId, updated), 0);
      }
      return { ...prev, priceLists: updated };
    });
    setCbsUploadSuccessMsg(`مبالغ برآورد ردیف‌های ساختار شکست متناسب با سقف بودجه اولیه پیمان (${targetBudget.toLocaleString('fa-IR')} ${formData.currency || 'تومان'}) تراز شدند.`);
  };

  const handleTransferPriceListToEstimate = (pl: PriceList) => {
    const items = pl.items || [];
    if (items.length === 0) return;

    if (formData.contractType === 'فهرست بهایی') {
      const disc: DisciplineKey =
        (pl.discipline as DisciplineKey) || detectDisciplineFromText(`${pl.disciplineTitle || ''} ${pl.title || ''}`);
      const discTitle = DISCIPLINE_META[disc]?.shortTitle || 'ابنیه';
      const existingKeySet = new Set(
        uploadedEstimateItems.map(e => `${e.discipline || 'CIVIL'}_${String(e.code || '').trim()}`)
      );
      const targetProjId = String(formData.id || editingProject?.id || 'temp').trim();

      const newBoqItems: EstimateItem[] = items
        .filter(it => !existingKeySet.has(`${disc}_${String(it.code || '').trim()}`))
        .map((it, idx) => {
          const qty = Number(it.quantity || 1) || 1;
          const uPrice = Number(it.price || 0);
          const code = String(it.code || `0101${String(idx + 1).padStart(2, '0')}`).trim();
          return {
            id: `est_${targetProjId}_${disc}_${uploadedEstimateItems.length + idx + 1}_${code.replace(/\W/g, '')}`,
            projectId: targetProjId,
            priceListId: pl.id,
            discipline: disc,
            disciplineTitle: discTitle,
            code,
            itemCode: code,
            description: it.description || '',
            unit: it.unit || 'مترمکعب',
            quantity: qty,
            unitPrice: uPrice,
            total: Math.round(qty * uPrice),
            itemType: inferRowItemType(code, it.description),
            independentCoefficient: 1,
            status: WorkflowStatus.APPROVED_BY_EMPLOYER,
            isFinalFrozen: true
          };
        });

      const combinedBoq = [...uploadedEstimateItems, ...newBoqItems];
      syncBoqEstimateItems(combinedBoq, { persistStores: true, autoGenerateWbsIfEmpty: true });
      setUnifiedViewMode('BOQ_CBS');
      setWbsUploadSuccessMsg(
        `تعداد ${newBoqItems.length.toLocaleString('fa-IR')} ردیف از فهرست بهای «${pl.title}» (رشته ${discTitle}) به جدول برآورد پیمان (BOQ) در تب ۵ منتقل گردید.`
      );
      setActiveModalTab('wbs_schedule');
      return;
    }

    const baseStart = formData.startDate || '1403/01/15';
    const baseEnd = formData.endDate || '1403/12/29';
    const autoDays = calculateShamsiDayDiff(baseStart, baseEnd) || 180;

    const currentWbs = [...(formData.wbsScheduleMapping || [])];
    const existingCodes = new Set(currentWbs.map(w => String(w.cbsCode || '').trim()));

    const newWbsItems: CbsMappingItem[] = items
      .filter(it => !existingCodes.has(String(it.code || '').trim()))
      .map((it, idx) => {
        const qty = Number(it.quantity || 1) || 1;
        const uPrice = Number(it.price || 0);
        const amt = qty * uPrice;
        const code = String(it.code || `0${currentWbs.length + idx + 1}`).trim();
        return {
          cbsCode: code,
          description: it.description || '',
          unit: it.unit || 'واحد',
          quantity: qty,
          unitPrice: uPrice,
          allocatedAmount: amt,
          weightPercent: 0,
          baselineStartDate: baseStart,
          baselineEndDate: baseEnd,
          durationDays: autoDays,
          itemType: inferRowItemType(code, it.description),
          costCategory: inferRowCostCategory(code, it.description)
        };
      });

    const combined = normalizeHierarchicalItems([...currentWbs, ...newWbsItems]);
    syncUnifiedWbsCbsAndEstimates(combined, { persistStores: true });
    setWbsUploadSuccessMsg(`تعداد ${newWbsItems.length} ردیف از «${pl.title}» به میزکار یکپارچه ساختار شکست (WBS/CBS) و زمان‌بندی (تب ۵) منتقل و نرمال‌سازی شد.`);
    setActiveModalTab('wbs_schedule');
  };

  const handleExportStructureExcel = (pl: PriceList) => {
    const rows = (pl.items || []).map((it, idx) => ({
      'ردیف': idx + 1,
      'کد فعالیت / ردیف': it.code,
      'شرح فعالیت / ردیف': it.description,
      'واحد': it.unit,
      'مقدار': it.quantity ?? 1,
      'درصد وزنی (٪)': it.weightPercent ?? 0,
      'مبلغ / بهای واحد': it.price ?? 0
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'ساختار_یا_فهرست_بها');
    XLSX.writeFile(wb, `${(pl.title || 'Structure').replace(/\s+/g, '_')}_${pl.year || '1403'}.xlsx`);
  };

  // 10. Dedicated Unit-Price BOQ Estimate & Budget Application Helpers
  const handleUploadUnitPriceBoqExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingEstimate(true);
    setWbsUploadSuccessMsg(null);
    setEstimateUploadSuccessMsg(null);

    const reader = new FileReader();
    reader.onload = evt => {
      setTimeout(() => {
        try {
          const parsedBoq = parseUnitPriceBoqFromExcel(evt.target?.result as ArrayBuffer, formData);
          syncBoqEstimateItems(parsedBoq, {
            updateBudget: true,
            useCompoundCoeff: true,
            persistStores: true,
            autoGenerateWbsIfEmpty: true
          });
          setBoqPage(1);
          const discSet = new Set(parsedBoq.map(i => i.disciplineTitle || 'ابنیه'));
          const msg = `فایل اکسل برآورد فهرست‌بها با موفقیت بارگذاری شد: ${parsedBoq.length.toLocaleString('fa-IR')} ردیف در ${discSet.size.toLocaleString('fa-IR')} رشته (${Array.from(discSet).join('، ')}) ثبت و با بخش برآورد دفتر فنی همگام‌سازی گردید.`;
          setWbsUploadSuccessMsg(msg);
          setEstimateUploadSuccessMsg(msg);
        } catch (err: any) {
          showToast(`خطا در بارگذاری فایل اکسل برآورد: ${err.message}`, 'error');
        } finally {
          setIsUploadingEstimate(false);
          if (boqFileInputRef.current) boqFileInputRef.current.value = '';
          if (estimateFileInputRef.current) estimateFileInputRef.current.value = '';
        }
      }, 20);
    };
    reader.readAsArrayBuffer(file);
  };

  const handleAddManualEstimateItem = () => {
    if (formData.contractType !== 'فهرست بهایی') {
      handleAddWbsRow();
      return;
    }
    const targetProjId = String(formData.id || editingProject?.id || 'temp').trim();
    const disc: DisciplineKey = boqDisciplineFilter !== 'ALL' ? boqDisciplineFilter : 'CIVIL';
    const discTitle = DISCIPLINE_META[disc]?.shortTitle || 'ابنیه';
    const matchingPl = (formData.priceLists || []).find(
      pl => pl.discipline === disc || detectDisciplineFromText(pl.title || '') === disc
    );
    const nextIdx = uploadedEstimateItems.length + 1;
    const newCode = `0101${String(nextIdx).padStart(2, '0')}`;
    const newItem: EstimateItem = {
      id: `est_${targetProjId}_${disc}_${Date.now()}_${nextIdx}`,
      projectId: targetProjId,
      priceListId: matchingPl?.id,
      discipline: disc,
      disciplineTitle: discTitle,
      code: newCode,
      itemCode: newCode,
      description: `ردیف جدید برآورد فهرست‌بها (${discTitle})`,
      unit: 'مترمکعب',
      quantity: 10,
      unitPrice: 1000000,
      total: 10000000,
      itemType: 'NORMAL',
      independentCoefficient: 1,
      status: WorkflowStatus.APPROVED_BY_EMPLOYER,
      isFinalFrozen: true
    };
    syncBoqEstimateItems([...uploadedEstimateItems, newItem], { persistStores: true });
  };

  const handleUpdateEstimateItem = (idx: number, field: keyof EstimateItem, value: any) => {
    if (formData.contractType !== 'فهرست بهایی') {
      const mapField: Record<string, keyof CbsMappingItem> = {
        code: 'cbsCode',
        description: 'description',
        unit: 'unit',
        quantity: 'quantity',
        unitPrice: 'unitPrice',
        total: 'allocatedAmount',
        itemType: 'itemType'
      };
      const targetField = mapField[field as string];
      if (targetField) {
        handleUpdateWbsRow(idx, targetField, value);
      }
      return;
    }

    const current = [...uploadedEstimateItems];
    if (!current[idx]) return;
    const updatedItem: EstimateItem = { ...current[idx], [field]: value };

    if (field === 'discipline') {
      const disc = value as DisciplineKey;
      updatedItem.discipline = disc;
      updatedItem.disciplineTitle = DISCIPLINE_META[disc]?.shortTitle || 'ابنیه';
      const matchingPl = (formData.priceLists || []).find(
        pl => pl.discipline === disc || detectDisciplineFromText(pl.title || '') === disc
      );
      if (matchingPl) updatedItem.priceListId = matchingPl.id;
    }

    if (field === 'code') {
      const cleanC = toEnglishDigitsStr(String(value || '')).trim();
      updatedItem.code = cleanC;
      updatedItem.itemCode = cleanC;
      updatedItem.itemType = inferRowItemType(cleanC, updatedItem.description, updatedItem.itemType);

      // Auto-lookup from project's priceLists for matching discipline & code
      const baseCode = cleanC.replace(/\*/g, '');
      const candidatePls = (formData.priceLists || []).filter(
        pl => !updatedItem.discipline || pl.discipline === updatedItem.discipline || detectDisciplineFromText(pl.title || '') === updatedItem.discipline
      );
      const searchPls = candidatePls.length > 0 ? candidatePls : (formData.priceLists || []);
      for (const pl of searchPls) {
        const found = (pl.items || []).find(it => toEnglishDigitsStr(String(it.code || '')).replace(/\*/g, '').trim() === baseCode);
        if (found) {
          updatedItem.description = found.description || updatedItem.description;
          updatedItem.unit = found.unit || updatedItem.unit;
          if (found.price && found.price > 0) {
            updatedItem.unitPrice = Number(found.price);
          }
          updatedItem.priceListId = pl.id;
          break;
        }
      }
    }

    const qty = Number(updatedItem.quantity ?? 0);
    const uPrice = Number(updatedItem.unitPrice ?? 0);
    updatedItem.total = Math.round(qty * uPrice);

    current[idx] = updatedItem;
    syncBoqEstimateItems(current, { persistStores: true });
  };

  const handleRemoveEstimateItem = (idx: number) => {
    if (formData.contractType !== 'فهرست بهایی') {
      handleRemoveWbsRow(idx);
      return;
    }
    const updated = uploadedEstimateItems.filter((_, i) => i !== idx);
    syncBoqEstimateItems(updated, { persistStores: true });
  };

  const handleApplyEstimateToInitialBudget = (useCompound: boolean) => {
    if (formData.contractType === 'فهرست بهایی' && uploadedEstimateItems.length > 0) {
      const baseSum = uploadedEstimateItems.reduce(
        (s, it) => s + Math.round(Number(it.quantity || 0) * Number(it.unitPrice || 0)),
        0
      );
      if (baseSum <= 0) return;
      const withMultSum = uploadedEstimateItems.reduce(
        (s, it) =>
          s +
          Math.round(
            Number(it.quantity || 0) *
              Number(it.unitPrice || 0) *
              getEstimateItemMultiplier(it, formData)
          ),
        0
      );
      const finalAmt = useCompound ? withMultSum : baseSum;
      setFormData(prev => ({
        ...prev,
        baseBudget: baseSum,
        initialBudget: finalAmt
      }));
      setWbsUploadSuccessMsg(
        `مبلغ ${finalAmt.toLocaleString('fa-IR')} (${
          useCompound
            ? 'با اعمال ضرایب موثر هر دفترچه، ضریب فصول و ضرایب ردیف‌های ستاره‌دار'
            : 'جمع پایه برآورد فهرست‌بها'
        }) در مبلغ اولیه قرارداد ثبت گردید.`
      );
      return;
    }

    const list = formData.wbsScheduleMapping || [];
    const baseSum = calculateWbsMainBudgetSum(list);
    if (baseSum <= 0) return;
    const mult = useCompound ? getCompoundContractCoefficient(formData) : 1;
    const finalAmt = Math.round(baseSum * mult);
    setFormData(prev => ({
      ...prev,
      baseBudget: baseSum,
      initialBudget: finalAmt
    }));
    setWbsUploadSuccessMsg(`مبلغ ${finalAmt.toLocaleString('fa-IR')} (${useCompound ? `با اعمال ضریب ترکیبی پیمان ${mult}` : 'جمع پایه سطوح اصلی برآورد/ساختار شکست'}) به عنوان مبلغ اولیه قرارداد ثبت شد.`);
  };

  const handleExportEstimateExcel = () => {
    if (formData.contractType === 'فهرست بهایی') {
      exportUnitPriceBoqToExcel(uploadedEstimateItems, formData, false);
      return;
    }
    handleExportWbsScheduleExcel();
  };

  const handleSaveEditWarranty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingWarranty) return;
    setFormData(prev => {
      const updated = (prev.warranties || []).map(w => w.id === editingWarranty.id ? editingWarranty : w);
      const newAudit = {
        id: `log_${Date.now()}`,
        user: currentUser?.username || 'system',
        action: 'EDIT_WARRANTY',
        details: `اطلاعات ضمانت‌نامه/بیمه‌نامه شماره ${editingWarranty.referenceNumber} ویرایش شد.`,
        date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').substring(0, 5)
      };
      return {
        ...prev,
        warranties: updated,
        auditLogsList: [newAudit, ...(prev.auditLogsList || [])]
      };
    });
    setEditingWarranty(null);
  };

  const handleSaveEditRevision = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRevision) return;
    setFormData(prev => {
      const updated = (prev.revisions || []).map(r => r.id === editingRevision.id ? editingRevision : r);
      const newAudit = {
        id: `log_${Date.now()}`,
        user: currentUser?.username || 'system',
        action: 'EDIT_REVISION',
        details: `سند الحاقیه شماره ${editingRevision.version} ویرایش گردید.`,
        date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').substring(0, 5)
      };
      return {
        ...prev,
        revisions: updated,
        auditLogsList: [newAudit, ...(prev.auditLogsList || [])]
      };
    });
    setEditingRevision(null);
  };

  const handleRealFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const newItems = Array.from(files).map((f, idx) => ({
      id: `att_${Date.now()}_${idx}`,
      name: f.name,
      size: (f.size / (1024 * 1024)).toFixed(2) + ' MB',
      date: new Date().toLocaleDateString('fa-IR'),
      purpose: attachmentPurpose || 'اسناد و مدارک فنی پیمان',
      category: attachmentCategory || 'AGREEMENT',
      url: URL.createObjectURL(f)
    }));

    setFormData(prev => ({
      ...prev,
      attachmentsList: [...newItems, ...(prev.attachmentsList || [])]
    }));
    setAttachmentPurpose('');
  };

  const handleExportAuditPDF = (logsList: any[], titleStr: string, selectedUser: string) => {
    const filtered = selectedUser && selectedUser !== 'ALL' 
      ? logsList.filter(l => l.user === selectedUser)
      : logsList;

    const safeTitle = escapeHtml(titleStr);
    const safeUserFilter = escapeHtml(selectedUser && selectedUser !== 'ALL' ? selectedUser : 'همه کاربران');
    const html = `
      <!DOCTYPE html>
      <html dir="rtl" lang="fa">
      <head>
        <meta charset="utf-8" />
        <title>گزارش سوابق و لاگ حسابرسی - ${safeTitle}</title>
        <style>
          body { font-family: Tahoma, 'IRANSans', Vazir, sans-serif; direction: rtl; padding: 25px; color: #1e293b; background: #fff; }
          .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 12px; margin-bottom: 20px; }
          .header h1 { font-size: 18px; margin: 0 0 6px 0; color: #0f172a; }
          .header p { font-size: 11px; color: #64748b; margin: 0; }
          .meta { display: flex; justify-content: space-between; font-size: 11px; color: #334155; margin-bottom: 15px; background: #f8fafc; padding: 10px 15px; border-radius: 8px; border: 1px solid #e2e8f0; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 11px; }
          th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: right; }
          th { background-color: #f1f5f9; font-weight: bold; color: #0f172a; }
          tr:nth-child(even) { background-color: #f8fafc; }
          .badge { display: inline-block; padding: 2px 6px; background-color: #e2e8f0; border-radius: 4px; font-size: 10px; font-weight: bold; }
          .footer { margin-top: 30px; text-align: center; font-size: 10px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 10px; }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>گزارش لاگ حسابرسی و ردپای امنیتی کاربر (Audit Trail)</h1>
          <p>${safeTitle}</p>
        </div>
        <div class="meta">
          <span><strong>فیلتر کاربر:</strong> ${safeUserFilter}</span>
          <span><strong>تاریخ ثبت خروجی:</strong> ${escapeHtml(new Date().toLocaleDateString('fa-IR'))} - ${escapeHtml(new Date().toLocaleTimeString('fa-IR').substring(0, 5))}</span>
          <span><strong>تعداد رکوردها:</strong> ${filtered.length} مورد</span>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width: 5%;">#</th>
              <th style="width: 20%;">تاریخ و زمان</th>
              <th style="width: 22%;">نام کاربر</th>
              <th style="width: 18%;">نوع اقدام</th>
              <th>شرح و جزئیات دقیق تغییرات</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map((log, index) => `
              <tr>
                <td>${index + 1}</td>
                <td style="font-family: monospace; text-align: center;">${escapeHtml(log.date || '')}</td>
                <td style="font-weight: bold; color: #d97706;">${escapeHtml(log.user || '')}</td>
                <td><span class="badge">${escapeHtml(log.action || '')}</span></td>
                <td>${escapeHtml(log.details || '')}</td>
              </tr>
            `).join('')}
            ${filtered.length === 0 ? `<tr><td colspan="5" style="text-align: center; color: #94a3b8; padding: 20px;">هیچ رکوردی یافت نشد.</td></tr>` : ''}
          </tbody>
        </table>
        <div class="footer">
          این سند به صورت اتوماتیک صادر شده و معتبر می‌باشد.
        </div>
      </body>
      </html>
    `;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setTimeout(() => document.body.removeChild(iframe), 2000);
      }, 300);
    }
  };

  const handleAddWarranty = () => {
    if (!warrantyForm.referenceNumber || !warrantyForm.issuerBank || !warrantyForm.amount) {
      showToast('لطفاً مشخصات اصلی ضمانت‌نامه/بیمه‌نامه (صادرکننده، شماره مرجع و مبلغ) را وارد کنید.', 'warning');
      return;
    }
    const newW: ContractWarranty = {
      id: `w_${Date.now()}`,
      type: warrantyForm.type || 'PERFORMANCE_BOND',
      issuerBank: warrantyForm.issuerBank || '',
      referenceNumber: warrantyForm.referenceNumber || '',
      amount: Number(warrantyForm.amount || 0),
      issueDate: warrantyForm.issueDate || getTodayShamsi(),
      expiryDate: warrantyForm.expiryDate || addDaysToShamsiDate(getTodayShamsi(), 365),
      status: warrantyForm.status || 'ACTIVE',
      description: warrantyForm.description || ''
    };
    setFormData(prev => {
      const updatedWarranties = [...(prev.warranties || []), newW];
      const newAudit = {
        id: `log_${Date.now()}`,
        user: currentUser?.username || 'system',
        action: 'ADD_WARRANTY',
        details: `سند تضمین/بیمه جدید به شماره ${newW.referenceNumber} ثبت گردید.`,
        date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').substring(0, 5)
      };
      return {
        ...prev,
        warranties: updatedWarranties,
        auditLogsList: [newAudit, ...(prev.auditLogsList || [])]
      };
    });
    setWarrantyForm({
      type: 'PERFORMANCE_BOND',
      issuerBank: '',
      referenceNumber: '',
      amount: 0,
      issueDate: '',
      expiryDate: '',
      status: 'ACTIVE',
      description: ''
    });
    setIsAddWarrantyOpen(false);
  };

  const handleRemoveWarranty = (wId: string, refNum: string) => {
    setFormData(prev => {
      const updatedWarranties = (prev.warranties || []).filter(w => w.id !== wId);
      const newAudit = {
        id: `log_${Date.now()}`,
        user: currentUser?.username || 'system',
        action: 'REMOVE_WARRANTY',
        details: `سند تضمین/بیمه شماره ${refNum} حذف گردید.`,
        date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').substring(0, 5)
      };
      return {
        ...prev,
        warranties: updatedWarranties,
        auditLogsList: [newAudit, ...(prev.auditLogsList || [])]
      };
    });
  };

  const handleAddRevision = () => {
    if (!revisionForm.version || !revisionForm.changesDescription) {
      showToast('لطفاً عنوان مصوبه/نسخه و شرح مختصر تغییرات را وارد کنید.', 'warning');
      return;
    }
    const newRev: ContractRevision = {
      id: `rev_${Date.now()}`,
      version: revisionForm.version || '',
      type: revisionForm.type || 'AMENDMENT',
      date: revisionForm.date || getTodayShamsi(),
      approvedDate: revisionForm.approvedDate || getTodayShamsi(),
      changesDescription: revisionForm.changesDescription || '',
      amountDifference: Number(revisionForm.amountDifference || 0),
      durationDifference: Number(revisionForm.durationDifference || 0),
      status: revisionForm.status || 'APPROVED',
      orderNumber: revisionForm.orderNumber || '',
      clauseRef: revisionForm.clauseRef || 'ماده ۲۹ شرایط عمومی پیمان'
    };
    setFormData(prev => {
      const updatedRevs = [...(prev.revisions || []), newRev];
      const newAudit = {
        id: `log_${Date.now()}`,
        user: currentUser?.username || 'system',
        action: 'ADD_REVISION',
        details: `سند مصوبه جدید "${newRev.version}" (${newRev.clauseRef}) ثبت گردید.`,
        date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').substring(0, 5)
      };
      return {
        ...prev,
        revisions: updatedRevs,
        auditLogsList: [newAudit, ...(prev.auditLogsList || [])]
      };
    });
    setRevisionForm({
      version: '',
      type: 'AMENDMENT',
      date: '',
      approvedDate: '',
      changesDescription: '',
      amountDifference: 0,
      durationDifference: 0,
      status: 'APPROVED',
      orderNumber: '',
      clauseRef: 'ماده ۲۹ شرایط عمومی پیمان'
    });
    setIsAddRevisionOpen(false);
  };

  const handleRemoveRevision = (revId: string, versionStr: string) => {
    setFormData(prev => {
      const updatedRevs = (prev.revisions || []).filter(r => r.id !== revId);
      const newAudit = {
        id: `log_${Date.now()}`,
        user: currentUser?.username || 'system',
        action: 'REMOVE_REVISION',
        details: `سند مصوبه "${versionStr}" از لیست سوابق حذف گردید.`,
        date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').substring(0, 5)
      };
      return {
        ...prev,
        revisions: updatedRevs,
        auditLogsList: [newAudit, ...(prev.auditLogsList || [])]
      };
    });
  };

  useEffect(() => {
    const serialized = JSON.stringify(projects);
    if (localStorage.getItem('hamyar_projects') !== serialized) {
      localStorage.setItem('hamyar_projects', serialized);
    }
  }, [projects]);

  // Listen for external CBS / Statement / Sync updates so Contract Management stays in live sync across logins & users
  useEffect(() => {
    const handleExternalSync = () => {
      try {
        const saved = localStorage.getItem('hamyar_projects');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            setProjects(prev => JSON.stringify(prev) === saved ? prev : parsed);
          }
        }
      } catch {}
      setStorageTick(t => t + 1);
    };
    const events = [
      'cbs-nodes-updated',
      'cbs-statements-updated',
      'cbs-contracts-updated',
      'statements-updated',
      'wbs-updated',
      'projects-updated',
      'hamyar_database_restored',
      'hamyar_remote_sync_completed',
      'storage',
    ];
    events.forEach(ev => window.addEventListener(ev, handleExternalSync));
    return () => {
      events.forEach(ev => window.removeEventListener(ev, handleExternalSync));
    };
  }, []);

  const handleAddHierarchyItem = (field: 'areas' | 'zones' | 'facilities' | 'disciplines' | 'systems' | 'subsystems' | 'projectCodes' | 'costCenters', value: string, setValue: (v: string) => void) => {
    if (!value.trim()) return;
    const currentList = formData[field] || [];
    if (!currentList.includes(value.trim())) {
      const updated = [...currentList, value.trim()];
      setFormData(prev => {
        const next = { ...prev, [field]: updated };
        const newAudit = {
          id: `log_${Date.now()}`,
          user: currentUser?.username || 'system',
          action: 'ADD_PBS_ITEM',
          details: `آیتم "${value.trim()}" به ساختار ${field} اضافه شد.`,
          date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').substring(0, 5)
        };
        next.auditLogsList = [newAudit, ...(prev.auditLogsList || [])];
        return next;
      });
    }
    setValue('');
  };

  const handleRemoveHierarchyItem = (field: 'areas' | 'zones' | 'facilities' | 'disciplines' | 'systems' | 'subsystems' | 'projectCodes' | 'costCenters', indexToRemove: number, itemValue: string) => {
    const currentList = formData[field] || [];
    const updated = currentList.filter((_, idx) => idx !== indexToRemove);
    setFormData(prev => {
      const next = { ...prev, [field]: updated };
      const newAudit = {
        id: `log_${Date.now()}`,
        user: currentUser?.username || 'system',
        action: 'REMOVE_PBS_ITEM',
        details: `آیتم "${itemValue}" از ساختار ${field} حذف شد.`,
        date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').substring(0, 5)
      };
      next.auditLogsList = [newAudit, ...(prev.auditLogsList || [])];
      return next;
    });
  };

  const handleAddNote = () => {
    if (!newNote.trim()) return;
    const newNoteObj = {
      id: `note_${Date.now()}`,
      author: currentUser?.fullName || currentUser?.username || 'system',
      text: newNote.trim(),
      date: new Date().toLocaleDateString('fa-IR')
    };
    setFormData(prev => {
      const next = {
        ...prev,
        notesList: [newNoteObj, ...(prev.notesList || [])]
      };
      const newAudit = {
        id: `log_${Date.now()}`,
        user: currentUser?.username || 'system',
        action: 'ADD_NOTE',
        details: 'یک یادداشت جدید برای پروژه ثبت شد.',
        date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').substring(0, 5)
      };
      next.auditLogsList = [newAudit, ...(prev.auditLogsList || [])];
      return next;
    });
    setNewNote('');
  };

  const handleAddAttachmentSim = (fileName: string) => {
    const newAtt = {
      id: `att_${Date.now()}`,
      name: fileName,
      size: '1.2 MB',
      date: new Date().toLocaleDateString('fa-IR')
    };
    setFormData(prev => {
      const next = {
        ...prev,
        attachmentsList: [...(prev.attachmentsList || []), newAtt]
      };
      const newAudit = {
        id: `log_${Date.now()}`,
        user: currentUser?.username || 'system',
        action: 'ADD_ATTACHMENT',
        details: `پیوست "${fileName}" به پروژه اضافه شد.`,
        date: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR').substring(0, 5)
      };
      next.auditLogsList = [newAudit, ...(prev.auditLogsList || [])];
      return next;
    });
  };

  const handleOpenModal = (project: Project | null) => {
    let freshProject = project;
    if (project?.id) {
      try {
        const storedRaw = localStorage.getItem('hamyar_projects');
        if (storedRaw) {
          const parsed = JSON.parse(storedRaw);
          if (Array.isArray(parsed)) {
            const found = parsed.find((p: any) => String(p.id).trim() === String(project.id).trim());
            if (found) freshProject = found;
          }
        }
      } catch {}
    }

    setEditingProject(freshProject);

    if (freshProject?.id) {
      localStorage.setItem('hamyar_selected_project_id', freshProject.id);
      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(new CustomEvent('project-changed', { detail: { projectId: freshProject.id } }));
    }

    setIsSmartWizardOpen(true);
    return;

    let projectEst: EstimateItem[] = [];
    if (project) {
      try {
        const existingRaw = localStorage.getItem('hamyar_estimates');
        if (existingRaw) {
          const allEst = JSON.parse(existingRaw);
          if (Array.isArray(allEst)) {
            projectEst = allEst.filter((e: any) => String(e.projectId) === String(project.id));
          }
        }
      } catch (err) {
        projectEst = [];
      }
    }

    const baseStart = project?.startDate || '1403/01/15';
    const baseEnd = project?.endDate || '1403/12/29';
    const defaultDur = calculateShamsiDayDiff(baseStart, baseEnd) || 180;

    let initialWbs: CbsMappingItem[] = [];
    if (project) {
      if (project.wbsScheduleMapping && project.wbsScheduleMapping.length > 0) {
        // Merge any employer-approved quantity/unitPrice updates from Technical Office (hamyar_estimates) back into initialWbs
        const approvedEstMap = new Map<string, EstimateItem>();
        projectEst
          .filter(e => e.isFinalFrozen || e.status === WorkflowStatus.APPROVED_BY_EMPLOYER || (e.status as any) === 'APPROVED')
          .forEach(e => {
            if (e.code) approvedEstMap.set(String(e.code).trim(), e);
          });
        initialWbs = project.wbsScheduleMapping.map(w => {
          const matchedEst = approvedEstMap.get(String(w.cbsCode).trim());
          if (matchedEst) {
            approvedEstMap.delete(String(w.cbsCode).trim());
            const qty = Number(matchedEst.quantity ?? w.quantity ?? 1);
            const up = Number(matchedEst.unitPrice ?? w.unitPrice ?? 0);
            return {
              ...w,
              quantity: qty,
              unitPrice: up,
              allocatedAmount: qty > 0 && up > 0 ? Math.round(qty * up) : Number(w.allocatedAmount || 0),
              itemType: matchedEst.itemType || w.itemType
            };
          }
          return w;
        });
      } else if (project.cbsMapping && project.cbsMapping.length > 0) {
        initialWbs = project.cbsMapping;
      } else if (projectEst.length > 0) {
        initialWbs = normalizeHierarchicalItems(
          projectEst.map((e, idx) => {
            const qty = Number(e.quantity || 1) || 1;
            const uPrice = Number(e.unitPrice || 0);
            const amt = Number(e.total || qty * uPrice);
            return {
              cbsCode: String(e.code || `0${idx + 1}`).trim(),
              description: e.description || `ردیف ${e.code}`,
              unit: e.unit || 'پروژه',
              quantity: qty,
              unitPrice: uPrice || Math.round(amt / qty),
              allocatedAmount: amt,
              weightPercent: 0,
              baselineStartDate: baseStart,
              baselineEndDate: baseEnd,
              durationDays: defaultDur,
              itemType: e.itemType || inferRowItemType(e.code, e.description),
              costCategory: inferRowCostCategory(e.code, e.description)
            };
          })
        );
      } else if (project.priceLists && project.priceLists.length > 0 && (project.contractType === 'CBS' || project.contractType === 'COST_PLUS')) {
        const cbsPl = project.priceLists[0];
        if (cbsPl && cbsPl.items && cbsPl.items.length > 0) {
          initialWbs = normalizeHierarchicalItems(
            cbsPl.items.map((it, idx) => {
              const qty = Number(it.quantity || 1) || 1;
              const amt = Number(it.price || 0);
              return {
                cbsCode: String(it.code || `0${idx + 1}`).trim(),
                description: it.description || `فعالیت ${it.code}`,
                unit: it.unit || 'پروژه',
                quantity: qty,
                unitPrice: Math.round(amt / qty),
                allocatedAmount: amt,
                weightPercent: Number(it.weightPercent || 0),
                baselineStartDate: baseStart,
                baselineEndDate: baseEnd,
                durationDays: defaultDur,
                itemType: inferRowItemType(it.code, it.description),
                costCategory: inferRowCostCategory(it.code, it.description)
              };
            })
          );
        }
      }
    }

    // Enrich initialWbs with itemType, costCategory, financialWeightPercent, and CPM network metrics
    const estByCode = new Map<string, EstimateItem>();
    projectEst.forEach(e => {
      if (e.code) estByCode.set(String(e.code).trim(), e);
    });

    const mainBudgetSum = calculateWbsMainBudgetSum(initialWbs);
    const preCpmWbs: CbsMappingItem[] = initialWbs.map((row, idx) => {
      const code = String(row.cbsCode || `0${idx + 1}`).trim();
      const matchedEst = estByCode.get(code);
      const amt = Number(row.allocatedAmount || 0);
      const finW = mainBudgetSum > 0 && amt > 0
        ? Number(((amt / mainBudgetSum) * 100).toFixed(2))
        : Number(row.financialWeightPercent ?? row.weightPercent ?? 0);
      const disc: DisciplineKey =
        (row.discipline as DisciplineKey) ||
        (matchedEst?.discipline as DisciplineKey) ||
        detectDisciplineFromText(`${row.disciplineTitle || ''} ${row.description || ''}`);
      return {
        ...row,
        cbsCode: code,
        discipline: disc,
        disciplineTitle: row.disciplineTitle || matchedEst?.disciplineTitle || DISCIPLINE_META[disc]?.shortTitle || 'ابنیه',
        financialWeightPercent: finW,
        itemType: row.itemType || matchedEst?.itemType || inferRowItemType(code, row.description),
        costCategory: row.costCategory || inferRowCostCategory(code, row.description)
      };
    });

    const enrichedWbs = calculateCpmNetwork(preCpmWbs, baseStart, baseEnd, false);

    // For Unit-Price contracts ('فهرست بهایی'), prioritize actual BOQ estimates from hamyar_estimates (or project.boqEstimateItems)
    // so discipline, priceListId, and independentCoefficient are never overwritten by WBS summary rows!
    const isUnitPriceProj = !project || project.contractType === 'فهرست بهایی';
    let hydratedEstimates: EstimateItem[] = [];

    if (project) {
      if (isUnitPriceProj && projectEst.length > 0) {
        hydratedEstimates = projectEst.map(e => {
          const disc: DisciplineKey =
            (e.discipline as DisciplineKey) || detectDisciplineFromText(`${e.disciplineTitle || ''} ${e.description || ''}`);
          return {
            ...e,
            discipline: disc,
            disciplineTitle: e.disciplineTitle || DISCIPLINE_META[disc]?.shortTitle || 'ابنیه',
            independentCoefficient: Number(e.independentCoefficient ?? 1) || 1
          };
        });
      } else if (isUnitPriceProj && project.boqEstimateItems && project.boqEstimateItems.length > 0) {
        hydratedEstimates = project.boqEstimateItems;
      } else if (enrichedWbs.length > 0) {
        const wbsHier = analyzeWbsHierarchy(enrichedWbs);
        const leafRows = enrichedWbs.filter((_, idx) => !wbsHier[idx] || wbsHier[idx].childIndices.length === 0);
        hydratedEstimates = leafRows.map((r, i) => ({
          id: `est_sync_${project.id || 'temp'}_${i}_${r.cbsCode}`,
          projectId: String(project.id || 'temp'),
          discipline: r.discipline || 'CIVIL',
          disciplineTitle: r.disciplineTitle || 'ابنیه',
          code: r.cbsCode,
          itemCode: r.cbsCode,
          description: r.description || '',
          unit: r.unit || 'پروژه',
          quantity: Number(r.quantity || 1),
          unitPrice: Number(r.unitPrice || 0),
          total: Number(r.allocatedAmount || 0),
          status: WorkflowStatus.APPROVED_BY_EMPLOYER,
          itemType: r.itemType || 'NORMAL',
          independentCoefficient: Number(r.independentCoefficient ?? 1) || 1,
          isFinalFrozen: true
        }));
      } else {
        hydratedEstimates = projectEst;
      }
    }

    const cleanedPriceLists = project?.priceLists
      ? (project.contractType === 'فهرست بهایی' || project.contractType === 'LUMP_SUM')
        ? project.priceLists.filter(pl => pl.fileName !== 'Unified_WBS_CBS.xlsx' && !String(pl.id || '').startsWith('cbs_unified_'))
        : project.priceLists
      : [];

    setFormData(project ? { 
      ...project,
      priceLists: cleanedPriceLists,
      boqEstimateItems: hydratedEstimates,
      wbsScheduleMapping: enrichedWbs,
      cbsMapping: enrichedWbs
    } : { 
      ...initialFormState, 
      id: Math.random().toString(36).substr(2, 9),
      boqEstimateItems: [],
      wbsScheduleMapping: [],
      cbsMapping: []
    });

    setUploadedEstimateItems(project ? hydratedEstimates : []);
    setWbsUploadSuccessMsg(null);
    setCbsUploadSuccessMsg(null);
    setPlTitleInput('');
    setPlYearInput('1403');
    setUnifiedViewMode('BOQ_CBS');
    setUnitPriceWizardStep(1);
    setWbsLevelFilter('ALL');
    setEstimateTypeFilter('ALL');
    setBoqDisciplineFilter('ALL');
    setBoqPage(1);
    setWbsPage(1);
    setStructurePage(1);
    setActiveModalTab('info');
    setIsModalOpen(true);
    if (project && project.priceLists && project.priceLists.length > 0) {
      setExpandedPlId(project.priceLists[0].id);
    } else {
      setExpandedPlId(null);
    }
    setEstimateUploadSuccessMsg(null);
    setEstimateTitleInput('');
    setEstimateYearInput('1403');
  };

  const handleEstimateUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (formData.contractType === 'فهرست بهایی') {
      handleUploadUnitPriceBoqExcel(event);
      return;
    }
    handleUploadWbsScheduleExcel(event);
  };

  const handlePriceListUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setCbsUploadSuccessMsg(null);
    const reader = new FileReader();

    reader.onload = (e) => {
      // Yield to browser UI thread so loading indicator renders smoothly without freezing
      setTimeout(() => {
        try {
          const data = new Uint8Array(e.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: 'array', dense: true });

          if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
            throw new Error("فایل اکسل خالی است.");
          }

          // Pick the best sheet (if first sheet is a cover page with < 3 rows, pick the sheet with most rows)
          let targetSheetName = workbook.SheetNames[0];
          let rows = XLSX.utils.sheet_to_json(workbook.Sheets[targetSheetName], { header: 1, defval: '' }) as any[][];
          if (rows.length < 3 && workbook.SheetNames.length > 1) {
            for (const sName of workbook.SheetNames) {
              const candidateRows = XLSX.utils.sheet_to_json(workbook.Sheets[sName], { header: 1, defval: '' }) as any[][];
              if (candidateRows.length > rows.length) {
                rows = candidateRows;
                targetSheetName = sName;
              }
            }
          }

          if (!rows || rows.length === 0) throw new Error("شیت خالی است.");

          // Normalize Persian/Arabic characters (ي -> ی, ك -> ک, ZWNJ -> space, Persian/Arabic digits -> English)
          const normFa = (val: any): string =>
            toEnglishDigitsStr(String(val ?? ''))
              .replace(/[\u064A\u0649]/g, '\u06CC')
              .replace(/\u0643/g, '\u06A9')
              .replace(/\u0629/g, '\u0647')
              .replace(/[\u200C\u200B\u00A0_()[\]{}\-/:،,;]+/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
              .toLowerCase();

          const parseFastNum = (val: any, fallback: number = 0): number => {
            if (val === undefined || val === null || val === '') return fallback;
            if (typeof val === 'number') return isNaN(val) ? fallback : val;
            const str = toEnglishDigitsStr(String(val))
              .replace(/[\u066B\u0639]/g, '.')
              .replace(/[,٬،\s]/g, '')
              .replace(/[^0-9.-]/g, '');
            const num = parseFloat(str);
            return isNaN(num) ? fallback : num;
          };

          // Score candidate rows in the first 50 rows to find the true multi-column table header row
          let headerIndex = -1;
          let bestHeaderScore = 0;
          for (let i = 0; i < Math.min(rows.length, 50); i++) {
            const rowArr = rows[i];
            if (!Array.isArray(rowArr)) continue;
            const nonEmptyCells = rowArr.map(normFa).filter(Boolean);
            // Ignore single-cell banner/title rows like "فهرست بهای واحد پایه رشته ابنیه"
            if (nonEmptyCells.length < 2) continue;

            let score = 0;
            for (const c of nonEmptyCells) {
              if (c.includes('شرح') || c.includes('description') || c.includes('عنوان') || c.includes('موضوع')) score += 3;
              if (c.includes('بها') || c.includes('قیمت') || c.includes('مبلغ') || c.includes('فی') || c.includes('ریال') || c.includes('price') || c.includes('rate')) score += 3;
              if (c.includes('واحد') || c.includes('unit')) score += 2;
              if (c.includes('شماره') || c.includes('کد') || c.includes('ردیف') || c.includes('آیتم') || c.includes('code')) score += 2;
            }
            if (score > bestHeaderScore) {
              bestHeaderScore = score;
              headerIndex = i;
            }
          }

          if (headerIndex === -1) {
            headerIndex = rows.findIndex(r => Array.isArray(r) && r.filter(c => String(c || '').trim() !== '').length >= 2);
            if (headerIndex === -1) headerIndex = 0;
          }

          // Merge with sub-header row (headerIndex + 1) if the next row also contains header labels (e.g. merged 2-row Excel headers)
          const rawHeaderRow = rows[headerIndex] || [];
          const nextRow = rows[headerIndex + 1] || [];
          const nextRowNorm = Array.isArray(nextRow) ? nextRow.map(normFa) : [];
          const isTwoRowHeader = nextRowNorm.some(c =>
            c === 'ریال' || c === 'مبلغ' || c.includes('بهای واحد') || c.includes('بها واحد') || c.includes('قیمت واحد')
          ) && !nextRowNorm.some(c => c.length > 40);

          const maxCols = Math.max(
            rawHeaderRow.length,
            ...rows.slice(headerIndex, Math.min(rows.length, headerIndex + 30)).map(r => (Array.isArray(r) ? r.length : 0))
          );

          const headerRow: string[] = [];
          for (let col = 0; col < maxCols; col++) {
            const topCell = normFa(rawHeaderRow[col]);
            const subCell = isTwoRowHeader ? normFa(nextRow[col]) : '';
            headerRow.push([topCell, subCell].filter(Boolean).join(' ').trim());
          }
          const dataStartRow = isTwoRowHeader ? headerIndex + 2 : headerIndex + 1;

          const findColIdx = (
            includeTerms: string[],
            excludeTerms: string[] = [],
            takenCols: number[] = []
          ): number => {
            const normInc = includeTerms.map(normFa).filter(Boolean);
            const normExc = excludeTerms.map(normFa).filter(Boolean);

            // Pass 1: exact match on any term
            const exactIdx = headerRow.findIndex((h, idx) => {
              if (!h || takenCols.includes(idx)) return false;
              if (normExc.some(ex => h.includes(ex))) return false;
              return normInc.some(inc => h === inc);
            });
            if (exactIdx !== -1) return exactIdx;

            // Pass 2: header cell contains term (NEVER check term.includes(h) so 'واحد' never matches 'بهای واحد'!)
            return headerRow.findIndex((h, idx) => {
              if (!h || takenCols.includes(idx)) return false;
              if (normExc.some(ex => h.includes(ex))) return false;
              return normInc.some(inc => h.includes(inc));
            });
          };

          // 1. Find Description column first
          const descIdx = findColIdx(
            ['شرح ردیف', 'شرح آیتم', 'شرح عملیات', 'شرح فهرست', 'شرح', 'description', 'عنوان', 'موضوع', 'فعالیت'],
            ['کد', 'بهای واحد', 'قیمت واحد']
          );
          if (descIdx === -1) throw new Error("ستون 'شرح' در فایل اکسل شناسایی نشد.");

          // 2. Find Item Code column (prefer specific item code over generic sequential row number 'ردیف')
          let codeIdx = findColIdx(
            ['شماره ردیف', 'کد ردیف', 'شماره فهرست', 'کد فهرست', 'شماره آیتم', 'کد آیتم', 'کد', 'شماره', 'آیتم', 'code', 'item'],
            ['شرح', 'واحد', 'بها', 'قیمت', 'مبلغ'],
            [descIdx]
          );
          if (codeIdx === -1) {
            codeIdx = findColIdx(['ردیف', 'بند', 'row'], ['شرح', 'واحد', 'بها', 'قیمت', 'مبلغ'], [descIdx]);
          }

          // 3. Find Unit column (strictly excluding any price/amount words so 'بهای واحد' is never picked as unit)
          const unitIdx = findColIdx(
            ['واحد سنجش', 'واحد', 'unit'],
            ['بها', 'بهای', 'قیمت', 'مبلغ', 'فی', 'نرخ', 'ریال', 'تومان', 'ارزش', 'کل', 'پایه', 'price', 'rate', 'cost', 'amount'],
            [descIdx, codeIdx]
          );

          // 4. Find Base Unit Price column
          let priceIdx = findColIdx(
            [
              'بهای واحد پایه',
              'بهای واحد',
              'بها واحد',
              'قیمت واحد',
              'فی واحد',
              'نرخ واحد',
              'بهای پایه',
              'بها پایه',
              'بها',
              'بهای',
              'قیمت',
              'فی',
              'نرخ',
              'مبلغ',
              'ریال',
              'برآورد',
              'هزینه',
              'ارزش',
              'unit price',
              'unitprice',
              'price',
              'rate',
              'amount',
              'budget',
              'cost'
            ],
            ['کد', 'شرح', 'وزن', 'درصد', 'مقدار', 'تعداد'],
            [descIdx, codeIdx, unitIdx]
          );

          const weightIdx = findColIdx(
            ['وزن فیزیکی', 'درصد وزنی', 'وزن', 'درصد', 'سهم', 'weight', 'percent'],
            ['بها', 'قیمت', 'مبلغ'],
            [descIdx, codeIdx, unitIdx, priceIdx]
          );

          const qtyIdx = findColIdx(
            ['مقدار', 'تعداد', 'حجم', 'مقادیر', 'quantity', 'qty', 'count'],
            ['بها', 'قیمت', 'مبلغ', 'واحد'],
            [descIdx, codeIdx, unitIdx, priceIdx, weightIdx]
          );

          // 5. Smart Data-Driven Verification for priceIdx:
          // Check sample rows to verify priceIdx actually contains positive numbers.
          // If priceIdx === -1 or yields only 0s (e.g. merged headers, year header like "1403", or extra empty columns),
          // automatically detect the numeric price column from the data rows!
          const sampleEnd = Math.min(rows.length, dataStartRow + 60);
          const hasPositivePrices = (colIndex: number): { count: number; avg: number } => {
            if (colIndex < 0) return { count: 0, avg: 0 };
            let count = 0;
            let sum = 0;
            for (let r = dataStartRow; r < sampleEnd; r++) {
              const row = rows[r];
              if (!row || !String(row[descIdx] || '').trim()) continue;
              const val = parseFastNum(row[colIndex], 0);
              if (val > 0) {
                count++;
                sum += val;
              }
            }
            return { count, avg: count > 0 ? sum / count : 0 };
          };

          const currentPriceStats = hasPositivePrices(priceIdx);
          if (priceIdx === -1 || currentPriceStats.count === 0) {
            let bestCol = -1;
            let bestScore = 0;
            for (let col = 0; col < maxCols; col++) {
              if (col === descIdx || col === codeIdx || col === unitIdx) continue;
              const stats = hasPositivePrices(col);
              if (stats.count > 0) {
                // Prefer columns that appear after descIdx/unitIdx and have realistic price magnitudes
                const score = stats.count * (stats.avg >= 100 ? 10 : 1);
                if (score > bestScore) {
                  bestScore = score;
                  bestCol = col;
                }
              }
            }
            if (bestCol !== -1) {
              priceIdx = bestCol;
            }
          }

          const items: PriceListItem[] = [];
          const totalRows = rows.length;
          for (let i = dataStartRow; i < totalRows; i++) {
            const row = rows[i];
            if (!row || row.length === 0) continue;

            const description = String(row[descIdx] || '').trim();
            if (!description) continue;

            const code = codeIdx !== -1 ? String(row[codeIdx] || '').trim() : String(items.length + 1);
            const unit = unitIdx !== -1 && String(row[unitIdx] || '').trim() ? String(row[unitIdx] || '').trim() : 'واحد';
            const price = priceIdx !== -1 ? parseFastNum(row[priceIdx], 0) : 0;
            const weightPercent = weightIdx !== -1 ? parseFastNum(row[weightIdx], 0) : 0;
            const quantity = qtyIdx !== -1 ? parseFastNum(row[qtyIdx], 1) : 1;

            if (code || price > 0 || description.length > 2) {
              items.push({ code, description, unit, price, weightPercent, quantity });
            }
          }

          if (items.length === 0) {
            throw new Error('هیچ ردیف معتبری استخراج نشد.');
          }

          const isBasePriceListContract = formData.contractType === 'فهرست بهایی' || formData.contractType === 'LUMP_SUM';
          const targetTitle = plTitleInput.trim() || (formData.contractType === 'CBS' ? 'ساختار شکست CBS' : 'فهرست بهای پایه');
          const targetYear = plYearInput.trim() || '1403';
          const newPriceList: PriceList = {
            id: `pl_${Date.now()}`,
            title: targetTitle,
            year: targetYear,
            type: isBasePriceListContract ? 'فهرست بهایی' : (formData.contractType || 'فهرست بهایی'),
            fileName: '',
            uploadDate: new Date().toLocaleDateString('fa-IR'),
            items: items,
          };

          setFormData(prev => ({
            ...prev,
            priceLists: [...(prev.priceLists || []), newPriceList]
          }));
          setExpandedPlId(newPriceList.id);
          setStructurePage(1);
          setStructureSearchQuery('');
          setCbsUploadSuccessMsg(`«${targetTitle} (سال ${targetYear})» با ${items.length.toLocaleString('fa-IR')} ردیف با موفقیت بارگذاری شد.`);
          setPlTitleInput('');
        } catch (error: any) {
          console.error("Excel Error:", error);
          showToast(`خطا: ${error.message || 'مشکل در پردازش فایل'}`, 'error');
        } finally {
          setIsUploading(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      }, 20);
    };

    reader.onerror = () => {
      showToast('خطا در خواندن فایل از روی سیستم.', 'error');
      setIsUploading(false);
    };

    reader.readAsArrayBuffer(file);
  };

  const handleLoadDefaultCBS = () => {
    const title = estimateTitleInput.trim() || plTitleInput.trim() || (formData.contractType === 'فهرست بهایی' ? 'برآورد و ساختار شکست استاندارد پیمان' : 'ساختار شکست یکپارچه WBS / CBS');
    const year = estimateYearInput.trim() || plYearInput.trim() || '1403';
    const budget = Number(formData.initialBudget || 0) || 10000000000;

    const defaultHierarchicalRows: CbsMappingItem[] = formData.contractType === 'فهرست بهایی'
      ? [
          { cbsCode: '01', description: 'فصل اول و دوم - عملیات تخریب، خاکبرداری و آماده‌سازی بستر', unit: 'فصل', quantity: 1, unitPrice: Math.round(budget * 0.12), allocatedAmount: Math.round(budget * 0.12), weightPercent: 12, baselineStartDate: '1403/01/15', baselineEndDate: '1403/03/15', durationDays: 60, itemType: 'NORMAL', costCategory: 'عملیات خاکی و زیرسازی' },
          { cbsCode: '01.01', description: 'عملیات تخریب بتن و بناهای قدیمی و حمل نخاله (ردیف ۰۱۰۱۰۱)', unit: 'مترمکعب', quantity: 250, unitPrice: Math.round((budget * 0.04) / 250), allocatedAmount: Math.round(budget * 0.04), weightPercent: 4, baselineStartDate: '1403/01/15', baselineEndDate: '1403/02/10', durationDays: 26, itemType: 'NORMAL', costCategory: 'عملیات خاکی و زیرسازی' },
          { cbsCode: '01.02', description: 'گودبرداری، پی‌کنی و تسطیح ماشینی بستر (ردیف ۰۲۰۳۰۱)', unit: 'مترمکعب', quantity: 1600, unitPrice: Math.round((budget * 0.08) / 1600), allocatedAmount: Math.round(budget * 0.08), weightPercent: 8, baselineStartDate: '1403/02/01', baselineEndDate: '1403/03/15', durationDays: 44, itemType: 'NORMAL', costCategory: 'عملیات خاکی و زیرسازی' },
          { cbsCode: '02', description: 'فصل پنجم تا نهم - عملیات فونداسیون، آرماتوربندی، بتن‌ریزی و اسکلت', unit: 'فصل', quantity: 1, unitPrice: Math.round(budget * 0.45), allocatedAmount: Math.round(budget * 0.45), weightPercent: 45, baselineStartDate: '1403/03/01', baselineEndDate: '1403/08/15', durationDays: 168, itemType: 'NORMAL', costCategory: 'سازه و اسکلت' },
          { cbsCode: '02.01', description: 'تهیه، برش و آرماتوربندی فونداسیون و سقف‌ها (ردیف ۰۷۰۱۰۲)', unit: 'کیلوگرم', quantity: 45000, unitPrice: Math.round((budget * 0.20) / 45000), allocatedAmount: Math.round(budget * 0.20), weightPercent: 20, baselineStartDate: '1403/03/01', baselineEndDate: '1403/07/15', durationDays: 138, itemType: 'NORMAL', costCategory: 'سازه و اسکلت' },
          { cbsCode: '02.02*', description: 'تهیه و اجرای بتن ویژه عیار ۴۰۰ با افزودنی فوق‌روان‌کننده (ستاره‌دار)', unit: 'مترمکعب', quantity: 850, unitPrice: Math.round((budget * 0.25) / 850), allocatedAmount: Math.round(budget * 0.25), weightPercent: 25, baselineStartDate: '1403/03/15', baselineEndDate: '1403/08/15', durationDays: 154, itemType: 'STARRED', costCategory: 'سازه و اسکلت' },
          { cbsCode: '03', description: 'فصل یازدهم تا هجدهم - سفت‌کاری، دیوارچینی و نازک‌کاری ابنیه', unit: 'فصل', quantity: 1, unitPrice: Math.round(budget * 0.23), allocatedAmount: Math.round(budget * 0.23), weightPercent: 23, baselineStartDate: '1403/06/15', baselineEndDate: '1403/11/15', durationDays: 153, itemType: 'NORMAL', costCategory: 'ابنیه و سیویل' },
          { cbsCode: '03.01', description: 'دیوارچینی با بلوک سبک و ملات ماسه‌سیمان (ردیف ۱۱۰۱۰۱)', unit: 'مترمربع', quantity: 1800, unitPrice: Math.round((budget * 0.13) / 1800), allocatedAmount: Math.round(budget * 0.13), weightPercent: 13, baselineStartDate: '1403/06/15', baselineEndDate: '1403/09/15', durationDays: 93, itemType: 'NORMAL', costCategory: 'ابنیه و سیویل' },
          { cbsCode: '03.02', description: 'اندودکاری، کفسازی، کاشی‌کاری و نازک‌کاری داخلی (ردیف ۱۸۰۱۰۱)', unit: 'مترمربع', quantity: 2200, unitPrice: Math.round((budget * 0.10) / 2200), allocatedAmount: Math.round(budget * 0.10), weightPercent: 10, baselineStartDate: '1403/08/15', baselineEndDate: '1403/11/15', durationDays: 91, itemType: 'NORMAL', costCategory: 'ابنیه و سیویل' },
          { cbsCode: '04', description: 'تاسیسات مکانیکی، برقی، تجهیزات فاکتوری و تجهیز کارگاه', unit: 'فصل', quantity: 1, unitPrice: Math.round(budget * 0.20), allocatedAmount: Math.round(budget * 0.20), weightPercent: 20, baselineStartDate: '1403/01/15', baselineEndDate: '1403/12/29', durationDays: 349, itemType: 'NORMAL', costCategory: 'تاسیسات مکانیکی و پایپینگ' },
          { cbsCode: '04.01', description: 'لوله‌کشی، کابل‌کشی و نصب تابلوهای برق و مکانیک', unit: 'مترطول', quantity: 1200, unitPrice: Math.round((budget * 0.12) / 1200), allocatedAmount: Math.round(budget * 0.12), weightPercent: 12, baselineStartDate: '1403/07/01', baselineEndDate: '1403/12/15', durationDays: 165, itemType: 'NORMAL', costCategory: 'تاسیسات برقی و ابزاردقیق' },
          { cbsCode: '04.02-F', description: 'خرید و نصب دیزل‌ژنراتور و بوسترپمپ آتش‌نشانی طبق فاکتور', unit: 'دستگاه', quantity: 2, unitPrice: Math.round((budget * 0.08) / 2), allocatedAmount: Math.round(budget * 0.08), weightPercent: 8, baselineStartDate: '1403/09/01', baselineEndDate: '1403/12/29', durationDays: 118, itemType: 'INVOICE', costCategory: 'تامین تجهیزات و مصالح' }
        ]
      : [
          { cbsCode: '01', description: 'تجهیز کارگاه، مهندسی تفصیلی و آماده‌سازی سایت', unit: 'پروژه', quantity: 1, unitPrice: Math.round(budget * 0.08), allocatedAmount: Math.round(budget * 0.08), weightPercent: 8, baselineStartDate: '1403/01/15', baselineEndDate: '1403/03/15', durationDays: 60, itemType: 'NORMAL', costCategory: 'عمومی و تجهیز کارگاه', milestoneCondition: 'تأیید مدارک مهندسی' },
          { cbsCode: '01.01', description: 'احداث دفاتر کارگاهی، انبارها و شبکه موقت آب و برق', unit: 'مترمربع', quantity: 350, unitPrice: Math.round((budget * 0.05) / 350), allocatedAmount: Math.round(budget * 0.05), weightPercent: 5, baselineStartDate: '1403/01/15', baselineEndDate: '1403/02/20', durationDays: 36, itemType: 'NORMAL', costCategory: 'عمومی و تجهیز کارگاه', milestoneCondition: 'نصب و اجرای کامل' },
          { cbsCode: '01.02', description: 'نقشه‌برداری، مطالعات ژئوتکنیک و نقشه‌های شاپ اجرایی', unit: 'پروژه', quantity: 1, unitPrice: Math.round(budget * 0.03), allocatedAmount: Math.round(budget * 0.03), weightPercent: 3, baselineStartDate: '1403/01/25', baselineEndDate: '1403/03/15', durationDays: 50, itemType: 'NORMAL', costCategory: 'عمومی و تجهیز کارگاه', milestoneCondition: 'تأیید مدارک مهندسی' },
          { cbsCode: '02', description: 'عملیات خاکی، فونداسیون و سازه اصلی بتنی/فلزی', unit: 'مترمکعب', quantity: 2500, unitPrice: Math.round((budget * 0.42) / 2500), allocatedAmount: Math.round(budget * 0.42), weightPercent: 42, baselineStartDate: '1403/02/15', baselineEndDate: '1403/08/15', durationDays: 184, itemType: 'NORMAL', costCategory: 'سازه و اسکلت', milestoneCondition: 'پیشرفت فیزیکی مستمر' },
          { cbsCode: '02.01', description: 'خاکبرداری، تحکیم بستر و اجرای فونداسیون مسلح', unit: 'مترمکعب', quantity: 1100, unitPrice: Math.round((budget * 0.17) / 1100), allocatedAmount: Math.round(budget * 0.17), weightPercent: 17, baselineStartDate: '1403/02/15', baselineEndDate: '1403/05/15', durationDays: 92, itemType: 'NORMAL', costCategory: 'سازه و اسکلت', milestoneCondition: 'نصب و اجرای کامل' },
          { cbsCode: '02.02', description: 'ساخت و نصب اسکلت، سقف‌ها و دیوارهای حائل سازه‌ای', unit: 'مترمکعب', quantity: 1400, unitPrice: Math.round((budget * 0.25) / 1400), allocatedAmount: Math.round(budget * 0.25), weightPercent: 25, baselineStartDate: '1403/05/01', baselineEndDate: '1403/08/15', durationDays: 108, itemType: 'NORMAL', costCategory: 'سازه و اسکلت', milestoneCondition: 'پیشرفت فیزیکی مستمر' },
          { cbsCode: '03', description: 'عملیات ابنیه، معماری و محوطه‌سازی', unit: 'مترمربع', quantity: 3200, unitPrice: Math.round((budget * 0.25) / 3200), allocatedAmount: Math.round(budget * 0.25), weightPercent: 25, baselineStartDate: '1403/06/15', baselineEndDate: '1403/11/15', durationDays: 153, itemType: 'NORMAL', costCategory: 'ابنیه و سیویل', milestoneCondition: 'پیشرفت فیزیکی مستمر' },
          { cbsCode: '03.01', description: 'سفت‌کاری، دیوارچینی، عایق‌کاری و نماسازی', unit: 'مترمربع', quantity: 1800, unitPrice: Math.round((budget * 0.15) / 1800), allocatedAmount: Math.round(budget * 0.15), weightPercent: 15, baselineStartDate: '1403/06/15', baselineEndDate: '1403/09/30', durationDays: 108, itemType: 'NORMAL', costCategory: 'ابنیه و سیویل', milestoneCondition: 'پیشرفت فیزیکی مستمر' },
          { cbsCode: '03.02', description: 'نازک‌کاری، کفسازی، درب و پنجره و محوطه‌سازی', unit: 'مترمربع', quantity: 1400, unitPrice: Math.round((budget * 0.10) / 1400), allocatedAmount: Math.round(budget * 0.10), weightPercent: 10, baselineStartDate: '1403/09/01', baselineEndDate: '1403/11/15', durationDays: 75, itemType: 'NORMAL', costCategory: 'ابنیه و سیویل', milestoneCondition: 'نصب و اجرای کامل' },
          { cbsCode: '04', description: 'تامین و نصب تجهیزات مکانیکی، پایپینگ، برق و راه‌اندازی', unit: 'پروژه', quantity: 1, unitPrice: Math.round(budget * 0.25), allocatedAmount: Math.round(budget * 0.25), weightPercent: 25, baselineStartDate: '1403/07/15', baselineEndDate: '1403/12/29', durationDays: 164, itemType: 'NORMAL', costCategory: 'تاسیسات مکانیکی و پایپینگ', milestoneCondition: 'تست، راه‌اندازی و تحویل' },
          { cbsCode: '04.01', description: 'تاسیسات مکانیکی، پایپینگ و سیستم تهویه و ایستگاه پمپاژ', unit: 'پروژه', quantity: 1, unitPrice: Math.round(budget * 0.15), allocatedAmount: Math.round(budget * 0.15), weightPercent: 15, baselineStartDate: '1403/07/15', baselineEndDate: '1403/11/30', durationDays: 136, itemType: 'NORMAL', costCategory: 'تاسیسات مکانیکی و پایپینگ', milestoneCondition: 'تأمین و حمل به سایت' },
          { cbsCode: '04.02', description: 'تاسیسات برقی، ابزاردقیق، تست سرد و گرم و تحویل موقت', unit: 'پروژه', quantity: 1, unitPrice: Math.round(budget * 0.10), allocatedAmount: Math.round(budget * 0.10), weightPercent: 10, baselineStartDate: '1403/09/15', baselineEndDate: '1403/12/29', durationDays: 104, itemType: 'NORMAL', costCategory: 'تاسیسات برقی و ابزاردقیق', milestoneCondition: 'تست، راه‌اندازی و تحویل' }
        ];

    const normalized = normalizeHierarchicalItems(defaultHierarchicalRows);
    syncUnifiedWbsCbsAndEstimates(normalized, {
      updateBudget: !formData.initialBudget,
      persistStores: true,
      customTitle: title,
      customYear: year
    });
    setWbsUploadSuccessMsg(`ساختار یکپارچه پیش‌فرض (شامل ۴ سطح اصلی و ۸ سطح فرعی با پوشش کامل WBS، CBS، برآورد و زمان‌بندی مبنا) ایجاد و همگام‌سازی گردید.`);
  };

  const handleDeletePriceList = (plId: string) => {
    setCbsUploadSuccessMsg(null);
    setFormData(prev => {
      const updatedPriceLists = (prev.priceLists || []).filter(l => l.id !== plId);
      if (prev.contractType === 'CBS') {
        const targetId = prev.id;
        setTimeout(() => updateCbsNodesFromProject(targetId, updatedPriceLists), 0);
      }
      return { 
        ...prev, 
        priceLists: updatedPriceLists,
        cbsMapping: updatedPriceLists.length === 0 ? [] : prev.cbsMapping
      };
    });
  };

  const handleCoeffChange = (type: 'general' | 'chapter', index: number, field: string, value: any) => {
    const list = type === 'general' ? formData.coefficients!.generalCoefficients : formData.coefficients!.chapterCoefficients;
    const updatedList = [...(list || [])];
    updatedList[index] = { ...updatedList[index], [field]: value };
    setFormData(prev => ({
      ...prev,
      coefficients: { ...prev.coefficients!, [type === 'general' ? 'generalCoefficients' : 'chapterCoefficients']: updatedList }
    }));
  };

  const addCoeff = (type: 'general' | 'chapter') => {
    const newItem = type === 'general' ? { id: `g_${Date.now()}`, name: '', value: 1 } : { id: `c_${Date.now()}`, chapterCode: '', multiplier: 1 };
    const list = type === 'general' 
      ? [...(formData.coefficients?.generalCoefficients || []), newItem as GeneralCoefficient] 
      : [...(formData.coefficients?.chapterCoefficients || []), newItem as ChapterCoefficient];
    setFormData(prev => ({ ...prev, coefficients: { ...prev.coefficients!, [type === 'general' ? 'generalCoefficients' : 'chapterCoefficients']: list } }));
  };
  
  const removeCoeff = (type: 'general' | 'chapter', id: string) => {
    const list = type === 'general' ? formData.coefficients?.generalCoefficients : formData.coefficients?.chapterCoefficients;
    const updatedList = (list || []).filter(item => item.id !== id);
    setFormData(prev => ({...prev, coefficients: {...prev.coefficients!, [type === 'general' ? 'generalCoefficients' : 'chapterCoefficients']: updatedList }}));
  };

// Helper to find parent by code and handle 1.00 / 1.0 conventions
const findParentIdByCode = (code: string, codeToIdMap: Record<string, string>) => {
  if (!code || !code.includes('.')) return null;
  const parts = code.split('.');
  const standardParentCode = parts.slice(0, -1).join('.');
  
  // 1. Try standard (1.01 -> 1)
  if (codeToIdMap[standardParentCode]) return codeToIdMap[standardParentCode];
  
  // 2. Try header (1.01 -> 1.00 or 1.0)
  const header00 = standardParentCode + '.00';
  if (codeToIdMap[header00] && header00 !== code) return codeToIdMap[header00];
  
  const header0 = standardParentCode + '.0';
  if (codeToIdMap[header0] && header0 !== code) return codeToIdMap[header0];
  
  return null;
};

  const updateCbsNodesFromProject = (projId: string, priceLists: PriceList[], wbsMapping?: CbsMappingItem[]) => {
    const effectiveWbs = (wbsMapping && wbsMapping.length > 0)
      ? wbsMapping
      : (formData.wbsScheduleMapping && formData.wbsScheduleMapping.length > 0 && String(formData.id) === String(projId))
        ? formData.wbsScheduleMapping
        : [];

    const existingProj = projects.find((p) => String(p.id) === String(projId)) || formData;
    const targetProject: Project = {
      ...(existingProj as Project),
      id: projId,
      priceLists: priceLists && priceLists.length > 0 ? priceLists : (existingProj?.priceLists || []),
      wbsScheduleMapping: effectiveWbs.length > 0 ? effectiveWbs : (existingProj?.wbsScheduleMapping || []),
      cbsMapping: effectiveWbs.length > 0 ? effectiveWbs : (existingProj?.cbsMapping || []),
    };

    syncProjectMappingToCbsNodes(targetProject, {
      overrideMapping: effectiveWbs,
      dispatchEvents: true,
      actorName: currentUser?.fullName || currentUser?.username || 'مدیر پروژه',
    });
  };

  const handleDownloadSampleExcel = () => {
    handleDownloadWbsScheduleTemplate();
  };

  const handleDownloadWbsScheduleTemplate = () => {
    try {
      const isPriceList = formData.contractType === 'فهرست بهایی';
      if (isPriceList && unifiedViewMode === 'BOQ_CBS') {
        exportUnitPriceBoqToExcel(uploadedEstimateItems, formData, true);
        return;
      }
      exportStandardWbsScheduleToExcel(formData.wbsScheduleMapping || [], formData, true);
    } catch (err: any) {
      showToast(`خطا در ایجاد قالب اکسل استاندارد: ${err.message}`, 'error');
    }
  };

  const handleGenerateScheduleFromEstimates = () => {
    if (formData.contractType === 'فهرست بهایی' && uploadedEstimateItems.length > 0) {
      handleGenerateStandardWbsFromBoq();
      return;
    }
    handleLoadDefaultCBS();
  };

  const handleDownloadEstimateTemplate = () => {
    if (formData.contractType === 'فهرست بهایی') {
      exportUnitPriceBoqToExcel(uploadedEstimateItems, formData, true);
      return;
    }
    handleDownloadWbsScheduleTemplate();
  };

  const handleUploadWbsScheduleExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    setIsUploadingEstimate(true);
    setWbsUploadSuccessMsg(null);
    setEstimateUploadSuccessMsg(null);

    const reader = new FileReader();
    reader.onload = (evt) => {
      setTimeout(() => {
        try {
          const data = new Uint8Array(evt.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: 'array', dense: true });
          if (!workbook.SheetNames || workbook.SheetNames.length === 0) throw new Error("فایل اکسل تهی است.");
          const worksheet = workbook.Sheets[workbook.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' }) as any[][];
          if (!rows || rows.length === 0) throw new Error("شیت اکسل خالی است.");

          const normHeader = (val: any): string =>
            toEnglishDigitsStr(String(val ?? ''))
              .replace(/[\u064A\u0649]/g, '\u06CC')
              .replace(/\u0643/g, '\u06A9')
              .replace(/\u0629/g, '\u0647')
              .replace(/[\u200C\u200B\u00A0_()[\]{}\-/:،,;]+/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
              .toLowerCase();

          let headerIdx = -1;
          let bestScore = 0;
          for (let i = 0; i < Math.min(rows.length, 50); i++) {
            const rowArr = rows[i];
            if (!Array.isArray(rowArr)) continue;
            const nonEmpty = rowArr.map(normHeader).filter(Boolean);
            if (nonEmpty.length < 2) continue;
            let score = 0;
            for (const c of nonEmpty) {
              if (c.includes('شرح') || c.includes('عنوان') || c.includes('فعالیت') || c.includes('description')) score += 3;
              if (c.includes('بها') || c.includes('قیمت') || c.includes('مبلغ') || c.includes('فی') || c.includes('برآورد') || c.includes('price')) score += 3;
              if (c.includes('کد') || c.includes('شماره') || c.includes('wbs') || c.includes('cbs') || c.includes('فصل') || c.includes('آیتم')) score += 2;
              if (c.includes('واحد') || c.includes('مقدار') || c.includes('وزن') || c.includes('شروع') || c.includes('پایان') || c.includes('پیشنیاز') || c.includes('پیش نیاز')) score += 2;
            }
            if (score > bestScore) {
              bestScore = score;
              headerIdx = i;
            }
          }
          if (headerIdx === -1) headerIdx = 0;

          const headerRow = (rows[headerIdx] || []).map(normHeader);
          const findCol = (terms: string[], excludeTerms?: string[]) => {
            const normTerms = terms.map(normHeader).filter(Boolean);
            const normEx = (excludeTerms || []).map(normHeader).filter(Boolean);
            return headerRow.findIndex(h =>
              Boolean(h) &&
              normTerms.some(t => h.includes(t)) &&
              !normEx.some(e => h.includes(e))
            );
          };

          const codeCol = findCol(['کد wbs', 'کد ردیف', 'شماره ردیف', 'کد', 'wbs', 'cbs', 'شماره', 'فصل', 'آیتم', 'بند', 'code', 'item'], ['شرح', 'description', 'title', 'عنوان', 'نوع', 'بها', 'قیمت', 'مرتبط', 'پیشنیاز', 'پیش نیاز']);
          const descCol = findCol(['شرح', 'عنوان', 'فعالیت', 'توضیحات', 'عملیات', 'موضوع', 'بسته', 'description', 'title', 'name', 'activity'], ['کد', 'code', 'نوع', 'بها', 'قیمت']);
          const typeCol = findCol(['نوع ردیف', 'نوع آیتم', 'نوع', 'item type', 'itemtype', 'type']);
          const catCol = findCol(['دیسیپلین', 'مرکز هزینه', 'دسته', 'گروه هزینه', 'رشته', 'دفترچه', 'discipline', 'cost center', 'category']);
          const unitCol = findCol(['واحد سنجش', 'واحد', 'unit', 'سنجش'], ['قیمت', 'بهای', 'بها', 'مبلغ', 'فی', 'نرخ', 'ریال', 'price', 'rate', 'cost']);
          const qtyCol = findCol(['حجم', 'مقدار', 'تعداد', 'مقادیر', 'quantity', 'qty', 'count'], ['بها', 'قیمت', 'مبلغ']);
          const priceCol = findCol(['بهای واحد پایه', 'قیمت واحد', 'بهای واحد', 'بها واحد', 'فی واحد', 'نرخ واحد', 'بهای پایه', 'نرخ', 'فی', 'بها', 'unit price', 'unitprice', 'rate'], ['کل', 'مبلغ کل', 'جمع', 'کد', 'شرح']);
          const budgetCol = findCol(['مبلغ کل', 'قیمت کل', 'بهای کل', 'مبلغ برآورد', 'برآورد', 'هزینه', 'مبلغ', 'جمع کل', 'budget', 'total', 'amount', 'price'], ['قیمت واحد', 'بهای واحد', 'بها واحد', 'فی', 'نرخ', 'unit', 'کد']);
          const finWeightCol = findCol(['وزن مالی', 'سهم مالی', 'سهم ریالی', 'financial weight']);
          const weightCol = findCol(['وزن فیزیکی', 'وزن زمانی', 'وزن', 'درصد', 'وزنی', 'سهم', 'weight', 'percent'], ['وزن مالی', 'سهم مالی']);
          const predCol = findCol(['پیش نیاز', 'پیشنیاز', 'وابستگی', 'predecessor', 'predecessors', 'link']);
          const boqLinkCol = findCol(['کدهای برآورد مرتبط', 'ردیف های برآورد', 'برآورد مرتبط', 'boq link', 'mapped boq']);
          const startCol = findCol(['شروع مبنا', 'تاریخ شروع', 'شروع', 'آغاز', 'تاریخ آغاز', 'start', 'startdate'], ['زودترین', 'دیرترین']);
          const endCol = findCol(['پایان مبنا', 'تاریخ پایان', 'پایان', 'خاتمه', 'تاریخ خاتمه', 'end', 'enddate'], ['زودترین', 'دیرترین']);
          const durCol = findCol(['مدت', 'روز', 'زمان', 'duration', 'days'], ['شناوری']);
          const milestoneCol = findCol(['شرط آزادسازی', 'مرحله پرداخت', 'مایلستون', 'milestone']);
          const feeCol = findCol(['حق الزحمه مدیریت', 'کارمزد مدیریت', 'درصد مدیریت', 'management fee', 'fee']);

          const parseNum = (val: any, defaultVal: number = 0): number => {
            if (val === undefined || val === null || val === '') return defaultVal;
            if (typeof val === 'number') return isNaN(val) ? defaultVal : val;
            const cleaned = toEnglishDigitsStr(String(val))
              .replace(/[\u066B\u0639]/g, '.')
              .replace(/[,٬،\s]/g, '')
              .replace(/[^0-9.-]/g, '');
            const parsed = parseFloat(cleaned);
            return isNaN(parsed) ? defaultVal : parsed;
          };

          const baseStart = formData.startDate || '1403/01/15';
          const baseEnd = formData.endDate || '1403/12/29';
          const defaultDur = calculateShamsiDayDiff(baseStart, baseEnd) || 180;

          const rawParsedItems: CbsMappingItem[] = [];

          for (let i = headerIdx + 1; i < rows.length; i++) {
            const r = rows[i];
            if (!r || r.length === 0) continue;

            const rawCode = codeCol !== -1 ? String(r[codeCol] || '').trim() : '';
            const rawDesc = descCol !== -1 ? String(r[descCol] || '').trim() : '';
            const startVal = startCol !== -1 ? String(r[startCol] || '').trim() : '';
            const endVal = endCol !== -1 ? String(r[endCol] || '').trim() : '';

            if (!rawCode && !rawDesc && !startVal && !endVal) continue;

            const code = toEnglishDigitsStr(rawCode) || `0${rawParsedItems.length + 1}`;
            const desc = rawDesc || `فعالیت / بسته کاری ${code}`;
            const unit = unitCol !== -1 && r[unitCol] ? String(r[unitCol]).trim() : 'پروژه';
            const qty = qtyCol !== -1 ? parseNum(r[qtyCol], 1) : 1;
            let unitPrice = priceCol !== -1 ? parseNum(r[priceCol], 0) : 0;
            let budget = budgetCol !== -1 ? parseNum(r[budgetCol], 0) : 0;

            if (budget === 0 && unitPrice > 0) budget = Math.round(qty * unitPrice);
            if (unitPrice === 0 && budget > 0) unitPrice = qty > 0 ? Math.round(budget / qty) : budget;

            const finWeight = finWeightCol !== -1 ? parseNum(r[finWeightCol], 0) : 0;
            const weight = weightCol !== -1 ? parseNum(r[weightCol], finWeight) : finWeight;
            const sDate = startVal ? formatShamsiDate(startVal) : baseStart;
            const eDate = endVal ? formatShamsiDate(endVal) : baseEnd;
            const rawDur = durCol !== -1 ? parseNum(r[durCol], 0) : 0;
            const dur = rawDur > 0 ? rawDur : (calculateShamsiDayDiff(sDate, eDate) || defaultDur);

            const rawType = typeCol !== -1 ? String(r[typeCol] || '') : '';
            const rawCat = catCol !== -1 ? String(r[catCol] || '') : '';
            const rawPred = predCol !== -1 ? toEnglishDigitsStr(String(r[predCol] || '').replace(/—/g, '')).trim() : '';
            const rawBoqLinks = boqLinkCol !== -1
              ? toEnglishDigitsStr(String(r[boqLinkCol] || ''))
                  .split(/[,،;\s]+/)
                  .map(s => s.trim())
                  .filter(Boolean)
              : undefined;
            const rawMilestone = milestoneCol !== -1 ? String(r[milestoneCol] || '').trim() : '';
            const rawFee = feeCol !== -1 && r[feeCol] !== '' ? parseNum(r[feeCol], -1) : -1;

            const detectedDisc = rawCat ? detectDisciplineFromText(rawCat) : undefined;

            rawParsedItems.push({
              cbsCode: code,
              description: desc,
              unit,
              quantity: qty,
              unitPrice,
              allocatedAmount: budget,
              financialWeightPercent: finWeight > 0 ? finWeight : (weight > 0 ? weight : 0),
              weightPercent: weight > 0 ? weight : 0,
              predecessorCodes: rawPred || undefined,
              mappedBoqCodes: rawBoqLinks && rawBoqLinks.length > 0 ? rawBoqLinks : undefined,
              discipline: detectedDisc,
              disciplineTitle: detectedDisc ? DISCIPLINE_META[detectedDisc]?.shortTitle : undefined,
              baselineStartDate: sDate,
              baselineEndDate: eDate,
              durationDays: dur,
              itemType: inferRowItemType(code, desc, rawType),
              costCategory: inferRowCostCategory(code, desc, rawCat),
              ...(rawMilestone ? { milestoneCondition: rawMilestone } : {}),
              ...(rawFee >= 0 ? { costPlusFeePercent: rawFee } : {})
            });
          }

          if (rawParsedItems.length === 0) {
            throw new Error("هیچ ردیف معتبری در فایل اکسل یافت نشد.");
          }

          const hasMissingWeight = rawParsedItems.some(it => Number(it.weightPercent || 0) <= 0);
          const mainWeightSum = calculateWbsMainWeightsSum(rawParsedItems);
          const needsNorm = hasMissingWeight || Math.abs(mainWeightSum - 100) > 0.5;

          const normalizedItems: CbsMappingItem[] = needsNorm
            ? normalizeHierarchicalItems(rawParsedItems)
            : rawParsedItems;

          const hasPredecessors = normalizedItems.some(it => Boolean(it.predecessorCodes && it.predecessorCodes.trim()));
          const parsedItems = calculateCpmNetwork(
            normalizedItems,
            baseStart,
            baseEnd,
            hasPredecessors
          );

          const hierarchy = analyzeWbsHierarchy(parsedItems);
          const mainCount = hierarchy.filter(h => h.isMainLevel).length;
          const subCount = parsedItems.length - mainCount;
          const critCount = parsedItems.filter(r => r.isCriticalPath).length;

          setWbsPage(1);
          setWbsSearchQuery('');
          syncUnifiedWbsCbsAndEstimates(parsedItems, {
            updateBudget: formData.contractType !== 'فهرست بهایی',
            persistStores: true,
            customTitle: estimateTitleInput.trim() || plTitleInput.trim() || file.name.replace(/\.[^/.]+$/, ''),
            customYear: estimateYearInput.trim() || plYearInput.trim() || '1403'
          });

          setWbsUploadSuccessMsg(
            `فایل اکسل ساختار شکست و برنامه زمان‌بندی با موفقیت بارگذاری و تحلیل CPM شد: ${parsedItems.length.toLocaleString('fa-IR')} ردیف (${mainCount.toLocaleString('fa-IR')} سطح اصلی، ${subCount.toLocaleString('fa-IR')} بسته کاری فرعی و ${critCount.toLocaleString('fa-IR')} فعالیت در مسیر بحرانی).`
          );
        } catch (err: any) {
          showToast(`خطا در پردازش فایل اکسل: ${err.message}`, 'error');
        } finally {
          setIsUploading(false);
          setIsUploadingEstimate(false);
          if (wbsFileInputRef.current) wbsFileInputRef.current.value = '';
          if (estimateFileInputRef.current) estimateFileInputRef.current.value = '';
        }
      }, 20);
    };
    reader.readAsArrayBuffer(file);
  };

  const handleClearWbsTable = () => {
    setIsClearWbsModalOpen(true);
  };

  const confirmClearWbsTable = () => {
    syncUnifiedWbsCbsAndEstimates([], { persistStores: true });
    setWbsUploadSuccessMsg(null);
    setWbsPage(1);
    if (wbsFileInputRef.current) {
      wbsFileInputRef.current.value = '';
    }
    setIsClearWbsModalOpen(false);
  };

  const handleAddWbsRow = () => {
    const currentMapping = formData.wbsScheduleMapping || [];
    const mainRowsCount = currentMapping.filter(r => !String(r.cbsCode || '').includes('.')).length;
    const nextMainNum = mainRowsCount + 1;
    const newCode = nextMainNum < 10 ? `0${nextMainNum}` : `${nextMainNum}`;
    const baseStart = formData.startDate || '1403/01/15';
    const baseEnd = formData.endDate || '1403/03/15';
    const newRow: CbsMappingItem = {
      cbsCode: newCode,
      description: formData.contractType === 'فهرست بهایی' ? 'ردیف جدید برآورد و زمان‌بندی' : 'بسته کاری جدید ساختار شکست (CBS / WBS)',
      unit: formData.contractType === 'فهرست بهایی' ? 'مترمکعب' : 'پروژه',
      quantity: 1,
      unitPrice: 0,
      allocatedAmount: 0,
      weightPercent: 0,
      financialWeightPercent: 0,
      baselineStartDate: baseStart,
      baselineEndDate: baseEnd,
      durationDays: calculateShamsiDayDiff(baseStart, baseEnd) || 60,
      itemType: 'NORMAL',
      costCategory: 'ابنیه و سیویل'
    };
    const updated = [...currentMapping, newRow];
    syncUnifiedWbsCbsAndEstimates(updated);
  };

  const handleAddChildWbsRow = (parentIndex: number) => {
    const currentMapping = [...(formData.wbsScheduleMapping || [])];
    const parentRow = currentMapping[parentIndex];
    if (!parentRow) return;
    const parentCode = String(parentRow.cbsCode || '01').trim();
    const childPrefix = `${parentCode}.`;
    const existingChildren = currentMapping.filter(r => {
      const c = String(r.cbsCode || '').trim();
      if (!c.startsWith(childPrefix)) return false;
      const rest = c.slice(childPrefix.length);
      return rest.length > 0 && !rest.includes('.');
    });
    const nextChildIdx = existingChildren.length + 1;
    const childSuffix = nextChildIdx < 10 ? `0${nextChildIdx}` : `${nextChildIdx}`;
    const newChildCode = `${parentCode}.${childSuffix}`;
    const baseStart = parentRow.baselineStartDate || formData.startDate || '1403/01/15';
    const baseEnd = parentRow.baselineEndDate || formData.endDate || '1403/03/15';

    const newChildRow: CbsMappingItem = {
      cbsCode: newChildCode,
      description: `بسته کاری فرعی زیرمجموعه ${parentCode}`,
      unit: 'پروژه',
      quantity: 1,
      unitPrice: 0,
      allocatedAmount: 0,
      weightPercent: 0,
      financialWeightPercent: 0,
      baselineStartDate: baseStart,
      baselineEndDate: baseEnd,
      durationDays: calculateShamsiDayDiff(baseStart, baseEnd) || 30,
      itemType: 'NORMAL',
      costCategory: parentRow.costCategory || 'ابنیه و سیویل'
    };

    // Insert right after the last descendant of parentCode
    let insertAt = parentIndex + 1;
    while (
      insertAt < currentMapping.length &&
      String(currentMapping[insertAt].cbsCode || '').trim().startsWith(childPrefix)
    ) {
      insertAt++;
    }
    currentMapping.splice(insertAt, 0, newChildRow);
    syncUnifiedWbsCbsAndEstimates(currentMapping, { persistStores: true });
  };

  const handleUpdateWbsRow = (index: number, field: keyof CbsMappingItem, value: any) => {
    const current = [...(formData.wbsScheduleMapping || [])];
    if (!current[index]) return;

    const item = { ...current[index], [field]: value };

    if (field === 'baselineStartDate' || field === 'baselineEndDate') {
      item[field] = formatShamsiDate(String(value || ''));
      item.durationDays = calculateShamsiDayDiff(item.baselineStartDate, item.baselineEndDate) || item.durationDays || 30;
    }

    if (field === 'durationDays') {
      const dur = Math.max(1, Number(value || 1));
      item.durationDays = dur;
      if (item.baselineStartDate) {
        item.baselineEndDate = addDaysToShamsiDate(item.baselineStartDate, dur);
      }
    }

    if (field === 'quantity' || field === 'unitPrice') {
      const qty = field === 'quantity' ? Number(value || 0) : Number(item.quantity || 0);
      const uPrice = field === 'unitPrice' ? Number(value || 0) : Number(item.unitPrice || 0);
      item.allocatedAmount = Math.round(qty * uPrice);
    }

    if (field === 'allocatedAmount') {
      const amt = Math.max(0, Number(value || 0));
      const qty = Number(item.quantity || 1) || 1;
      item.allocatedAmount = amt;
      item.unitPrice = Math.round(amt / qty);
    }

    if (field === 'cbsCode' && !item.itemType) {
      item.itemType = inferRowItemType(String(value || ''), item.description);
    }

    current[index] = item;

    // Real-time bottom-up Roll-up of parent summary rows (allocatedAmount & weightPercent) and financialWeightPercent
    const wbsHierarchy = analyzeWbsHierarchy(current);
    const getRolledUpAmt = (idx: number, visited = new Set<number>()): number => {
      if (visited.has(idx)) return Number(current[idx]?.allocatedAmount || 0);
      visited.add(idx);
      const node = wbsHierarchy[idx];
      if (!node || node.childIndices.length === 0) {
        return Number(current[idx]?.allocatedAmount || 0);
      }
      return node.childIndices.reduce((s, chIdx) => s + getRolledUpAmt(chIdx, new Set(visited)), 0);
    };
    const getRolledUpWeight = (idx: number, visited = new Set<number>()): number => {
      if (visited.has(idx)) return Number(current[idx]?.weightPercent || 0);
      visited.add(idx);
      const node = wbsHierarchy[idx];
      if (!node || node.childIndices.length === 0) {
        return Number(current[idx]?.weightPercent || 0);
      }
      const childrenSum = node.childIndices.reduce((s, chIdx) => s + getRolledUpWeight(chIdx, new Set(visited)), 0);
      return Number(childrenSum.toFixed(2));
    };

    const rolledUpCurrent = current.map((r, idx) => {
      const hasChildren = wbsHierarchy[idx] && wbsHierarchy[idx].childIndices.length > 0;
      if (!hasChildren) return r;
      const effAmt = getRolledUpAmt(idx);
      const effWeight = getRolledUpWeight(idx);
      const qty = Number(r.quantity || 1) || 1;
      return {
        ...r,
        allocatedAmount: effAmt,
        unitPrice: Math.round(effAmt / qty),
        weightPercent: effWeight
      };
    });

    const mainBudgetSum = calculateWbsMainBudgetSum(rolledUpCurrent);
    const withUpdatedFinancialWeights = rolledUpCurrent.map(r => {
      const amt = Number(r.allocatedAmount || 0);
      const finW = mainBudgetSum > 0
        ? Number(((amt / mainBudgetSum) * 100).toFixed(2))
        : Number(r.weightPercent || 0);
      return {
        ...r,
        financialWeightPercent: finW
      };
    });

    const recalcCpm =
      field === 'predecessorCodes' ||
      field === 'durationDays' ||
      field === 'baselineStartDate' ||
      field === 'baselineEndDate';

    const nextWbs = recalcCpm
      ? calculateCpmNetwork(
          withUpdatedFinancialWeights,
          formData.startDate || '1403/01/15',
          formData.endDate || '1403/12/29',
          field === 'predecessorCodes' || field === 'durationDays'
        )
      : withUpdatedFinancialWeights;

    // Fast lightweight state update for smooth inline typing
    setFormData(prev => ({
      ...prev,
      wbsScheduleMapping: nextWbs,
      cbsMapping: nextWbs
    }));

    if (formData.contractType !== 'فهرست بهایی') {
      const leafNextWbs = nextWbs.filter((_, idx) => !wbsHierarchy[idx] || wbsHierarchy[idx].childIndices.length === 0);
      const targetProjId = String(formData.id || editingProject?.id || 'temp').trim();
      setUploadedEstimateItems(
        leafNextWbs.map((r, i) => ({
          id: `est_sync_${targetProjId}_${i}_${r.cbsCode}`,
          projectId: targetProjId,
          code: r.cbsCode,
          description: r.description || '',
          unit: r.unit || 'پروژه',
          quantity: Number(r.quantity || 1),
          unitPrice: Number(r.unitPrice || 0),
          total: Number(r.allocatedAmount || 0),
          weightPercent: Number(r.weightPercent || 0),
          status: WorkflowStatus.APPROVED_BY_EMPLOYER,
          itemType: r.itemType || 'NORMAL',
          isFinalFrozen: true
        }))
      );
    }
  };

  const handleRemoveWbsRow = (index: number) => {
    const current = [...(formData.wbsScheduleMapping || [])];
    const updated = current.filter((_, idx) => idx !== index);
    syncUnifiedWbsCbsAndEstimates(updated);
  };

  const isEmployerPmorWS = useMemo(() => {
    if (!currentUser) return false;
    if (currentUser.role === 'SYSTEM_ADMIN') return true;
    const userOrg = SystemAdminService.getOrganization(currentUser.orgId);
    const isEmployer = userOrg?.type === 'EMPLOYER';
    const isPM = isEmployer && (currentUser.role === 'ORG_ADMIN' || currentUser.jobTitle === 'مدیر پروژه' || currentUser.jobLevel === 'مدیر پروژه' || currentUser.username === 'mostafa' || currentUser.username === 'e-pm' || currentUser.id === 'e-pm');
    const isWS = isEmployer && (currentUser.role === 'ORG_MANAGER' || currentUser.jobTitle === 'سرپرست کارگاه' || currentUser.jobLevel === 'سرپرست کارگاه' || currentUser.username === 'reza' || currentUser.id === 'reza');
    return isPM || isWS;
  }, [currentUser]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) {
      showToast('خطا: شما دسترسی لازم برای ایجاد یا ویرایش پروژه را ندارید.', 'error');
      return;
    }

    const cpmReadyWbs = calculateCpmNetwork(
      formData.wbsScheduleMapping || [],
      formData.startDate || '1403/01/15',
      formData.endDate || '1403/12/29',
      false
    );

    const nowTs = Date.now();
    const finalFormData: Project = {
      ...formData,
      wbsScheduleMapping: cpmReadyWbs,
      cbsMapping: cpmReadyWbs,
      boqEstimateItems: uploadedEstimateItems,
      status: formData.status || 'REGISTERED',
      createdAt: editingProject?.createdAt || (formData as any).createdAt || nowTs,
      updatedAt: nowTs,
      createdByUserId: editingProject ? (editingProject.createdByUserId || currentUser?.id) : (currentUser?.id || 'admin'),
      createdByUsername: editingProject ? (editingProject.createdByUsername || currentUser?.username) : (currentUser?.username || 'admin'),
      createdByOrgId: editingProject ? (editingProject.createdByOrgId || currentUser?.orgId) : currentUser?.orgId,
      createdByRole: editingProject ? (editingProject.createdByRole || currentUser?.role) : currentUser?.role,
      createdByJobLevel: editingProject ? (editingProject.createdByJobLevel || currentUser?.jobLevel || currentUser?.jobTitle) : (currentUser?.jobLevel || currentUser?.jobTitle),
    };

    const nextProjectsList = editingProject
      ? projects.map(p => p.id === editingProject.id ? finalFormData : p)
      : [finalFormData, ...projects];
    setProjects(nextProjectsList);
    localStorage.setItem('hamyar_projects', JSON.stringify(nextProjectsList));

    // 1. Sync CBS / WBS Hierarchical Nodes (for Technical Office CBS Statements, Execution & Dashboard)
    syncProjectMappingToCbsNodes(finalFormData, {
      overrideMapping: finalFormData.wbsScheduleMapping || [],
      dispatchEvents: true,
      actorName: currentUser?.fullName || currentUser?.username || 'مدیر پروژه',
    });

    // 2. Sync BOQ / Breakdown Estimate Items across ALL 4 Contract Types (for Technical Office, Execution & Planning)
    try {
      const existingEstimatesRaw = localStorage.getItem('hamyar_estimates');
      let existingEstimates: any[] = [];
      if (existingEstimatesRaw) {
        existingEstimates = JSON.parse(existingEstimatesRaw);
      }
      const cleanEstimates = Array.isArray(existingEstimates)
        ? existingEstimates.filter((e: any) => String(e.projectId) !== String(finalFormData.id))
        : [];

      const isUnitPrice = finalFormData.contractType === 'فهرست بهایی';
      const wbsSource = finalFormData.wbsScheduleMapping || [];
      const submitHierarchy = analyzeWbsHierarchy(wbsSource);
      const submitLeafWbs = wbsSource.filter((_, idx) => !submitHierarchy[idx] || submitHierarchy[idx].childIndices.length === 0);
      const basePls = (finalFormData.priceLists || []).filter(pl => pl.type !== 'CBS' && !String(pl.title || '').includes('ساختار شکست'));
      const resolveSubmitPlId = (rawCode: string, disc?: string): string | undefined => {
        const cleanC = String(rawCode || '').replace(/\*/g, '').trim();
        for (const pl of basePls) {
          if (disc && pl.discipline === disc) return pl.id;
          if ((pl.items || []).some(it => String(it.code || '').replace(/\*/g, '').trim() === cleanC)) {
            return pl.id;
          }
        }
        return basePls.length === 1 ? basePls[0].id : undefined;
      };

      // For Unit-Price contracts ('فهرست بهایی'), ALWAYS save uploadedEstimateItems (the dedicated multi-discipline BOQ table)
      // so WBS schedule rows never overwrite the BOQ estimate items in Technical Office!
      const finalEstimates: EstimateItem[] =
        isUnitPrice && uploadedEstimateItems.length > 0
          ? uploadedEstimateItems.map((item, idx) => {
              const disc: DisciplineKey =
                (item.discipline as DisciplineKey) ||
                detectDisciplineFromText(`${item.disciplineTitle || ''} ${item.description || ''}`);
              return {
                ...item,
                id: item.id || `est_${finalFormData.id}_${disc}_${idx + 1}_${item.code}`,
                projectId: finalFormData.id,
                discipline: disc,
                disciplineTitle: item.disciplineTitle || DISCIPLINE_META[disc]?.shortTitle || 'ابنیه',
                priceListId: item.priceListId || resolveSubmitPlId(item.code, disc),
                independentCoefficient: Number(item.independentCoefficient ?? 1) || 1,
                status: item.status || WorkflowStatus.APPROVED_BY_EMPLOYER,
                isFinalFrozen: item.isFinalFrozen !== undefined ? item.isFinalFrozen : true
              };
            })
          : submitLeafWbs.length > 0
            ? submitLeafWbs.map((r, i) => ({
                id: `est_sync_${finalFormData.id}_${i}_${r.cbsCode}`,
                projectId: finalFormData.id,
                discipline: r.discipline || 'CIVIL',
                disciplineTitle: r.disciplineTitle || 'ابنیه',
                code: r.cbsCode,
                description: r.description || '',
                unit: r.unit || 'پروژه',
                quantity: Number(r.quantity || 1),
                unitPrice: Number(r.unitPrice || 0),
                total: Number(r.allocatedAmount || 0),
                weightPercent: Number(r.weightPercent || 0),
                status: WorkflowStatus.APPROVED_BY_EMPLOYER,
                itemType: r.itemType || 'NORMAL',
                priceListId: resolveSubmitPlId(r.cbsCode, r.discipline),
                isFinalFrozen: true
              }))
            : uploadedEstimateItems.map(item => ({
                ...item,
                projectId: finalFormData.id
              }));

      const mergedEstimates = [...finalEstimates, ...cleanEstimates];
      localStorage.setItem('hamyar_estimates', JSON.stringify(mergedEstimates));
      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(new CustomEvent('estimates-updated', { detail: { projectId: finalFormData.id } }));
    } catch (err) {
      console.error("Error saving estimates during submit:", err);
    }

    // 3. Always sync WBS schedule mapping to hamyar_planning_activities (ONLY executable leaf work packages so summary tasks are never double-counted)
    if (finalFormData.wbsScheduleMapping && finalFormData.wbsScheduleMapping.length > 0) {
      try {
        const today = getTodayShamsi();
        const targetProjId = String(finalFormData.id).trim();
        const storedActs = JSON.parse(localStorage.getItem('hamyar_planning_activities') || '[]');
        const otherActs = Array.isArray(storedActs)
          ? storedActs.filter((a: any) => String(a.projectId).trim() !== targetProjId)
          : [];
        const currentActs = Array.isArray(storedActs)
          ? storedActs.filter((a: any) => String(a.projectId).trim() === targetProjId)
          : [];

        const existingByCode = new Map<string, any>();
        currentActs.forEach((a: any) => {
          if (a.code) existingByCode.set(String(a.code).trim(), a);
        });

        const wbsHier = analyzeWbsHierarchy(finalFormData.wbsScheduleMapping);
        const executableWbs = finalFormData.wbsScheduleMapping.filter(
          (_, idx) => !wbsHier[idx] || wbsHier[idx].childIndices.length === 0
        );
        const leafScores = executableWbs.map(it => Math.max(0.01, Number(it.weightPercent || it.allocatedAmount || 1)));
        const normLeafWeights = distributeWeightsZeroSafe(leafScores, 100);

        const newActivities: PlanningActivity[] = executableWbs.map((item, idx) => {
          const sDate = item.baselineStartDate || finalFormData.startDate || '1403/01/15';
          const eDate = item.baselineEndDate || finalFormData.endDate || '1403/12/29';
          const dur = item.durationDays || calculateShamsiDayDiff(sDate, eDate) || 30;
          const autoPlan = calculateActivityPlannedProgress(sDate, eDate, today);
          const prevAct = existingByCode.get(String(item.cbsCode).trim());
          const actualProgress = prevAct ? Number(prevAct.actualProgress || 0) : 0;
          const status = actualProgress >= 100
            ? 'COMPLETED'
            : (actualProgress > 0 || autoPlan.plannedProgress > 0)
              ? 'IN_PROGRESS'
              : 'NOT_STARTED';
          return {
            id: prevAct?.id || `act_${targetProjId}_${item.cbsCode}_${idx}_${Date.now()}`,
            projectId: targetProjId,
            code: item.cbsCode,
            title: item.description || `فعالیت ${item.cbsCode}`,
            cbsNodeId: item.cbsCode,
            weightPercent: normLeafWeights[idx] ?? Number(item.weightPercent || 0),
            financialWeightPercent: Number(item.financialWeightPercent ?? item.weightPercent ?? 0),
            discipline: item.discipline,
            disciplineTitle: item.disciplineTitle,
            mappedBoqCodes: item.mappedBoqCodes || [],
            predecessorCodes: item.predecessorCodes || '',
            earlyStartDate: item.earlyStartDate || sDate,
            earlyFinishDate: item.earlyFinishDate || eDate,
            lateStartDate: item.lateStartDate || sDate,
            lateFinishDate: item.lateFinishDate || eDate,
            totalFloatDays: item.totalFloatDays ?? 0,
            freeFloatDays: item.freeFloatDays ?? 0,
            baselineStartDate: sDate,
            baselineEndDate: eDate,
            durationDays: dur,
            plannedProgress: autoPlan.plannedProgress,
            actualProgress,
            isCriticalPath: item.isCriticalPath !== undefined ? item.isCriticalPath : Boolean(prevAct?.isCriticalPath),
            status,
            unit: item.unit || 'پروژه',
            totalQuantity: Number(item.quantity || 1),
            unitPrice: Number(item.unitPrice || 0),
            allocatedAmount: Number(item.allocatedAmount || 0)
          };
        });

        localStorage.setItem('hamyar_planning_activities', JSON.stringify([...otherActs, ...newActivities]));
        window.dispatchEvent(new CustomEvent('planning-activities-updated', {
          detail: { projectId: targetProjId, activities: newActivities }
        }));
      } catch (e) {
        console.error("Error syncing activities in handleSubmit:", e);
      }
    }

    try {
      SystemAdminService.saveProject({
        id: String(finalFormData.id),
        name: finalFormData.title,
        code: finalFormData.contractNumber || '',
        isActive: true,
        status: finalFormData.status || 'REGISTERED',
        employerName: finalFormData.employerName,
        consultantName: finalFormData.consultantName,
        contractorName: finalFormData.contractorName,
        employerOrgId: finalFormData.employerOrgId,
        consultantOrgId: finalFormData.consultantOrgId,
        contractorOrgId: finalFormData.contractorOrgId,
        createdByUsername: finalFormData.createdByUsername,
        createdByRole: finalFormData.createdByRole,
        createdByJobLevel: finalFormData.createdByJobLevel,
        removeUnselected: Boolean(editingProject),
      } as any);
      const syncedRaw = localStorage.getItem('hamyar_projects');
      if (syncedRaw) {
        const syncedParsed = JSON.parse(syncedRaw);
        if (Array.isArray(syncedParsed)) setProjects(syncedParsed);
      }
    } catch (e) {
      console.error("Error syncing project with SystemAdminService:", e);
    }

    window.dispatchEvent(new Event('projects-updated'));
    window.dispatchEvent(new Event('storage'));
    void DatabaseBackupService.flushPendingSync([
      'hamyar_projects',
      'system_admin_projects',
      'system_admin_access',
      'system_admin_organizations',
      'system_admin_users',
      'hamyar_hr_personnel',
      'hamyar_cbs_nodes',
      'hamyar_estimates',
      'hamyar_planning_activities',
      'hamyar_cbs_contracts',
    ]);
    setIsModalOpen(false);
  };

  // Handler when the unified 4-Step Smart Contract Wizard completes in Projects.tsx (Create OR Edit)
  const handleCompleteWizardInProjects = (
    newContract: CbsContract,
    syncedMapping: CbsMappingItem[],
    estimateItemsForTechOffice: any[],
    planningActivitiesForSchedule: any[],
    advancedExtras?: WizardAdvancedExtras
  ) => {
    const isEditing = Boolean(editingProject?.id);
    const targetProjectId = isEditing ? editingProject!.id : `proj_${Date.now()}`;
    const mappedContractType: Project['contractType'] =
      newContract.type === 'UNIT_PRICE'
        ? 'فهرست بهایی'
        : newContract.type === 'CBS'
          ? 'CBS'
          : newContract.type === 'LUMP_SUM'
            ? 'LUMP_SUM'
            : newContract.type === 'COST_PLUS'
              ? 'COST_PLUS'
              : 'فهرست بهایی';

    const generalCoeffs: GeneralCoefficient[] = (newContract.contractCoefficients || []).map((c, idx) => ({
      id: c.id || `gc_${idx}`,
      name: c.title,
      title: c.title,
      value: Number(c.factor || 1),
      description: 'ضریب مصوب پیمان'
    }));

    const mappedChapterCoeffs = (advancedExtras?.chapterCoefficients || []).map((ch, idx) => ({
      id: ch.id || `ch_${idx}`,
      priceListId: advancedExtras?.priceLists?.[0]?.id || 'pl_default',
      chapterCode: ch.chapterCode,
      chapterNumber: ch.chapterCode,
      chapterTitle: ch.chapterTitle || ch.chapterCode,
      multiplier: Number(ch.multiplier || 1),
      coefficient: Number(ch.multiplier || 1),
    }));

    const calendarLabel =
      isEditing && advancedExtras?.preserveCalendar
        ? (editingProject?.calendar ?? initialFormState.calendar)
        : newContract.calendarConfig
          ? `تقویم کارگاهی (${newContract.calendarConfig.workingDays.length} روز کاری در هفته - روزانه ${newContract.calendarConfig.dailyWorkHours} ساعت${newContract.calendarConfig.useIranianHolidays ? ' - با تعطیلات رسمی شمسی' : ''})`
          : (editingProject?.calendar || initialFormState.calendar);

    const wizDayMap: Record<string, string> = {
      SAT: 'Sat',
      SUN: 'Sun',
      MON: 'Mon',
      TUE: 'Tue',
      WED: 'Wed',
      THU: 'Thu',
      FRI: 'Fri',
    };
    const cpmCalendarOptions = newContract.calendarConfig
      ? {
          workingDays: (newContract.calendarConfig.workingDays || []).map(
            (d) => wizDayMap[String(d).toUpperCase()] || d
          ),
          dailyWorkHours: Number(newContract.calendarConfig.dailyWorkHours) || 8,
          useIranianHolidays: newContract.calendarConfig.useIranianHolidays !== false,
          holidays: newContract.calendarConfig.holidays,
        }
      : undefined;

    // applyDatesToBaseline: false so user-defined / MSP-imported baseline dates are never silently overwritten
    const shouldPreserveWbs = Boolean(isEditing && advancedExtras?.preserveWbsMapping);
    const cpmReadyMapping = shouldPreserveWbs
      ? (editingProject?.wbsScheduleMapping || editingProject?.cbsMapping || [])
      : calculateCpmNetwork(
          syncedMapping || [],
          newContract.startDate || '1404/01/01',
          newContract.initialEndDate || '1404/12/29',
          false,
          cpmCalendarOptions
        );

    const shouldPreserveExistingEstimate = Boolean(
      isEditing && (advancedExtras?.preserveExistingEstimate || advancedExtras?.preserveBoqEstimate)
    );

    const normalizedEstimates: EstimateItem[] = (estimateItemsForTechOffice || []).map((item: any, idx: number) => ({
      ...item,
      id: item.id || `est_${targetProjectId}_${idx + 1}`,
      projectId: targetProjectId,
      originalContractQty:
        item.originalContractQty !== undefined ? Number(item.originalContractQty) : Number(item.quantity || 0),
      isContractBaseline: item.isContractBaseline !== undefined ? Boolean(item.isContractBaseline) : true,
      status: WorkflowStatus.APPROVED_BY_EMPLOYER,
      isFinalFrozen: true
    }));

    const mappedWarranties: ContractWarranty[] = advancedExtras?.warranties || [];
    const baseState = editingProject || initialFormState;

    const resolveOptionalEditNum = (
      rawVal: number | string | undefined,
      baseVal: number | undefined,
      newDefault: number,
    ): number | undefined => {
      if (rawVal !== undefined && rawVal !== '' && !Number.isNaN(Number(rawVal))) {
        return Number(rawVal);
      }
      if (isEditing) {
        return baseVal;
      }
      return newDefault;
    };

    const resolvedAdvancePaymentPercent = resolveOptionalEditNum(
      advancedExtras?.rawAdvancePaymentPercent,
      baseState.advancePaymentPercent,
      Number(newContract.advancePaymentPercent ?? 15),
    );
    const resolvedAdvanceDeductionPercent = resolveOptionalEditNum(
      advancedExtras?.rawAdvancePaymentDeductionPercent,
      baseState.advancePaymentDeductionPercent,
      Number(
        advancedExtras?.cbsDetails?.advancePaymentDeductionPercent ??
          newContract.advancePaymentDeductionPercent ??
          newContract.advancePaymentPercent ??
          0
      ),
    );
    const resolvedGoodPerformanceRetentionPercent = resolveOptionalEditNum(
      advancedExtras?.rawGoodPerformanceRetentionPercent,
      baseState.goodPerformanceRetentionPercent,
      Number(newContract.goodPerformanceRetentionPercent ?? 10),
    );
    const resolvedInsurancePercent = resolveOptionalEditNum(
      advancedExtras?.rawInsurancePercent,
      baseState.insurancePercent,
      Number(newContract.insurancePercent ?? 5),
    );
    const resolvedTaxPercent = newContract.isTaxExempt
      ? 0
      : resolveOptionalEditNum(
          advancedExtras?.rawTaxPercent,
          baseState.taxPercent,
          Number(newContract.taxPercent ?? 3),
        );
    const resolvedMaterialsOnSitePercent = Math.max(
      0,
      Math.min(
        100,
        resolveOptionalEditNum(
          advancedExtras?.rawMaterialsOnSitePercent,
          baseState.materialsOnSitePercent,
          Number((newContract as any).materialsOnSitePercent ?? 70),
        ),
      ),
    );
    const resolvedGuaranteePeriodMonths = resolveOptionalEditNum(
      advancedExtras?.rawGuaranteePeriodMonths,
      baseState.guaranteePeriodMonths,
      Number(advancedExtras?.guaranteePeriodMonths ?? newContract.guaranteePeriodMonths ?? 12),
    );

    const wizardSaveTs = Date.now();
    const savedProjectObj: Project = {
      ...baseState,
      id: targetProjectId,
      title: newContract.title,
      contractNumber: newContract.number,
      contractType: mappedContractType,
      projectType: isEditing
        ? (advancedExtras?.projectType ?? baseState.projectType ?? '')
        : (advancedExtras?.projectType || baseState.projectType || 'EPC'),
      employerName: newContract.employer,
      contractorName: newContract.contractor,
      consultantName: isEditing
        ? (newContract.consultant ?? '')
        : (newContract.consultant || 'مهندسین مشاور'),
      employerOrgId: newContract.employerOrgId || '',
      contractorOrgId: newContract.contractorOrgId || '',
      consultantOrgId: newContract.consultantOrgId || '',
      location: advancedExtras?.location ?? baseState.location,
      startDate: newContract.startDate,
      endDate: newContract.initialEndDate,
      issueDate: isEditing
        ? (advancedExtras?.issueDate ?? baseState.issueDate ?? '')
        : (advancedExtras?.issueDate || newContract.issueDate || newContract.startDate),
      siteDeliveryDate: isEditing
        ? (advancedExtras?.siteDeliveryDate ?? baseState.siteDeliveryDate ?? '')
        : (advancedExtras?.siteDeliveryDate || newContract.startDate),
      guaranteePeriodMonths: resolvedGuaranteePeriodMonths,
      paymentTerms:
        advancedExtras?.paymentTerms !== undefined
          ? advancedExtras.paymentTerms
          : (newContract.paymentTerms ?? baseState.paymentTerms),
      initialBudget: Number(newContract.initialAmount || 0),
      baseBudget:
        isEditing && advancedExtras?.preserveBaseBudget
          ? baseState.baseBudget
          : Number(newContract.baseBudgetAmount || newContract.initialAmount || 0),
      currency: newContract.currency || 'ریال',
      calendar: calendarLabel,
      calendarConfig:
        isEditing && advancedExtras?.preserveCalendar
          ? baseState.calendarConfig
          : (newContract.calendarConfig || baseState.calendarConfig),
      adjustmentBaseQuarter:
        advancedExtras !== undefined
          ? advancedExtras.adjustmentBaseQuarter
          : (newContract.adjustmentBaseQuarter ?? baseState.adjustmentBaseQuarter),
      adjustmentBaseYear:
        advancedExtras !== undefined
          ? advancedExtras.adjustmentBaseYear
          : (newContract.adjustmentBaseYear ?? baseState.adjustmentBaseYear),
      bidSubmissionDate:
        advancedExtras !== undefined
          ? advancedExtras.bidSubmissionDate
          : (newContract.bidSubmissionDate ?? baseState.bidSubmissionDate),
      status: advancedExtras?.status || baseState.status || 'ACTIVE',
      advancePaymentPercent: resolvedAdvancePaymentPercent,
      advancePaymentAmount: Number(
        newContract.advancePaymentAmount ??
          Math.round((Number(newContract.initialAmount || 0) * Number(resolvedAdvancePaymentPercent ?? 0)) / 100)
      ),
      advancePaymentDeductionPercent: resolvedAdvanceDeductionPercent,
      // Keep Article 34 performanceBondPercent independent from Article 35 goodPerformanceRetentionPercent
      performanceBondPercent: isEditing
        ? baseState.performanceBondPercent
        : (baseState.performanceBondPercent ?? 5),
      goodPerformanceRetentionPercent: resolvedGoodPerformanceRetentionPercent,
      insurancePercent: resolvedInsurancePercent,
      taxPercent: resolvedTaxPercent,
      isTaxExempt: Boolean(newContract.isTaxExempt),
      includeVat: Boolean(
        advancedExtras?.cbsDetails !== undefined
          ? advancedExtras.cbsDetails.includeVat
          : (newContract.includeVat ?? (isEditing ? baseState.includeVat : true))
      ),
      vatPercent: Number(advancedExtras?.cbsDetails?.vatPercent ?? newContract.vatPercent ?? 10),
      materialsOnSitePercent: resolvedMaterialsOnSitePercent,
      adjustmentPeriod:
        isEditing && advancedExtras?.preserveAdjustmentPeriod
          ? baseState.adjustmentPeriod
          : (newContract.adjustmentPeriod || baseState.adjustmentPeriod),
      cbsTerms:
        mappedContractType === 'CBS' && advancedExtras?.cbsDetails
          ? {
              ...(baseState.cbsTerms || {}),
              isAdjustable: advancedExtras.cbsDetails.isAdjustable,
              adjustmentIndexType: advancedExtras.cbsDetails.adjustmentIndexType,
              maxVariationCeilingPercent: Number(
                advancedExtras.cbsDetails.maxVariationCeilingPercent ??
                  baseState.cbsTerms?.maxVariationCeilingPercent ??
                  20
              ),
              adjustmentFormulaNotes: advancedExtras.cbsDetails.adjustmentFormulaNotes,
              engineeringInsurancePercent: advancedExtras.cbsDetails.engineeringInsurancePercent,
              procurementInsurancePercent: advancedExtras.cbsDetails.procurementInsurancePercent,
              constructionInsurancePercent: advancedExtras.cbsDetails.constructionInsurancePercent,
              liquidatedDamagesCapPercent: advancedExtras.cbsDetails.liquidatedDamagesCapPercent,
              hasForeignCurrencyPortion: advancedExtras.cbsDetails.hasForeignCurrencyPortion,
              foreignCurrencyCode: advancedExtras.cbsDetails.foreignCurrencyCode,
              baseExchangeRate: advancedExtras.cbsDetails.baseExchangeRate,
            }
          : baseState.cbsTerms,
      lumpSumTerms:
        mappedContractType === 'LUMP_SUM' && advancedExtras?.lumpSumDetails
          ? {
              ...(baseState.lumpSumTerms || {}),
              variationValuationBasis: advancedExtras.lumpSumDetails.variationValuationBasis,
              variationReferencePriceList: advancedExtras.lumpSumDetails.variationReferencePriceList,
              variationPlusMinusPercent: Number(advancedExtras.lumpSumDetails.variationPlusMinusPercent || 0),
              variationCoefficient:
                advancedExtras.lumpSumDetails.variationCoefficient !== undefined &&
                Number.isFinite(Number(advancedExtras.lumpSumDetails.variationCoefficient))
                  ? Number(advancedExtras.lumpSumDetails.variationCoefficient)
                  : undefined,
              maxVariationCeilingPercent: Number(advancedExtras.lumpSumDetails.maxVariationCeilingPercent ?? 10),
              adjustmentType: advancedExtras.lumpSumDetails.adjustmentType,
              adjustmentFormulaNotes: advancedExtras.lumpSumDetails.adjustmentFormulaNotes,
              adjustmentFixedCoeff: advancedExtras.lumpSumDetails.adjustmentFixedCoeff,
              adjustmentDefaultCoeff: advancedExtras.lumpSumDetails.adjustmentDefaultCoeff,
              hasForeignCurrencyPortion: advancedExtras.lumpSumDetails.hasForeignCurrencyPortion,
              foreignCurrencyCode: advancedExtras.lumpSumDetails.foreignCurrencyCode,
              foreignCurrencyPortionPercent: advancedExtras.lumpSumDetails.foreignCurrencyPortionPercent,
              baseExchangeRate: advancedExtras.lumpSumDetails.baseExchangeRate,
              milestonePaymentPolicy: advancedExtras.lumpSumDetails.milestonePaymentPolicy?.trim() || undefined,
            }
          : baseState.lumpSumTerms,
      unitPriceTerms:
        mappedContractType === 'فهرست بهایی' && advancedExtras?.unitPriceDetails
          ? {
              ...(baseState.unitPriceTerms || {}),
              ...advancedExtras.unitPriceDetails,
            }
          : baseState.unitPriceTerms,
      warranties: mappedWarranties,
      revisions: advancedExtras?.revisions || baseState.revisions || [],
      attachmentsList: advancedExtras?.attachments || baseState.attachmentsList || [],
      notesList: advancedExtras?.notes || baseState.notesList || [],
      priceLists:
        advancedExtras?.priceLists !== undefined
          ? advancedExtras.priceLists
          : baseState.priceLists,
      coefficients: {
        ...(generalCoeffs.length > 0
          ? {
              regional: 1,
              overhead: 1,
              contractor: 1,
              equipment: 1,
              others: 1,
            }
          : baseState.coefficients),
        generalCoefficients: generalCoeffs,
        chapterCoefficients:
          advancedExtras?.chapterCoefficients !== undefined
            ? mappedChapterCoeffs
            : (baseState.coefficients?.chapterCoefficients || [])
      },
      costPlusTerms:
        mappedContractType === 'COST_PLUS'
          ? advancedExtras?.costPlusDetails
            ? {
                ...(baseState.costPlusTerms || initialFormState.costPlusTerms!),
                feeModel: advancedExtras.costPlusDetails.feeModel,
                baseManagementFeePercent: Number(newContract.managementFeePercent ?? baseState.costPlusTerms?.baseManagementFeePercent ?? 0),
                materialsFeePercent: Number(advancedExtras.costPlusDetails.materialsFeePercent ?? newContract.managementFeePercent ?? 0),
                laborSubcontractorFeePercent: Number(advancedExtras.costPlusDetails.laborFeePercent ?? newContract.managementFeePercent ?? 0),
                machineryEquipmentFeePercent: Number(advancedExtras.costPlusDetails.machineryFeePercent ?? newContract.managementFeePercent ?? 0),
                fixedMonthlyFeeAmount: Number(advancedExtras.costPlusDetails.fixedMonthlyFeeAmount || 0) || undefined,
                revolvingFundAmount: Number(advancedExtras.costPlusDetails.revolvingFundAmount || 0),
                revolvingFundReplenishPercent:
                  advancedExtras.costPlusDetails.revolvingFundReplenishPercent !== undefined
                    ? Number(advancedExtras.costPlusDetails.revolvingFundReplenishPercent)
                    : baseState.costPlusTerms?.revolvingFundReplenishPercent,
                gmpCeiling: Number(advancedExtras.costPlusDetails.gmpCeiling || 0) || undefined,
                deductionsOnFeeOnly: Boolean(advancedExtras.costPlusDetails.deductionsOnFeeOnly),
                reimbursableCostsPolicy:
                  advancedExtras.costPlusDetails.reimbursableCostsPolicy !== undefined
                    ? String(advancedExtras.costPlusDetails.reimbursableCostsPolicy || '').trim() || undefined
                    : baseState.costPlusTerms?.reimbursableCostsPolicy,
                nonReimbursableCostsPolicy:
                  advancedExtras.costPlusDetails.nonReimbursableCostsPolicy !== undefined
                    ? String(advancedExtras.costPlusDetails.nonReimbursableCostsPolicy || '').trim() || undefined
                    : baseState.costPlusTerms?.nonReimbursableCostsPolicy,
              }
            : {
                ...(baseState.costPlusTerms || initialFormState.costPlusTerms!),
                baseManagementFeePercent: Number(newContract.managementFeePercent ?? 12),
                materialsFeePercent: Number(newContract.managementFeePercent ?? 12),
                laborSubcontractorFeePercent: Number(newContract.managementFeePercent ?? 12),
                machineryEquipmentFeePercent: Number(newContract.managementFeePercent ?? 12),
              }
          : baseState.costPlusTerms,
      wbsScheduleMapping: shouldPreserveWbs ? baseState.wbsScheduleMapping : cpmReadyMapping,
      cbsMapping: shouldPreserveWbs
        ? baseState.cbsMapping
        : (mappedContractType === 'CBS' || mappedContractType === 'LUMP_SUM' || mappedContractType === 'COST_PLUS') &&
            advancedExtras?.financialCbsMapping?.length
          ? advancedExtras.financialCbsMapping
          : cpmReadyMapping,
      boqEstimateItems: shouldPreserveExistingEstimate
        ? baseState.boqEstimateItems
        : (normalizedEstimates.length > 0 ? normalizedEstimates : (baseState.boqEstimateItems || [])),
      createdAt: (baseState as any).createdAt || wizardSaveTs,
      updatedAt: wizardSaveTs,
      createdByUserId: baseState.createdByUserId || currentUser?.id || 'admin',
      createdByUsername: baseState.createdByUsername || currentUser?.username || 'admin',
      createdByOrgId: baseState.createdByOrgId || currentUser?.orgId,
      createdByRole: baseState.createdByRole || currentUser?.role,
      createdByJobLevel: baseState.createdByJobLevel || currentUser?.jobLevel || currentUser?.jobTitle,
      auditLogsList: [
        {
          id: `log_${wizardSaveTs}`,
          user: currentUser?.username || 'مدیر پروژه',
          action: isEditing ? 'UPDATE_CONTRACT' : 'CREATE_CONTRACT',
          details: `قرارداد «${newContract.title}» (${newContract.number}) ${isEditing ? 'بروزرسانی' : 'ثبت'} و همگام‌سازی شد.`,
          date: getTodayShamsi()
        },
        ...(baseState.auditLogsList || [])
      ]
    };

    const isBreakdownContractType =
      mappedContractType === 'CBS' || mappedContractType === 'LUMP_SUM' || mappedContractType === 'COST_PLUS';
    const resolvedFinancialCbsMapping =
      isBreakdownContractType && advancedExtras?.financialCbsMapping?.length
        ? advancedExtras.financialCbsMapping
        : cpmReadyMapping;

    const syncPayload: NonNullable<ContractChangeRequest['proposedSyncPayload']> = {
      cbsContract: {
        ...newContract,
        cbsMapping: resolvedFinancialCbsMapping,
        projectId: targetProjectId,
      },
      syncedMapping: cpmReadyMapping,
      financialCbsMapping:
        isBreakdownContractType && advancedExtras?.financialCbsMapping?.length
          ? advancedExtras.financialCbsMapping
          : undefined,
      normalizedEstimates,
      planningActivities: planningActivitiesForSchedule || [],
      preserveExistingEstimate: shouldPreserveExistingEstimate,
    };

    const isAdminActor = DocumentCascadeService.isSystemAdminUser(currentUser);
    const actorDisplayName = currentUser?.fullName || currentUser?.username || 'مدیر پروژه';

    // GOVERNANCE CHECK 1: Editing an ALREADY-APPROVED contract by a non-System-Admin
    // -> Never overwrite live contract; compute exact field-level diffs and collect reason for System Admin approval.
    if (isEditing && editingProject && !isAdminActor && ContractGovernanceService.isProjectApproved(editingProject)) {
      const existingPendingEdit = ContractGovernanceService.getPendingRequestForProject(editingProject.id, 'EDIT');
      if (existingPendingEdit) {
        showToast(
          'برای این قرارداد هم‌اکنون یک درخواست ویرایش در انتظار بررسی مدیر کل ثبت شده است. تا تعیین تکلیف آن امکان ثبت درخواست جدید نیست.',
          'warning'
        );
        setIsSmartWizardOpen(false);
        setEditingProject(null);
        return;
      }

      const diffs = ContractGovernanceService.computeProjectDiff(editingProject, savedProjectObj);
      if (diffs.length === 0) {
        showToast('هیچ تغییری نسبت به نسخه فعلی قرارداد ایجاد نشده است.', 'warning');
        setIsSmartWizardOpen(false);
        setEditingProject(null);
        return;
      }

      setPendingEditRequestDraft({
        liveProject: editingProject,
        proposedProject: {
          ...savedProjectObj,
          approvalStatus: 'APPROVED',
          approvedBy: editingProject.approvedBy,
          approvedAt: editingProject.approvedAt,
          approvedShamsiDate: editingProject.approvedShamsiDate,
        },
        diffs,
        syncPayload,
      });
      setIsSmartWizardOpen(false);
      setEditingProject(null);
      return;
    }

    // GOVERNANCE CHECK 2: Creating a NEW contract (or fixing an unapproved draft) by a non-System-Admin
    // -> Hold in PENDING_APPROVAL status until System Admin approves execution start.
    if (!isAdminActor) {
      const pendingProjectObj: Project = {
        ...savedProjectObj,
        status: 'REGISTERED',
        approvalStatus: 'PENDING_APPROVAL',
        submittedForApprovalAt: wizardSaveTs,
        submittedForApprovalBy: actorDisplayName,
        rejectionReason: undefined,
      };

      let latestProjectsList = projects;
      try {
        const latestRaw = localStorage.getItem('hamyar_projects');
        if (latestRaw) {
          const parsedLatest = JSON.parse(latestRaw);
          if (Array.isArray(parsedLatest)) latestProjectsList = parsedLatest;
        }
      } catch {}

      const updatedProjects = isEditing
        ? latestProjectsList.map((p) => (String(p.id).trim() === targetProjectId ? pendingProjectObj : p))
        : [pendingProjectObj, ...latestProjectsList];
      setProjects(updatedProjects);
      localStorage.setItem('hamyar_projects', JSON.stringify(updatedProjects));

      // Register as REGISTERED (awaiting admin activation) in SystemAdminService
      try {
        SystemAdminService.saveProject({
          id: targetProjectId,
          name: pendingProjectObj.title,
          code: pendingProjectObj.contractNumber || '',
          isActive: false,
          status: 'REGISTERED',
          employerName: pendingProjectObj.employerName,
          consultantName: pendingProjectObj.consultantName,
          contractorName: pendingProjectObj.contractorName,
          employerOrgId: pendingProjectObj.employerOrgId,
          consultantOrgId: pendingProjectObj.consultantOrgId,
          contractorOrgId: pendingProjectObj.contractorOrgId,
          createdByUsername: pendingProjectObj.createdByUsername,
          createdByRole: pendingProjectObj.createdByRole,
          createdByJobLevel: pendingProjectObj.createdByJobLevel,
          removeUnselected: isEditing,
        } as any);
      } catch (e) {
        console.error('Error registering pending project:', e);
      }

      const diffs = isEditing && editingProject
        ? ContractGovernanceService.computeProjectDiff(editingProject, pendingProjectObj)
        : [];
      ContractGovernanceService.appendAuditRecord({
        projectId: targetProjectId,
        contractNumber: pendingProjectObj.contractNumber || `PRJ-${targetProjectId}`,
        projectTitle: pendingProjectObj.title,
        eventType: 'CONTRACT_CREATED_PENDING',
        actorUsername: currentUser?.username || 'user',
        actorName: actorDisplayName,
        actorRole: currentUser?.jobTitle || currentUser?.jobLevel || currentUser?.role,
        summary: isEditing
          ? `پیش‌نویس قرارداد اصلاح و مجدداً جهت تأیید شروع به مدیر کل سیستم ارسال شد.`
          : `قرارداد جدید ثبت و جهت تأیید نهایی و ابلاغ شروع به کارتابل مدیر کل سیستم ارسال شد.`,
        diffs,
      });

      ContractGovernanceService.notifySystemAdmins({
        actor: currentUser,
        project: pendingProjectObj,
        documentTitle: `درخواست تأیید نهایی و شروع قرارداد — ${pendingProjectObj.title}`,
        message: `${actorDisplayName} قرارداد «${pendingProjectObj.title}» (${pendingProjectObj.contractNumber || targetProjectId}) را ثبت کرد و منتظر تأیید نهایی مدیر کل برای شروع عملیات است.`,
        priority: 'HIGH',
      });

      window.dispatchEvent(new Event('projects-updated'));
      window.dispatchEvent(new Event('storage'));
      void DatabaseBackupService.flushPendingSync([
        'hamyar_projects',
        'system_admin_projects',
        'system_admin_access',
        'hamyar_cbs_contracts',
        'hamyar_cbs_nodes',
      ]);
      setIsSmartWizardOpen(false);
      setEditingProject(null);
      showToast(
        `قرارداد «${pendingProjectObj.title}» ثبت شد و جهت تأیید نهایی و ابلاغ شروع به کارتابل مدیر کل سیستم ارسال گردید.`,
        'success'
      );
      return;
    }

    // SYSTEM_ADMIN DIRECT CREATE OR DIRECT EDIT: Auto-approve + full downstream sync + exact diff audit log
    const adminApprovedProjectObj: Project = {
      ...savedProjectObj,
      approvalStatus: 'APPROVED',
      approvedBy: savedProjectObj.approvedBy || actorDisplayName,
      approvedAt: savedProjectObj.approvedAt || wizardSaveTs,
      approvedShamsiDate: savedProjectObj.approvedShamsiDate || getTodayShamsi(),
      rejectionReason: undefined,
    };

    const directEditDiffs =
      isEditing && editingProject
        ? ContractGovernanceService.computeProjectDiff(editingProject, adminApprovedProjectObj)
        : [];
    const hasWbsOrBoqDiff =
      !isEditing || directEditDiffs.some((d) => d.section === 'WBS_ESTIMATE');

    persistAndSyncApprovedProject(adminApprovedProjectObj, isEditing, syncPayload, {
      syncWbsAndPlanning: hasWbsOrBoqDiff,
    });

    if (isEditing && directEditDiffs.length > 0) {
      ContractGovernanceService.appendAuditRecord({
        projectId: targetProjectId,
        contractNumber: adminApprovedProjectObj.contractNumber || `PRJ-${targetProjectId}`,
        projectTitle: adminApprovedProjectObj.title,
        eventType: 'DIRECT_EDIT',
        actorUsername: currentUser?.username || 'admin',
        actorName: actorDisplayName,
        actorRole: 'مدیر کل سیستم',
        reviewedByName: actorDisplayName,
        summary: `ویرایش مستقیم قرارداد توسط مدیر کل سیستم (${directEditDiffs.length.toLocaleString('fa-IR')} مورد تغییر).`,
        diffs: directEditDiffs,
      });
    } else if (!isEditing) {
      ContractGovernanceService.appendAuditRecord({
        projectId: targetProjectId,
        contractNumber: adminApprovedProjectObj.contractNumber || `PRJ-${targetProjectId}`,
        projectTitle: adminApprovedProjectObj.title,
        eventType: 'CONTRACT_APPROVED',
        actorUsername: currentUser?.username || 'admin',
        actorName: actorDisplayName,
        actorRole: 'مدیر کل سیستم',
        reviewedByName: actorDisplayName,
        summary: `قرارداد جدید مستقیماً توسط مدیر کل سیستم ثبت، تأیید نهایی و ابلاغ شد.`,
        diffs: [],
      });
    }

    setIsSmartWizardOpen(false);
    setEditingProject(null);
    showToast(
      isEditing
        ? `تغییرات پیمان «${adminApprovedProjectObj.title}» ذخیره و در تاریخچه حسابرسی ثبت شد.`
        : `پیمان «${adminApprovedProjectObj.title}» ثبت، تأیید و برای شروع عملیات ابلاغ شد.`,
      'success'
    );
  };

  // Shared helper that persists an approved contract & synchronizes downstream modules safely
  const persistAndSyncApprovedProject = (
    approvedProjectObj: Project,
    isEditing: boolean,
    syncPayload?: ContractChangeRequest['proposedSyncPayload'],
    options?: { syncWbsAndPlanning?: boolean }
  ) => {
    const targetProjectId = String(approvedProjectObj.id).trim();
    const mapping =
      syncPayload?.syncedMapping ||
      approvedProjectObj.wbsScheduleMapping ||
      approvedProjectObj.cbsMapping ||
      [];
    const isBreakdownApproved =
      approvedProjectObj.contractType === 'CBS' ||
      approvedProjectObj.contractType === 'LUMP_SUM' ||
      approvedProjectObj.contractType === 'COST_PLUS';
    const cbsFinancialMapping =
      syncPayload?.financialCbsMapping && syncPayload.financialCbsMapping.length > 0
        ? syncPayload.financialCbsMapping
        : isBreakdownApproved &&
            approvedProjectObj.cbsMapping &&
            approvedProjectObj.cbsMapping.length > 0
          ? approvedProjectObj.cbsMapping
          : mapping;
    const normalizedEstimates =
      syncPayload?.normalizedEstimates || approvedProjectObj.boqEstimateItems || [];
    const shouldPreserveExistingEstimate = Boolean(syncPayload?.preserveExistingEstimate);

    // Check if the project already has existing planning activities so non-WBS edits never clobber live progress
    let hasExistingPlanningActs = false;
    try {
      const existingPlanRaw = localStorage.getItem('hamyar_planning_activities');
      if (existingPlanRaw) {
        const parsedPlan = JSON.parse(existingPlanRaw);
        if (Array.isArray(parsedPlan)) {
          hasExistingPlanningActs = parsedPlan.some(
            (a: any) => String(a?.projectId || '').trim() === targetProjectId
          );
        }
      }
    } catch {}
    const shouldForceWbsAndPlanning =
      !isEditing || !hasExistingPlanningActs || options?.syncWbsAndPlanning !== false;

    // 1. Save to Projects list (reading latest localStorage first to avoid stale closure overwrites)
    let latestProjectsList = projects;
    try {
      const latestRaw = localStorage.getItem('hamyar_projects');
      if (latestRaw) {
        const parsedLatest = JSON.parse(latestRaw);
        if (Array.isArray(parsedLatest)) {
          latestProjectsList = parsedLatest;
        }
      }
    } catch {}
    const existsInList = latestProjectsList.some((p) => String(p.id).trim() === targetProjectId);
    const updatedProjects =
      isEditing || existsInList
        ? latestProjectsList.map((p) => (String(p.id).trim() === targetProjectId ? approvedProjectObj : p))
        : [approvedProjectObj, ...latestProjectsList];
    setProjects(updatedProjects);
    localStorage.setItem('hamyar_projects', JSON.stringify(updatedProjects));
    localStorage.setItem('hamyar_selected_project_id', targetProjectId);
    localStorage.setItem('hamyar_active_project_id', targetProjectId);

    // 2. Sync CBS Nodes from financial CBS tree (NOT schedule WBS!)
    if (shouldForceWbsAndPlanning) {
      syncProjectMappingToCbsNodes(approvedProjectObj, {
        overrideMapping: cbsFinancialMapping,
        dispatchEvents: true,
        actorName: currentUser?.fullName || currentUser?.username || 'مدیر کل سیستم',
      });
    }

    // 3. Sync Technical Office Estimates (only when WBS/BOQ changed and not preserving existing estimates)
    if (shouldForceWbsAndPlanning && normalizedEstimates.length > 0 && !shouldPreserveExistingEstimate) {
      try {
        const existingEstimatesRaw = localStorage.getItem('hamyar_estimates');
        const existingEstimates = existingEstimatesRaw ? JSON.parse(existingEstimatesRaw) : [];
        const cleanEstimates = Array.isArray(existingEstimates)
          ? existingEstimates.filter((e: any) => String(e.projectId) !== targetProjectId)
          : [];
        localStorage.setItem('hamyar_estimates', JSON.stringify([...normalizedEstimates, ...cleanEstimates]));
        window.dispatchEvent(new CustomEvent('estimates-updated', { detail: { projectId: targetProjectId } }));
      } catch (e) {
        console.error('Error syncing estimates:', e);
      }
    }

    // 4. Sync Baseline Schedule Activities (preserve existing progress when editing non-WBS contract fields)
    if (shouldForceWbsAndPlanning && syncPayload?.planningActivities) {
      try {
        const storedActs = JSON.parse(localStorage.getItem('hamyar_planning_activities') || '[]');
        const existingProjActsMap = new Map<string, any>();
        if (Array.isArray(storedActs)) {
          storedActs.forEach((a: any) => {
            if (String(a?.projectId || '').trim() === targetProjectId) {
              const key = String(a.wbsCode || a.activityId || a.id || '').trim();
              if (key) existingProjActsMap.set(key, a);
            }
          });
        }
        const otherActs = Array.isArray(storedActs)
          ? storedActs.filter((a: any) => String(a.projectId).trim() !== targetProjectId)
          : [];
        const actsWithProjId = (syncPayload.planningActivities || []).map((a: any) => {
          const key = String(a.wbsCode || a.activityId || a.id || '').trim();
          const prevAct = key ? existingProjActsMap.get(key) : undefined;
          return {
            ...a,
            projectId: targetProjectId,
            actualProgress:
              prevAct && Number(prevAct.actualProgress || 0) > 0 && !Number(a.actualProgress || 0)
                ? prevAct.actualProgress
                : a.actualProgress,
          };
        });
        localStorage.setItem('hamyar_planning_activities', JSON.stringify([...otherActs, ...actsWithProjId]));
        window.dispatchEvent(
          new CustomEvent('planning-activities-updated', {
            detail: { projectId: targetProjectId, activities: actsWithProjId },
          })
        );
      } catch (e) {
        console.error('Error syncing planning activities:', e);
      }
    }

    // 5. Sync with hamyar_cbs_contracts
    if (syncPayload?.cbsContract) {
      try {
        const savedContracts = JSON.parse(localStorage.getItem('hamyar_cbs_contracts') || '[]');
        const contractWithProjId: CbsContract = {
          ...syncPayload.cbsContract,
          cbsMapping: cbsFinancialMapping,
          projectId: targetProjectId,
        };
        const cleanContracts = Array.isArray(savedContracts)
          ? savedContracts.filter((c: any) => String(c.projectId).trim() !== targetProjectId)
          : [];
        localStorage.setItem('hamyar_cbs_contracts', JSON.stringify([contractWithProjId, ...cleanContracts]));
      } catch (e) {
        console.error('Error syncing cbs_contracts:', e);
      }
    }

    // 6. Register as active in SystemAdminService
    try {
      SystemAdminService.saveProject({
        id: targetProjectId,
        name: approvedProjectObj.title,
        code: approvedProjectObj.contractNumber || '',
        isActive: approvedProjectObj.status !== 'ARCHIVED',
        status: approvedProjectObj.status === 'ACTIVE' ? 'ACTIVE' : approvedProjectObj.status,
        employerName: approvedProjectObj.employerName,
        consultantName: approvedProjectObj.consultantName,
        contractorName: approvedProjectObj.contractorName,
        employerOrgId: approvedProjectObj.employerOrgId,
        consultantOrgId: approvedProjectObj.consultantOrgId,
        contractorOrgId: approvedProjectObj.contractorOrgId,
        createdByUsername: approvedProjectObj.createdByUsername,
        createdByRole: approvedProjectObj.createdByRole,
        createdByJobLevel: approvedProjectObj.createdByJobLevel,
        removeUnselected: isEditing,
      } as any);
      const syncedRaw = localStorage.getItem('hamyar_projects');
      if (syncedRaw) {
        const syncedParsed = JSON.parse(syncedRaw);
        if (Array.isArray(syncedParsed)) setProjects(syncedParsed);
      }
    } catch (e) {
      console.error('Error saving project to SystemAdminService:', e);
    }

    // 7. Synchronize Planning V2 Workspace & auto-lock Initial Baseline BL-01
    try {
      const latestProjRaw = localStorage.getItem('hamyar_projects');
      const latestProjs = latestProjRaw ? JSON.parse(latestProjRaw) : updatedProjects;
      const freshSavedProj = Array.isArray(latestProjs)
        ? latestProjs.find((p: any) => String(p.id).trim() === targetProjectId) || approvedProjectObj
        : approvedProjectObj;
      PlanningV2Store.syncProjectWithContractAndExecution(
        targetProjectId,
        getTodayShamsi(),
        freshSavedProj,
        { forceContractWbs: shouldForceWbsAndPlanning }
      );
      const syncedWorkspace = PlanningV2Store.loadWorkspace(targetProjectId, freshSavedProj);
      if (
        syncedWorkspace &&
        (!syncedWorkspace.baselines || syncedWorkspace.baselines.length === 0) &&
        (syncedWorkspace.activeNodes || []).length > 0
      ) {
        PlanningV2Store.lockNewBaseline(
          targetProjectId,
          {
            title: `برنامه زمان‌بندی مبنای اولیه پیمان (${approvedProjectObj.contractNumber || approvedProjectObj.title})`,
            version: 'BL-01',
            approvalDate: approvedProjectObj.startDate || getTodayShamsi(),
            approvedBy: approvedProjectObj.approvedBy || currentUser?.fullName || currentUser?.username || 'مدیر کل سیستم',
            legalTrigger: 'INITIAL_CONTRACT',
            legalReferenceNumber: approvedProjectObj.contractNumber,
            description: 'قفل خودکار خط مبنای اولیه (BL-01) همزمان با تأیید نهایی و ابلاغ رسمی قرارداد',
            canSupervisorUnlock: true,
          },
          freshSavedProj
        );
      }
    } catch (e) {
      console.error('Error syncing Planning V2 workspace after contract save:', e);
    }

    window.dispatchEvent(new Event('projects-updated'));
    window.dispatchEvent(new CustomEvent('cbs-contracts-updated', { detail: { projectId: targetProjectId } }));
    window.dispatchEvent(new CustomEvent('wbs-updated', { detail: { projectId: targetProjectId } }));
    window.dispatchEvent(new Event('storage'));
    window.dispatchEvent(new CustomEvent('project-changed', { detail: { projectId: targetProjectId } }));
    void DatabaseBackupService.flushPendingSync([
      'hamyar_projects',
      'system_admin_projects',
      'system_admin_access',
      'system_admin_organizations',
      'system_admin_users',
      'hamyar_hr_personnel',
      'hamyar_cbs_nodes',
      'hamyar_estimates',
      'hamyar_planning_activities',
      'hamyar_cbs_contracts',
      `hamyar_planning_v2_${targetProjectId}`,
    ]);
    setStorageTick((t) => t + 1);
  };

  const isSystemAdmin = useMemo(() => DocumentCascadeService.isSystemAdminUser(currentUser), [currentUser]);

  // Deep-link & notification click handler for Contracts Management ('projects')
  useEffect(() => {
    const applyProjectsRouteTarget = (rawSubTab?: string | null) => {
      const target = String(rawSubTab || '').trim().toLowerCase();
      if (target === 'governance' && isSystemAdmin) {
        setMainViewTab('governance');
      } else if (target === 'my_requests' && !isSystemAdmin) {
        setMainViewTab('my_requests');
      } else if (target === 'dashboard') {
        setMainViewTab('dashboard');
      } else if (target === 'registry') {
        setMainViewTab('registry');
      }
    };

    try {
      const params = new URLSearchParams(window.location.search);
      const urlTab = params.get('tab');
      if (urlTab === 'governance' || urlTab === 'my_requests' || urlTab === 'dashboard' || urlTab === 'registry') {
        applyProjectsRouteTarget(urlTab);
      }
      const pendingRaw = sessionStorage.getItem('hamyar_pending_open_doc');
      if (pendingRaw) {
        const pending = JSON.parse(pendingRaw);
        const mod = String(pending?.module || '').toUpperCase();
        if (pending?.tab === 'projects' || mod === 'PROJECTS' || mod === 'CONTRACTS') {
          applyProjectsRouteTarget(pending?.subTab || 'registry');
          sessionStorage.removeItem('hamyar_pending_open_doc');
        }
      }
    } catch {}

    const handleNotifClick = (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (!detail) return;
      const mod = String(detail.module || '').toUpperCase();
      if (mod !== 'PROJECTS' && mod !== 'CONTRACTS' && detail.tab !== 'projects') return;
      const requestedTab =
        detail.subTab ||
        detail.targetModuleTab ||
        (typeof detail.deepLink === 'string' && detail.deepLink.includes('tab=governance')
          ? 'governance'
          : typeof detail.deepLink === 'string' && detail.deepLink.includes('tab=my_requests')
            ? 'my_requests'
            : 'registry');
      applyProjectsRouteTarget(requestedTab);
      setChangeRequests(ContractGovernanceService.getChangeRequests());
      setAuditRecords(ContractGovernanceService.getAuditRecords());
    };

    window.addEventListener('hamyar-notification-clicked', handleNotifClick);
    window.addEventListener('hamyar_open_document', handleNotifClick);
    return () => {
      window.removeEventListener('hamyar-notification-clicked', handleNotifClick);
      window.removeEventListener('hamyar_open_document', handleNotifClick);
    };
  }, [isSystemAdmin]);

  // Daily deduplicated warranty & CAR insurance expiry alert check (<= 30 days)
  useEffect(() => {
    if (projects.length === 0) return;
    checkAndNotifyExpiringWarranties(projects, currentUser);
  }, [projects.length, currentUser?.id]);

  // Governance derived counts & maps
  const pendingApprovalProjects = useMemo(
    () => projects.filter((p) => p.approvalStatus === 'PENDING_APPROVAL'),
    [projects]
  );

  const pendingChangeRequests = useMemo(
    () => changeRequests.filter((r) => r.status === 'PENDING'),
    [changeRequests]
  );

  const pendingRequestByProjectId = useMemo(() => {
    const map = new Map<string, { type: string; diffCount: number }>();
    pendingChangeRequests.forEach((r) => {
      map.set(r.projectId, { type: r.requestType, diffCount: r.diffs?.length || 0 });
    });
    return map;
  }, [pendingChangeRequests]);

  // Requester-scoped tracking data for non-admin managers/supervisors
  const mySubmittedContracts = useMemo(() => {
    if (isSystemAdmin || !currentUser) return [];
    const uid = String(currentUser.id || '').trim().toLowerCase();
    const uname = String(currentUser.username || '').trim().toLowerCase();
    return projects.filter((p) => {
      const pUid = String(p.createdByUserId || '').trim().toLowerCase();
      const pUname = String(p.createdByUsername || '').trim().toLowerCase();
      return (uid && pUid === uid) || (uname && pUname === uname);
    });
  }, [projects, currentUser, isSystemAdmin]);

  const myChangeRequests = useMemo(() => {
    if (isSystemAdmin || !currentUser) return [];
    const uid = String(currentUser.id || '').trim().toLowerCase();
    const uname = String(currentUser.username || '').trim().toLowerCase();
    return changeRequests.filter((r) => {
      const rUid = String(r.requestedByUserId || '').trim().toLowerCase();
      const rUname = String(r.requestedByUsername || '').trim().toLowerCase();
      return (uid && rUid === uid) || (uname && rUname === uname);
    });
  }, [changeRequests, currentUser, isSystemAdmin]);

  const myOpenRequestsCount = useMemo(() => {
    const openContracts = mySubmittedContracts.filter(
      (p) => p.approvalStatus === 'PENDING_APPROVAL' || p.approvalStatus === 'REJECTED'
    ).length;
    const openReqs = myChangeRequests.filter((r) => r.status === 'PENDING').length;
    return openContracts + openReqs;
  }, [mySubmittedContracts, myChangeRequests]);

  const projectsByIdMap = useMemo(() => {
    const m = new Map<string, Project>();
    projects.forEach((p) => m.set(p.id, p));
    return m;
  }, [projects]);

  // Governance Handlers (SYSTEM_ADMIN approval & rejection + Change Request submission)
  const handleSubmitEditChangeRequest = (reason: string) => {
    if (!pendingEditRequestDraft) return;
    const res = ContractGovernanceService.submitChangeRequest({
      project: pendingEditRequestDraft.liveProject,
      requestType: 'EDIT',
      actor: currentUser,
      reason,
      diffs: pendingEditRequestDraft.diffs,
      proposedProject: pendingEditRequestDraft.proposedProject,
      proposedSyncPayload: pendingEditRequestDraft.syncPayload,
    });
    setPendingEditRequestDraft(null);
    if (!res.ok) {
      showToast(res.error || 'امکان ثبت درخواست ویرایش وجود ندارد.', 'warning');
      return;
    }
    showToast(
      `درخواست ویرایش پیمان (${pendingEditRequestDraft.diffs.length.toLocaleString('fa-IR')} مورد تغییر) به کارتابل مدیر کل سیستم ارسال شد. نسخه فعلی پیمان تا زمان تأیید بدون تغییر باقی می‌ماند.`,
      'success'
    );
  };

  const handleApproveNewContract = (proj: Project) => {
    if (!isSystemAdmin) return;
    const adminName = currentUser?.fullName || currentUser?.username || 'مدیر کل سیستم';
    const approvedProj: Project = {
      ...proj,
      status: 'ACTIVE',
      approvalStatus: 'APPROVED',
      approvedBy: adminName,
      approvedAt: Date.now(),
      approvedShamsiDate: getTodayShamsi(),
      rejectionReason: undefined,
      updatedAt: Date.now(),
      auditLogsList: [
        {
          id: `log_${Date.now()}`,
          user: adminName,
          action: 'APPROVE_CONTRACT_START',
          details: `تأیید نهایی و ابلاغ شروع پیمان توسط مدیر کل سیستم (${adminName}).`,
          date: getTodayShamsi(),
        },
        ...(proj.auditLogsList || []),
      ],
    };

    const wbsMapping = approvedProj.wbsScheduleMapping || approvedProj.cbsMapping || [];
    const todayShamsi = getTodayShamsi();
    const planningActs = wbsMapping.map((m, idx) => {
      const bStart = m.baselineStartDate || approvedProj.startDate || todayShamsi;
      const bEnd = m.baselineEndDate || approvedProj.endDate || todayShamsi;
      const auto = calculateActivityPlannedProgress(bStart, bEnd, todayShamsi);
      const actType = (m.activityType || (Number(m.durationDays) === 0 ? 'MILESTONE' : 'NORMAL')) as 'NORMAL' | 'MILESTONE';
      const wbsCodeVal = String(m.wbsCode || m.cbsCode || `WBS-1.${idx + 1}`).trim();
      const actProgress = Number(m.actualProgress || 0);
      return {
        id: `act_${approvedProj.id}_${wbsCodeVal.replace(/[^a-zA-Z0-9._-]/g, '') || idx + 1}`,
        projectId: approvedProj.id,
        code: wbsCodeVal,
        activityId: m.activityId || `A${1010 + idx * 10}`,
        title: m.description || `فعالیت ${idx + 1}`,
        activityType: actType,
        isSummaryTask: Boolean(m.isSummary),
        cbsNodeId: m.cbsCode || wbsCodeVal,
        mappedBoqCodes:
          Array.isArray(m.mappedBoqCodes) && m.mappedBoqCodes.length > 0
            ? m.mappedBoqCodes
            : m.cbsCode
              ? [m.cbsCode]
              : [],
        weightPercent: Number(m.weightPercent || 0),
        financialWeightPercent: Number(m.financialWeightPercent ?? m.weightPercent ?? 0),
        baselineStartDate: bStart,
        baselineEndDate: bEnd,
        durationDays: actType === 'MILESTONE' ? 0 : Number(m.durationDays) || auto.totalDays || 30,
        predecessorCodes: m.predecessorCodes || '',
        constraintType: m.constraintType,
        constraintDate: m.constraintDate,
        manHours: m.manHours,
        earlyStartDate: m.earlyStartDate,
        earlyFinishDate: m.earlyFinishDate,
        lateStartDate: m.lateStartDate,
        lateFinishDate: m.lateFinishDate,
        totalFloatDays: m.totalFloatDays,
        freeFloatDays: m.freeFloatDays,
        isCriticalPath: Boolean(m.isCriticalPath),
        plannedProgress: auto.plannedProgress,
        actualProgress: actProgress,
        status:
          (actProgress || auto.plannedProgress) >= 100
            ? 'COMPLETED'
            : (actProgress || auto.plannedProgress) > 0
              ? 'IN_PROGRESS'
              : 'NOT_STARTED',
        unit: m.unit || (actType === 'MILESTONE' ? 'مایلستون' : 'مقطوع'),
        totalQuantity: Number(m.quantity || 1),
        unitPrice: Number(m.unitPrice || 0),
        allocatedAmount: Number(m.allocatedAmount || 0),
      };
    });

    const durationDaysApproved = Math.max(
      1,
      calculateShamsiDayDiff(approvedProj.startDate, approvedProj.endDate) || 365
    );
    const syncedCbsContract: CbsContract = {
      id: `con-${approvedProj.id}`,
      projectId: approvedProj.id,
      number: approvedProj.contractNumber || `PRJ-${approvedProj.id}`,
      title: approvedProj.title,
      type:
        approvedProj.contractType === 'CBS'
          ? 'CBS'
          : approvedProj.contractType === 'LUMP_SUM'
            ? 'LUMP_SUM'
            : approvedProj.contractType === 'COST_PLUS'
              ? 'COST_PLUS'
              : 'UNIT_PRICE',
      status: 'ACTIVE',
      employer: approvedProj.employerName || '',
      contractor: approvedProj.contractorName || '',
      consultant: approvedProj.consultantName || '',
      employerOrgId: approvedProj.employerOrgId,
      contractorOrgId: approvedProj.contractorOrgId,
      consultantOrgId: approvedProj.consultantOrgId,
      issueDate: approvedProj.issueDate || approvedProj.startDate,
      siteDeliveryDate: approvedProj.siteDeliveryDate || approvedProj.startDate,
      startDate: approvedProj.startDate,
      duration: durationDaysApproved,
      initialEndDate: approvedProj.endDate,
      currentEndDate: approvedProj.endDate,
      guaranteePeriodMonths: Number(approvedProj.guaranteePeriodMonths ?? 12),
      initialAmount: Number(approvedProj.initialBudget || 0),
      baseBudgetAmount: Number(approvedProj.baseBudget || approvedProj.initialBudget || 0),
      currency: (approvedProj.currency as any) || 'ریال',
      exchangeRate:
        approvedProj.contractType === 'CBS' &&
        approvedProj.cbsTerms?.hasForeignCurrencyPortion &&
        Number(approvedProj.cbsTerms?.baseExchangeRate) > 0
          ? Number(approvedProj.cbsTerms.baseExchangeRate)
          : 1,
      cbsTerms: approvedProj.cbsTerms,
      lumpSumTerms: approvedProj.lumpSumTerms,
      costPlusTerms: approvedProj.costPlusTerms,
      managementFeePercent:
        approvedProj.contractType === 'COST_PLUS'
          ? Number(approvedProj.costPlusTerms?.baseManagementFeePercent ?? 0)
          : undefined,
      paymentTerms: approvedProj.paymentTerms || '',
      billingPeriod: approvedProj.contractType === 'LUMP_SUM' ? 'بر اساس تحقق مراحل (Milestones)' : 'ماهانه',
      adjustmentPeriod: approvedProj.adjustmentPeriod || '',
      adjustmentBaseQuarter: approvedProj.adjustmentBaseQuarter,
      adjustmentBaseYear: approvedProj.adjustmentBaseYear,
      bidSubmissionDate: approvedProj.bidSubmissionDate,
      advancePaymentPercent: Number(approvedProj.advancePaymentPercent ?? 0),
      advancePaymentAmount: Number(approvedProj.advancePaymentAmount ?? 0),
      advanceRetentionPercent: Number(
        approvedProj.advancePaymentDeductionPercent ?? approvedProj.advancePaymentPercent ?? 0
      ),
      advancePaymentDeductionPercent: Number(
        approvedProj.advancePaymentDeductionPercent ?? approvedProj.advancePaymentPercent ?? 0
      ),
      goodPerformanceRetentionPercent: Number(approvedProj.goodPerformanceRetentionPercent ?? 10),
      insurancePercent: Number(approvedProj.insurancePercent ?? 5),
      taxPercent: Number(approvedProj.taxPercent ?? 3),
      isTaxExempt: Boolean(approvedProj.isTaxExempt),
      includeVat: Boolean(approvedProj.includeVat),
      vatPercent: Number(approvedProj.vatPercent ?? 10),
      materialsOnSitePercent: Number(approvedProj.materialsOnSitePercent ?? 70),
      otherDeductions:
        approvedProj.contractType === 'CBS'
          ? 'طبق شرایط عمومی پیمان EPC (نشریه ۵۴۹۰)'
          : approvedProj.contractType === 'LUMP_SUM'
            ? 'طبق شرایط عمومی پیمان سرجمع (بخشنامه ۶۴۰۵)'
            : approvedProj.contractType === 'COST_PLUS'
              ? approvedProj.costPlusTerms?.deductionsOnFeeOnly
                ? 'طبق قرارداد مدیریت پیمان (مبنای کسور قانونی: صرفاً حق‌الزحمه مدیریت)'
                : 'طبق قرارداد مدیریت پیمان (مبنای کسور قانونی: کل ناخالص کارکرد)'
              : 'طبق شرایط عمومی پیمان (نشریه ۴۳۱۱)',
      specialConditions: String((approvedProj as any).description || ''),
      cbsMapping:
        (approvedProj.contractType === 'CBS' ||
          approvedProj.contractType === 'LUMP_SUM' ||
          approvedProj.contractType === 'COST_PLUS') &&
        approvedProj.cbsMapping?.length
          ? approvedProj.cbsMapping
          : wbsMapping,
      warranties: approvedProj.warranties || [],
      revisions: approvedProj.revisions || [],
      attachments: (approvedProj.attachmentsList || []).map((a: any) => ({
        id: a.id,
        name: a.name,
        type: a.category || a.type || 'سند پیمان',
        size: a.size || '1 MB',
        date: a.date || todayShamsi,
        url: a.url,
        uploadDate: a.date || todayShamsi,
      })),
      notes: approvedProj.notesList || [],
      auditLogs: [
        {
          id: `l-approve-${Date.now()}`,
          user: currentUser?.username || 'system',
          action: 'تایید و ابلاغ قرارداد',
          details: `قرارداد توسط ${adminName} بررسی و تایید نهایی گردید.`,
          date: todayShamsi,
        },
      ],
      createdByUserId: approvedProj.createdByUserId,
      createdByUsername: approvedProj.createdByUsername,
      createdByOrgId: approvedProj.createdByOrgId,
      createdByRole: approvedProj.createdByRole,
      createdByJobLevel: approvedProj.createdByJobLevel,
    };

    persistAndSyncApprovedProject(approvedProj, true, {
      cbsContract: syncedCbsContract,
      syncedMapping: wbsMapping,
      financialCbsMapping:
        (approvedProj.contractType === 'CBS' ||
          approvedProj.contractType === 'LUMP_SUM' ||
          approvedProj.contractType === 'COST_PLUS') &&
        approvedProj.cbsMapping?.length
          ? approvedProj.cbsMapping
          : undefined,
      normalizedEstimates: approvedProj.boqEstimateItems || [],
      planningActivities: planningActs as any,
    });

    ContractGovernanceService.appendAuditRecord({
      projectId: approvedProj.id,
      contractNumber: approvedProj.contractNumber || `PRJ-${approvedProj.id}`,
      projectTitle: approvedProj.title,
      eventType: 'CONTRACT_APPROVED',
      actorUsername: approvedProj.createdByUsername || 'user',
      actorName: approvedProj.submittedForApprovalBy || approvedProj.createdByUsername || 'ثبت‌کننده',
      reviewedByName: adminName,
      summary: `تأیید نهایی و ابلاغ شروع پیمان توسط مدیر کل سیستم انجام و عملیات اجرایی فعال شد.`,
      diffs: [
        {
          id: `diff_approve_${Date.now()}`,
          section: 'BASIC_DATES',
          sectionLabel: 'اطلاعات پایه و زمان‌بندی',
          fieldKey: 'approvalStatus',
          fieldLabel: 'وضعیت تأیید و شروع پیمان',
          changeType: 'MODIFIED',
          oldValue: 'در انتظار تأیید مدیر کل (ثبت اولیه)',
          newValue: 'تأیید و ابلاغ‌شده (فعال در اجرا)',
        },
      ],
    });

    ContractGovernanceService.notifyUserByIdOrUsername({
      actor: currentUser,
      targetUserId: approvedProj.createdByUserId,
      targetUsername: approvedProj.createdByUsername,
      project: approvedProj,
      documentTitle: `تأیید نهایی و ابلاغ شروع قرارداد — ${approvedProj.title}`,
      message: `قرارداد «${approvedProj.title}» (${approvedProj.contractNumber}) توسط مدیر کل سیستم تأیید نهایی شد و هم‌اکنون برای شروع عملیات اجرایی فعال است.`,
      action: 'APPROVE',
    });

    showToast(`پیمان «${approvedProj.title}» تأیید نهایی و برای شروع عملیات اجرایی ابلاغ شد.`, 'success');
  };

  const handleRejectNewContract = (proj: Project, reason: string) => {
    if (!isSystemAdmin) return;
    const adminName = currentUser?.fullName || currentUser?.username || 'مدیر کل سیستم';
    const rejectedProj: Project = {
      ...proj,
      status: 'REGISTERED',
      approvalStatus: 'REJECTED',
      rejectionReason: reason,
      updatedAt: Date.now(),
      auditLogsList: [
        {
          id: `log_${Date.now()}`,
          user: adminName,
          action: 'REJECT_CONTRACT_START',
          details: `رد و برگشت قرارداد جهت اصلاح توسط مدیر کل سیستم — علت: ${reason}`,
          date: getTodayShamsi(),
        },
        ...(proj.auditLogsList || []),
      ],
    };

    const nextList = projects.map((p) => (p.id === proj.id ? rejectedProj : p));
    setProjects(nextList);
    localStorage.setItem('hamyar_projects', JSON.stringify(nextList));
    window.dispatchEvent(new Event('projects-updated'));
    void DatabaseBackupService.flushPendingSync(['hamyar_projects']);

    ContractGovernanceService.appendAuditRecord({
      projectId: proj.id,
      contractNumber: proj.contractNumber || `PRJ-${proj.id}`,
      projectTitle: proj.title,
      eventType: 'CONTRACT_REJECTED',
      actorUsername: proj.createdByUsername || 'user',
      actorName: proj.submittedForApprovalBy || proj.createdByUsername || 'ثبت‌کننده',
      reviewedByName: adminName,
      summary: `قرارداد جدید توسط مدیر کل سیستم برگشت داده شد.`,
      reviewNote: reason,
      diffs: [],
    });

    ContractGovernanceService.notifyUserByIdOrUsername({
      actor: currentUser,
      targetUserId: proj.createdByUserId,
      targetUsername: proj.createdByUsername,
      project: proj,
      documentTitle: `برگشت قرارداد جدید جهت اصلاح — ${proj.title}`,
      message: `قرارداد «${proj.title}» جهت اصلاح توسط مدیر کل سیستم برگشت داده شد. علت: ${reason}`,
      action: 'REJECT',
      targetSubTab: 'my_requests',
    });

    showToast(`قرارداد «${proj.title}» با ذکر علت جهت اصلاح به ثبت‌کننده برگشت داده شد.`, 'warning');
  };

  const handleApproveChangeRequest = (req: ContractChangeRequest, note?: string) => {
    if (!isSystemAdmin) return;
    const targetProject = projects.find((p) => String(p.id) === String(req.projectId));
    if (!targetProject) {
      showToast('قرارداد مرتبط با این درخواست در سامانه یافت نشد.', 'error');
      return;
    }

    if (req.requestType === 'EDIT' && req.proposedProject) {
      const mergedProject: Project = {
        ...req.proposedProject,
        // Enforce immutability of contractType on already-approved contracts
        contractType: targetProject.contractType,
        approvalStatus: 'APPROVED',
        approvedBy: targetProject.approvedBy || currentUser?.fullName || currentUser?.username,
        approvedAt: targetProject.approvedAt || Date.now(),
        approvedShamsiDate: targetProject.approvedShamsiDate || getTodayShamsi(),
        updatedAt: Date.now(),
      };
      const hasWbsChangeInReq = (req.diffs || []).some((d) => d.section === 'WBS_ESTIMATE');
      persistAndSyncApprovedProject(mergedProject, true, req.proposedSyncPayload, {
        syncWbsAndPlanning: hasWbsChangeInReq,
      });
    } else if (
      (req.requestType === 'ARCHIVE' && targetProject.status !== 'ARCHIVED') ||
      (req.requestType === 'RESTORE' && targetProject.status === 'ARCHIVED')
    ) {
      executeArchiveToggle(targetProject, req.reason, true);
    }

    ContractGovernanceService.resolveChangeRequest(req.id, 'APPROVED', currentUser, note);
    showToast(`درخواست تغییر پیمان «${req.projectTitle}» تأیید و با موفقیت روی قرارداد اعمال شد.`, 'success');
  };

  const handleRejectChangeRequest = (req: ContractChangeRequest, note: string) => {
    if (!isSystemAdmin) return;
    ContractGovernanceService.resolveChangeRequest(req.id, 'REJECTED', currentUser, note);
    showToast(`درخواست تغییر پیمان «${req.projectTitle}» رد شد و نسخه فعلی قرارداد بدون تغییر باقی ماند.`, 'warning');
  };

  const handleOpenDeleteModal = (proj: Project) => {
    setProjectToDelete(proj.id);
    setDeleteConfirmInput('');
    setIsDeleteModalOpen(true);
  };

  const handleRequestArchiveToggle = (proj: Project) => {
    if (!canCreate && !isSystemAdmin) {
      showToast('شما مجوز تغییر وضعیت یا بایگانی قرارداد را ندارید.', 'error');
      return;
    }
    setArchiveModalProject(proj);
  };

  const executeArchiveToggle = (
    targetProject: Project,
    reason?: string,
    skipDirectAudit?: boolean
  ) => {
    const isCurrentlyArchived = targetProject.status === 'ARCHIVED';
    const restoredStatus: Project['status'] =
      targetProject.previousStatus && targetProject.previousStatus !== 'ARCHIVED'
        ? targetProject.previousStatus
        : 'ACTIVE';
    const nextStatus: Project['status'] = isCurrentlyArchived ? restoredStatus : 'ARCHIVED';
    const nowStr = getTodayShamsi();
    const actorName = currentUser?.fullName || currentUser?.username || 'مدیر کل سیستم';
    const auditEntry = {
      id: `log_${Date.now()}`,
      user: actorName,
      action: isCurrentlyArchived ? 'RESTORE_PROJECT' : 'ARCHIVE_PROJECT',
      details: isCurrentlyArchived
        ? `قرارداد از بایگانی بازگردانی شد و به وضعیت «${getContractStatusMeta(restoredStatus).label}» برگشت.`
        : `قرارداد به صورت امن بایگانی شد${reason ? ` — علت: ${reason}` : ''} (تمامی سوابق سایر بخش‌ها محفوظ است).`,
      date: nowStr,
    };

    const nextList = projects.map((p) =>
      p.id === targetProject.id
        ? {
            ...p,
            status: nextStatus,
            previousStatus: isCurrentlyArchived ? undefined : p.status,
            archivedAt: isCurrentlyArchived ? undefined : Date.now(),
            archiveReason: isCurrentlyArchived ? undefined : reason,
            updatedAt: Date.now(),
            auditLogsList: [auditEntry, ...(p.auditLogsList || [])],
          }
        : p
    );
    setProjects(nextList);
    localStorage.setItem('hamyar_projects', JSON.stringify(nextList));

    try {
      const adminRaw = localStorage.getItem('system_admin_projects');
      if (adminRaw) {
        const adminList = JSON.parse(adminRaw);
        if (Array.isArray(adminList)) {
          const syncedAdmin = adminList.map((ap: any) =>
            String(ap.id) === String(targetProject.id)
              ? { ...ap, status: nextStatus, isActive: nextStatus !== 'ARCHIVED', updatedAt: Date.now() }
              : ap
          );
          localStorage.setItem('system_admin_projects', JSON.stringify(syncedAdmin));
        }
      }
    } catch {}

    if (!skipDirectAudit) {
      ContractGovernanceService.appendAuditRecord({
        projectId: targetProject.id,
        contractNumber: targetProject.contractNumber || `PRJ-${targetProject.id}`,
        projectTitle: targetProject.title,
        eventType: isCurrentlyArchived ? 'DIRECT_RESTORE' : 'DIRECT_ARCHIVE',
        actorUsername: currentUser?.username || 'admin',
        actorName,
        actorRole: 'مدیر کل سیستم',
        reviewedByName: actorName,
        summary: isCurrentlyArchived
          ? `بازگردانی مستقیم قرارداد از بایگانی توسط مدیر کل سیستم.`
          : `بایگانی مستقیم قرارداد توسط مدیر کل سیستم.`,
        reason,
        diffs: [
          {
            id: `diff_arch_${Date.now()}`,
            section: 'BASIC_DATES',
            sectionLabel: 'اطلاعات پایه و زمان‌بندی',
            fieldKey: 'status',
            fieldLabel: 'وضعیت پیمان',
            changeType: 'MODIFIED',
            oldValue: getContractStatusMeta(targetProject.status).label,
            newValue: getContractStatusMeta(nextStatus).label,
          },
        ],
      });
    }

    window.dispatchEvent(new Event('projects-updated'));
    window.dispatchEvent(new Event('storage'));
    void DatabaseBackupService.flushPendingSync([
      'hamyar_projects',
      'system_admin_projects',
      'system_admin_access',
      'hamyar_cbs_contracts',
    ]);
  };

  const handleConfirmArchiveToggle = (targetProject: Project, reason?: string) => {
    if (!canCreate && !isSystemAdmin) {
      showToast('شما مجوز تغییر وضعیت یا بایگانی قرارداد را ندارید.', 'error');
      return;
    }

    const isCurrentlyArchived = targetProject.status === 'ARCHIVED';
    const restoredStatus: Project['status'] =
      targetProject.previousStatus && targetProject.previousStatus !== 'ARCHIVED'
        ? targetProject.previousStatus
        : 'ACTIVE';

    // Non-System-Admin must submit an archive/restore request to System Admin
    if (!isSystemAdmin) {
      const requestType = isCurrentlyArchived ? 'RESTORE' : 'ARCHIVE';
      const res = ContractGovernanceService.submitChangeRequest({
        project: targetProject,
        requestType,
        actor: currentUser,
        reason: reason || (isCurrentlyArchived ? 'درخواست بازگردانی از بایگانی' : 'درخواست بایگانی قرارداد'),
        diffs: [
          {
            id: `diff_arch_req_${Date.now()}`,
            section: 'BASIC_DATES',
            sectionLabel: 'اطلاعات پایه و زمان‌بندی',
            fieldKey: 'status',
            fieldLabel: 'وضعیت پیمان',
            changeType: 'MODIFIED',
            oldValue: getContractStatusMeta(targetProject.status).label,
            newValue: isCurrentlyArchived
              ? getContractStatusMeta(restoredStatus).label
              : 'بایگانی‌شده',
          },
        ],
      });
      setArchiveModalProject(null);
      if (!res.ok) {
        showToast(res.error || 'امکان ثبت درخواست وجود ندارد.', 'warning');
        return;
      }
      showToast(
        isCurrentlyArchived
          ? `درخواست بازگردانی پیمان «${targetProject.title}» برای بررسی و تأیید به مدیر کل سیستم ارسال شد.`
          : `درخواست بایگانی پیمان «${targetProject.title}» برای بررسی و تأیید به مدیر کل سیستم ارسال شد.`,
        'success'
      );
      return;
    }

    // SYSTEM_ADMIN direct archive / restore
    executeArchiveToggle(targetProject, reason);
    setArchiveModalProject(null);
    if (isDeleteModalOpen && projectToDelete === targetProject.id) {
      setIsDeleteModalOpen(false);
      setProjectToDelete(null);
      setDeleteConfirmInput('');
    }
    showToast(
      isCurrentlyArchived
        ? `پیمان «${targetProject.title}» با موفقیت به وضعیت «${getContractStatusMeta(restoredStatus).label}» بازگردانی شد.`
        : `پیمان «${targetProject.title}» به بخش «بایگانی‌شده» منتقل شد و در هر زمان قابل بازگردانی است.`,
      'success'
    );
  };

  // SYSTEM_ADMIN-only Contract Backup Export / Import handlers (Protected by Server-Verified Admin Password Gate)
  const handleExportSingleContractBackup = (proj: Project) => {
    if (!isSystemAdmin) {
      showToast('پشتیبان‌گیری قرارداد فقط برای مدیر کل سیستم مجاز است.', 'error');
      return;
    }
    setAdminPasswordGate({
      title: 'تأیید رمز مدیر کل جهت پشتیبان‌گیری قرارداد',
      description: `برای دریافت فایل پشتیبان کامل پیمان «${proj.title}» (${proj.contractNumber || proj.id}) همراه با تمامی اسناد ماژول‌ها، رمز ورود مدیر کل سیستم را وارد کنید.`,
      actionLabel: 'تأیید رمز و دانلود پشتیبان',
      actionContext: `پشتیبان‌گیری تکی پیمان ${proj.contractNumber || proj.id}`,
      tone: 'warning',
      onVerified: async () => {
        try {
          const res = await ContractBackupService.exportSingleContractBackup(proj);
          ContractGovernanceService.appendAuditRecord({
            projectId: proj.id,
            contractNumber: proj.contractNumber || `PRJ-${proj.id}`,
            projectTitle: proj.title,
            eventType: 'BACKUP_EXPORT',
            actorUsername: currentUser?.username || 'admin',
            actorName: currentUser?.fullName || currentUser?.username || 'مدیر کل سیستم',
            actorRole: 'مدیر کل سیستم',
            summary: `فایل پشتیبان کامل پیمان (${res.totalRecords.toLocaleString('fa-IR')} سند وابسته) پس از احراز رمز مدیر کل دانلود شد.`,
            diffs: [],
          });
          setAdminPasswordGate(null);
          showToast(
            `پشتیبان کامل پیمان «${proj.title}» همراه با ${res.totalRecords.toLocaleString('fa-IR')} سند وابسته دانلود شد.`,
            'success'
          );
        } catch (err: any) {
          setAdminPasswordGate(null);
          showToast(err?.message || 'خطا در تهیه فایل پشتیبان قرارداد.', 'error');
        }
      },
    });
  };

  const handleExportAllContractsBackup = () => {
    if (!isSystemAdmin) {
      showToast('پشتیبان‌گیری قراردادها فقط برای مدیر کل سیستم مجاز است.', 'error');
      return;
    }
    setAdminPasswordGate({
      title: 'تأیید رمز مدیر کل جهت پشتیبان‌گیری جامع قراردادها',
      description: `برای تهیه فایل پشتیبان جامع از تمام ${projects.length.toLocaleString('fa-IR')} قرارداد و کل اسناد وابسته آن‌ها، رمز ورود مدیر کل سیستم را وارد کنید.`,
      actionLabel: 'تأیید رمز و دانلود پشتیبان جامع',
      actionContext: `پشتیبان‌گیری گروهی (${projects.length} قرارداد)`,
      tone: 'warning',
      onVerified: async () => {
        try {
          const res = await ContractBackupService.exportAllContractsBackup(projects);
          ContractGovernanceService.appendAuditRecord({
            projectId: 'ALL',
            contractNumber: 'ALL-CONTRACTS',
            projectTitle: `کل قراردادهای سامانه (${res.contractCount.toLocaleString('fa-IR')} پیمان)`,
            eventType: 'BACKUP_EXPORT',
            actorUsername: currentUser?.username || 'admin',
            actorName: currentUser?.fullName || currentUser?.username || 'مدیر کل سیستم',
            actorRole: 'مدیر کل سیستم',
            summary: `پشتیبان جامع ${res.contractCount.toLocaleString('fa-IR')} قرارداد (${res.totalRecords.toLocaleString('fa-IR')} سند وابسته) پس از احراز رمز مدیر کل دانلود شد.`,
            diffs: [],
          });
          setAdminPasswordGate(null);
          showToast(
            `پشتیبان جامع ${res.contractCount.toLocaleString('fa-IR')} قرارداد همراه با ${res.totalRecords.toLocaleString('fa-IR')} سند وابسته دانلود شد.`,
            'success'
          );
        } catch (err: any) {
          setAdminPasswordGate(null);
          showToast(err?.message || 'خطا در تهیه فایل پشتیبان قراردادها.', 'error');
        }
      },
    });
  };

  const handleRequestOpenImportBackupModal = () => {
    if (!isSystemAdmin) {
      showToast('وارد کردن پشتیبان قرارداد فقط برای مدیر کل سیستم مجاز است.', 'error');
      return;
    }
    setAdminPasswordGate({
      title: 'تأیید رمز مدیر کل جهت وارد کردن پشتیبان قرارداد',
      description:
        'وارد کردن و بازیابی پشتیبان می‌تواند اطلاعات قراردادها و اسناد ماژول‌ها را تغییر دهد. جهت ادامه، رمز ورود مدیر کل سیستم را وارد کنید.',
      actionLabel: 'تأیید رمز و ورود به بخش بازیابی',
      actionContext: 'وارد کردن فایل پشتیبان قرارداد',
      tone: 'primary',
      onVerified: () => {
        setAdminPasswordGate(null);
        setIsBackupImportModalOpen(true);
      },
    });
  };

  const handleContractBackupImported = (summary: { importedCount: number; totalModuleRecords: number }) => {
    try {
      const saved = localStorage.getItem('hamyar_projects');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setProjects(parsed);
      }
    } catch {}
    ContractGovernanceService.appendAuditRecord({
      projectId: 'IMPORT',
      contractNumber: 'BACKUP-RESTORE',
      projectTitle: `بازیابی پشتیبان (${summary.importedCount.toLocaleString('fa-IR')} قرارداد)`,
      eventType: 'BACKUP_IMPORT',
      actorUsername: currentUser?.username || 'admin',
      actorName: currentUser?.fullName || currentUser?.username || 'مدیر کل سیستم',
      actorRole: 'مدیر کل سیستم',
      summary: `${summary.importedCount.toLocaleString('fa-IR')} قرارداد همراه با ${summary.totalModuleRecords.toLocaleString('fa-IR')} سند وابسته پس از احراز رمز مدیر کل وارد سامانه شد.`,
      diffs: [],
    });
    setStorageTick((t) => t + 1);
    setIsBackupImportModalOpen(false);
    showToast(
      `${summary.importedCount.toLocaleString('fa-IR')} قرارداد همراه با ${summary.totalModuleRecords.toLocaleString('fa-IR')} سند وابسته با موفقیت در سامانه بازیابی شد.`,
      'success'
    );
  };

  const handleDelete = () => {
    if (!projectToDelete) return;
    const targetProject = projects.find((p) => String(p.id) === String(projectToDelete));
    if (!targetProject) {
      setIsDeleteModalOpen(false);
      setProjectToDelete(null);
      return;
    }

    if (!isSystemAdmin) {
      showToast('حذف قطعی قرارداد منحصراً با مجوز و رمز ورود مدیر کل سیستم امکان‌پذیر است.', 'error');
      return;
    }

    const expectedToken = String(targetProject.contractNumber || targetProject.title || '').trim();
    const normalizedExpected = normalizeContractVerificationToken(expectedToken);
    const normalizedInput = normalizeContractVerificationToken(deleteConfirmInput);
    if (normalizedExpected && normalizedInput !== normalizedExpected) {
      showToast(`لطفاً شماره قرارداد «${expectedToken}» را به درستی جهت تأیید وارد کنید.`, 'warning');
      return;
    }

    const targetId = projectToDelete;
    setIsDeleteModalOpen(false);
    setAdminPasswordGate({
      title: 'تأیید نهایی حذف قطعی قرارداد با رمز مدیر کل',
      description: `قرارداد «${targetProject.title}» (${targetProject.contractNumber || targetId}) و تمام اسناد وابسته آن به صورت غیرقابل بازگشت حذف خواهند شد. برای اجرای نهایی، رمز ورود مدیر کل سیستم را وارد کنید.`,
      actionLabel: 'تأیید رمز و حذف قطعی قرارداد',
      actionContext: `حذف قطعی قرارداد ${targetProject.contractNumber || targetId} (${targetProject.title})`,
      tone: 'danger',
      onVerified: () => {
        setProjects((prev) => prev.filter((p) => String(p.id) !== String(targetId)));
        DocumentCascadeService.deleteProjectCascade(targetId);
        ContractGovernanceService.appendAuditRecord({
          projectId: targetProject.id,
          contractNumber: targetProject.contractNumber || `PRJ-${targetProject.id}`,
          projectTitle: targetProject.title,
          eventType: 'HARD_DELETE',
          actorUsername: currentUser?.username || 'admin',
          actorName: currentUser?.fullName || currentUser?.username || 'مدیر کل سیستم',
          actorRole: 'مدیر کل سیستم',
          summary: `قرارداد و تمام سوابق وابسته آن پس از تأیید شماره پیمان و احراز رمز مدیر کل به صورت قطعی حذف شد.`,
          diffs: [],
        });
        setAdminPasswordGate(null);
        setProjectToDelete(null);
        setDeleteConfirmInput('');
        setStorageTick((t) => t + 1);
        showToast(`پیمان «${targetProject.title}» و سوابق وابسته به آن با موفقیت حذف شد.`, 'success');
      },
    });
  };

  const displayedProjects = useMemo(() => {
    return projects.filter(p => {
      // 1. Standard project access check (already assigned by System Admin)
      if (SystemAdminService.canUserAccessProject(p.id, currentUser)) {
        return true;
      }

      // 2. Exception specifically for Contract Management ("مدیریت قراردادها"):
      // When Employer PM or Employer Workshop Supervisor registered a contract/project,
      // display ONLY their own organization's unallocated/registered contracts before System Admin assigns them.
      if (isEmployerPmorWS) {
        if (p.createdByUserId && currentUser?.id && String(p.createdByUserId) === String(currentUser.id)) {
          return true;
        }
        if (p.createdByUsername && currentUser?.username && String(p.createdByUsername).trim().toLowerCase() === String(currentUser.username).trim().toLowerCase()) {
          return true;
        }
        if (p.createdByOrgId && currentUser?.orgId && String(p.createdByOrgId) === String(currentUser.orgId)) {
          return true;
        }
        if (p.employerOrgId && currentUser?.orgId && String(p.employerOrgId) === String(currentUser.orgId)) {
          return true;
        }
      }

      return false;
    });
  }, [projects, currentUser, isEmployerPmorWS]);

  const isCbs = formData.contractType === 'CBS';
  const isBreakdownContract = formData.contractType === 'CBS' || formData.contractType === 'LUMP_SUM' || formData.contractType === 'COST_PLUS';
  const isPriceList = formData.contractType === 'فهرست بهایی';

  const modalTabs = [
    { id: 'info', label: '۱. شناسنامه و نقاط عطف زمانی', icon: <Info size={17}/> },
    { id: 'stakeholders_finance', label: '۲. ارکان، مبالغ و کسورات قانونی', icon: <Users size={17}/> },
    { id: 'warranties', label: '۳. تضامین و بیمه‌نامه‌های پیمان', icon: <ShieldCheck size={17}/> },
    {
      id: 'revisions',
      label: formData.contractType === 'COST_PLUS'
        ? '۴. الحاقیه‌ها و سقف تضمین‌شده (GMP)'
        : formData.contractType === 'LUMP_SUM'
          ? '۴. الحاقیه‌ها و سقف تغییرات سرجمع'
          : formData.contractType === 'CBS'
            ? '۴. الحاقیه‌ها و سقف تغییرات ساختار شکست'
            : '۴. الحاقیه‌ها و تراز ماده ۲۹ (۲۵٪)',
      icon: <History size={17}/>
    },
    {
      id: 'wbs_schedule',
      label: formData.contractType === 'فهرست بهایی'
        ? '۵. برآورد پیمان، ساختار شکست (WBS/CBS) و زمان‌بندی'
        : formData.contractType === 'LUMP_SUM'
          ? '۵. ساختار شکست مقطوع (WBS)، مراحل پرداخت و زمان‌بندی'
          : formData.contractType === 'COST_PLUS'
            ? '۵. ساختار شکست هزینه‌های هدف (Target Cost) و زمان‌بندی'
            : '۵. ساختار شکست یکپارچه (WBS / CBS) و زمان‌بندی',
      icon: <FolderKanban size={17}/>
    },
    ...(formData.contractType === 'فهرست بهایی' ? [{
      id: 'structure',
      label: '۶. فهارس بهای پایه پیمان',
      icon: <Layers size={17}/>
    }] : []),
    ...(isCbs ? [{
      id: 'pbs',
      label: '۶. ساختار درختی مهندسی (PBS)',
      icon: <Network size={17}/>
    }] : []),
    ...(isCbs ? [] : [{ 
      id: 'technical', 
      label: formData.contractType === 'LUMP_SUM' 
        ? '۶. ضوابط پرداخت سرجمع، تعدیل و کارهای جدید' 
        : formData.contractType === 'COST_PLUS' 
          ? '۶. حق‌الزحمه مدیریت پیمان و تنخواه‌گردان' 
          : '۷. ضرایب پیمان', 
      icon: <Percent size={17}/> 
    }]),
    {
      id: 'settings',
      label: formData.contractType === 'فهرست بهایی' ? '۸. تقویم و تنظیمات کارگاه' : '۷. تقویم و تنظیمات کارگاه',
      icon: <Settings size={17}/>
    },
    {
      id: 'notes_attach',
      label: formData.contractType === 'فهرست بهایی' ? '۹. آرشیو مستندات و لاگ حسابرسی' : '۸. آرشیو مستندات و لاگ حسابرسی',
      icon: <MessageSquare size={17}/>
    },
  ];

  // Precompute metrics per displayed project once so filtering, sorting, table, and dashboard reuse O(1) values
  const projectMetricsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        fin: ReturnType<typeof getProjectFinancials>;
        tm: ReturnType<typeof getProjectTimeAndEvmMetrics>;
        expiringWarrantyCount: number;
        depSummary: ProjectDependencySummary;
      }
    >();
    displayedProjects.forEach(p => {
      const fin = getProjectFinancials(p);
      const tm = getProjectTimeAndEvmMetrics(p);
      const expiringWarrantyCount = (p.warranties || []).filter(w => {
        const st = getWarrantyStatusInfo(w);
        return st.tone === 'warning' || st.tone === 'expired';
      }).length;
      const depSummary = getProjectDependencySummary(p.id);
      map.set(p.id, { fin, tm, expiringWarrantyCount, depSummary });
    });
    return map;
  }, [displayedProjects, externalProjectIndex]);

  // Filtered & sorted projects for Registry & Dashboard
  const filteredProjects = useMemo(() => {
    const list = displayedProjects.filter(p => {
      const isArchived = p.status === 'ARCHIVED';
      if (archiveScope === 'ACTIVE' && isArchived) return false;
      if (archiveScope === 'ARCHIVED' && !isArchived) return false;

      const q = searchQuery.trim().toLowerCase();
      const matchQuery = !q ||
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.contractNumber || '').toLowerCase().includes(q) ||
        String(p.employerName || '').toLowerCase().includes(q) ||
        String(p.contractorName || '').toLowerCase().includes(q) ||
        String(p.consultantName || '').toLowerCase().includes(q) ||
        String(p.location || '').toLowerCase().includes(q);
      const matchType = filterContractType === 'ALL' || p.contractType === filterContractType;
      const matchStatus = archiveScope === 'ARCHIVED' || filterStatus === 'ALL' || p.status === filterStatus;

      const meta = projectMetricsMap.get(p.id);
      let matchRisk = true;
      if (riskFilter === 'WARRANTIES') {
        matchRisk = (meta?.expiringWarrantyCount || 0) > 0;
      } else if (riskFilter === 'ARTICLE29') {
        matchRisk = Boolean(meta?.fin.isOver25 || meta?.fin.isNear25);
      } else if (riskFilter === 'WBS') {
        matchRisk = Boolean(meta && meta.tm.wbsRowCount > 0 && !meta.tm.isWbsBalanced);
      }

      return matchQuery && matchType && matchStatus && matchRisk;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      const ma = projectMetricsMap.get(a.id);
      const mb = projectMetricsMap.get(b.id);
      if (sortBy === 'BUDGET_DESC') {
        const ba = convertToPortfolioCurrency(ma?.fin.currentCeiling || 0, a.currency, portfolioCurrency);
        const bb = convertToPortfolioCurrency(mb?.fin.currentCeiling || 0, b.currency, portfolioCurrency);
        return bb - ba;
      }
      if (sortBy === 'RISK_DESC') {
        const ra = Math.max(ma?.fin.positivePct || 0, ma?.fin.negativePct || 0, (ma?.fin.newWorkPct || 0) * 2.5);
        const rb = Math.max(mb?.fin.positivePct || 0, mb?.fin.negativePct || 0, (mb?.fin.newWorkPct || 0) * 2.5);
        return rb - ra;
      }
      if (sortBy === 'SPI_ASC') {
        return (ma?.tm.spi ?? 1) - (mb?.tm.spi ?? 1);
      }
      // NEWEST
      return Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0);
    });
    return sorted;
  }, [displayedProjects, archiveScope, searchQuery, filterContractType, filterStatus, riskFilter, sortBy, projectMetricsMap, portfolioCurrency]);

  // Portfolio-wide Executive Aggregations (currency-normalized to portfolioCurrency)
  const portfolioMetrics = useMemo(() => {
    let totalInitial = 0;
    let totalRevisions = 0;
    let totalCeiling = 0;
    let totalCertified = 0;
    let totalInProgressWork = 0;
    let totalBacklog = 0;
    let totalRetentionHeld = 0;
    let totalEarnedValue = 0;
    let activeCount = 0;
    let archivedCount = 0;
    let totalWarranties = 0;
    let totalWarrantyValue = 0;
    let hasMixedCurrencies = false;
    const seenCurrencies = new Set<PortfolioCurrency>();

    const expiringWarranties: { project: Project; warranty: ContractWarranty; info: ReturnType<typeof getWarrantyStatusInfo> }[] = [];
    const highVariationProjects: { project: Project; fin: ReturnType<typeof getProjectFinancials> }[] = [];
    const unbalancedWbsProjects: { project: Project; tm: ReturnType<typeof getProjectTimeAndEvmMetrics> }[] = [];
    const guaranteeTrackingItems: { project: Project; guarantee: ContractGuaranteeRetentionStatus }[] = [];
    const typeCounts: Record<string, { label: string; count: number; ceiling: number }> = {
      'فهرست بهایی': { label: 'فهرست بهایی', count: 0, ceiling: 0 },
      CBS: { label: 'ساختار شکست (CBS)', count: 0, ceiling: 0 },
      LUMP_SUM: { label: 'سرجمع (مقطوع)', count: 0, ceiling: 0 },
      COST_PLUS: { label: 'مدیریت پیمان', count: 0, ceiling: 0 },
    };

    let weightedPlanSum = 0;
    let weightedActSum = 0;
    let weightBaseSum = 0;

    displayedProjects.forEach(p => {
      const meta = projectMetricsMap.get(p.id);
      const fin = meta?.fin || getProjectFinancials(p);
      const tm = meta?.tm || getProjectTimeAndEvmMetrics(p);
      const unit = normalizeCurrencyUnit(p.currency);
      seenCurrencies.add(unit);

      const convInitial = convertToPortfolioCurrency(fin.initialBudget, p.currency, portfolioCurrency);
      const convRevs = convertToPortfolioCurrency(fin.revisionsDelta, p.currency, portfolioCurrency);
      const convCeiling = convertToPortfolioCurrency(fin.currentCeiling, p.currency, portfolioCurrency);
      const convCertified = convertToPortfolioCurrency(fin.certifiedWork, p.currency, portfolioCurrency);
      const convInProgress = convertToPortfolioCurrency(fin.inProgressWork || 0, p.currency, portfolioCurrency);
      const convBacklog = convertToPortfolioCurrency(fin.remainingBacklog, p.currency, portfolioCurrency);

      totalInitial += convInitial;
      totalRevisions += convRevs;
      totalCeiling += convCeiling;
      totalCertified += convCertified;
      totalInProgressWork += convInProgress;
      totalBacklog += convBacklog;

      const evm = computeContractEvmSnapshot(fin, tm.plannedProgress, tm.actualProgress);
      totalEarnedValue += convertToPortfolioCurrency(evm.earnedValue, p.currency, portfolioCurrency);

      const guarantee = computeGuaranteeAndRetentionStatus(p, fin);
      if (p.status !== 'ARCHIVED') {
        totalRetentionHeld += convertToPortfolioCurrency(
          guarantee.currentlyHeldRetention,
          p.currency,
          portfolioCurrency
        );
        if (
          guarantee.tempDeliveryDate ||
          guarantee.finalDeliveryDate ||
          guarantee.totalRetentionDeducted > 0 ||
          p.status === 'COMPLETED'
        ) {
          guaranteeTrackingItems.push({ project: p, guarantee });
        }
      }

      if (p.status === 'ACTIVE' || p.status === 'REGISTERED') activeCount++;
      if (p.status === 'ARCHIVED') archivedCount++;

      const typeKey = typeCounts[p.contractType || 'فهرست بهایی'] ? (p.contractType || 'فهرست بهایی') : 'فهرست بهایی';
      typeCounts[typeKey].count += 1;
      typeCounts[typeKey].ceiling += convCeiling;

      const wBase = convCeiling > 0 ? convCeiling : 1;
      weightedPlanSum += tm.plannedProgress * wBase;
      weightedActSum += tm.actualProgress * wBase;
      weightBaseSum += wBase;

      if (fin.isOver25 || fin.isNear25) {
        highVariationProjects.push({ project: p, fin });
      }
      if (tm.wbsRowCount > 0 && !tm.isWbsBalanced) {
        unbalancedWbsProjects.push({ project: p, tm });
      }

      (p.warranties || []).forEach(w => {
        if (w.status === 'ACTIVE' || w.status === 'EXTENDED') {
          totalWarranties++;
          totalWarrantyValue += convertToPortfolioCurrency(Number(w.amount || 0), p.currency, portfolioCurrency);
        }
        const info = getWarrantyStatusInfo(w);
        if (info.tone === 'warning' || info.tone === 'expired') {
          expiringWarranties.push({ project: p, warranty: w, info });
        }
      });
    });

    hasMixedCurrencies = seenCurrencies.size > 1;
    const avgPlanned = weightBaseSum > 0 ? Number((weightedPlanSum / weightBaseSum).toFixed(1)) : 0;
    const avgActual = weightBaseSum > 0 ? Number((weightedActSum / weightBaseSum).toFixed(1)) : 0;
    const portfolioSpi = avgPlanned > 0 ? Number((avgActual / avgPlanned).toFixed(2)) : 1.0;
    const portfolioCpi =
      totalCertified > 0 && totalEarnedValue > 0
        ? Number(Math.min(9.99, totalEarnedValue / totalCertified).toFixed(2))
        : null;

    const guaranteePhaseRank: Record<ContractGuaranteeRetentionStatus['phase'], number> = {
      GUARANTEE_MATURED_PENDING_FINAL: 0,
      GUARANTEE_ENDING_SOON: 1,
      TEMP_DELIVERED_WARRANTY_ACTIVE: 2,
      IN_EXECUTION: 3,
      FINAL_DELIVERED_CLOSED: 4,
    };
    guaranteeTrackingItems.sort(
      (a, b) => guaranteePhaseRank[a.guarantee.phase] - guaranteePhaseRank[b.guarantee.phase]
    );

    return {
      totalInitial,
      totalRevisions,
      totalCeiling,
      totalCertified,
      totalInProgressWork,
      totalBacklog,
      totalRetentionHeld,
      activeCount,
      nonArchivedCount: displayedProjects.length - archivedCount,
      archivedCount,
      totalWarranties,
      totalWarrantyValue,
      hasMixedCurrencies,
      expiringWarranties,
      highVariationProjects,
      unbalancedWbsProjects,
      guaranteeTrackingItems,
      typeDistribution: Object.entries(typeCounts)
        .map(([key, val]) => ({ key, ...val }))
        .filter(item => item.count > 0),
      avgPlanned,
      avgActual,
      portfolioSpi,
      portfolioCpi,
    };
  }, [displayedProjects, projectMetricsMap, portfolioCurrency]);

  return (
    <div className="theme-adaptive-module space-y-6 pb-12 text-right text-stone-900 dark:text-slate-100" dir="rtl">
      
      <ContractsPortfolioView
        displayedProjects={displayedProjects}
        filteredProjects={filteredProjects}
        projectMetricsMap={projectMetricsMap}
        portfolioMetrics={portfolioMetrics}
        mainViewTab={mainViewTab}
        setMainViewTab={setMainViewTab}
        archiveScope={archiveScope}
        setArchiveScope={setArchiveScope}
        portfolioCurrency={portfolioCurrency}
        setPortfolioCurrency={setPortfolioCurrency}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        filterContractType={filterContractType}
        setFilterContractType={setFilterContractType}
        filterStatus={filterStatus}
        setFilterStatus={setFilterStatus}
        riskFilter={riskFilter}
        setRiskFilter={setRiskFilter}
        sortBy={sortBy}
        setSortBy={setSortBy}
        canCreate={canCreate}
        canAssignProjectOrgs={canAssignProjectOrgs}
        isSystemAdmin={isSystemAdmin}
        pendingApprovalCount={pendingApprovalProjects.length}
        pendingChangeRequestCount={pendingChangeRequests.length}
        pendingRequestByProjectId={pendingRequestByProjectId}
        onQuickApproveContract={(proj) => handleApproveNewContract(proj)}
        onOpenContract360={(proj) => setDrawer360ProjectId(proj.id)}
        showMyRequestsTab={!isSystemAdmin && (canCreate || mySubmittedContracts.length > 0 || myChangeRequests.length > 0)}
        myRequestsCount={myOpenRequestsCount}
        myRequestsViewContent={
          !isSystemAdmin ? (
            <MyContractRequestsPanel
              mySubmittedContracts={mySubmittedContracts}
              myChangeRequests={myChangeRequests}
              getContractTypeLabel={getContractTypeLabel}
              onEditRejectedOrPendingContract={(proj) => handleOpenModal(proj)}
              onOpenContract360={(proj) => setDrawer360ProjectId(proj.id)}
              projectsById={projectsByIdMap}
            />
          ) : null
        }
        governanceViewContent={
          isSystemAdmin ? (
            <ContractGovernancePanel
              projects={projects}
              pendingContracts={pendingApprovalProjects}
              changeRequests={changeRequests}
              auditRecords={auditRecords}
              getContractTypeLabel={getContractTypeLabel}
              onApproveNewContract={handleApproveNewContract}
              onRejectNewContract={handleRejectNewContract}
              onApproveChangeRequest={handleApproveChangeRequest}
              onRejectChangeRequest={handleRejectChangeRequest}
              onPreviewProjectDatasheet={(proj) => handlePrintProjectContractSummary(proj)}
            />
          ) : null
        }
        normalizeCurrencyUnit={normalizeCurrencyUnit}
        getContractTypeLabel={getContractTypeLabel}
        getContractStatusMeta={getContractStatusMeta}
        getWarrantyStatusInfo={getWarrantyStatusInfo}
        resolveParticipatingOrgs={(proj) => SystemAdminService.resolveProjectParticipatingOrgs(proj)}
        onCreateNew={() => handleOpenModal(null)}
        onEditProject={(proj) => handleOpenModal(proj)}
        onPrintProject={(proj) => handlePrintProjectContractSummary(proj)}
        onAssignOrgs={(proj) => handleOpenOrgAssignModal(proj)}
        onRequestArchiveToggle={(proj) => handleRequestArchiveToggle(proj)}
        onRequestDelete={(proj) => handleOpenDeleteModal(proj)}
        onExportExcel={() => handleExportProjectsExcel(filteredProjects)}
        onExportSingleContractBackup={(proj) => handleExportSingleContractBackup(proj)}
        onExportAllContractsBackup={() => handleExportAllContractsBackup()}
        onOpenImportBackupModal={() => handleRequestOpenImportBackupModal()}
      />

      {drawer360ProjectId && (() => {
        const activeDrawerProj = projects.find((p) => String(p.id) === String(drawer360ProjectId));
        if (!activeDrawerProj) return null;
        const rowMetrics = projectMetricsMap.get(activeDrawerProj.id);
        const fin = rowMetrics?.fin || getProjectFinancials(activeDrawerProj);
        const tm = rowMetrics?.tm || getProjectTimeAndEvmMetrics(activeDrawerProj);
        return (
          <Contract360Drawer
            project={activeDrawerProj}
            fin={fin}
            tm={tm}
            isSystemAdmin={isSystemAdmin}
            canCreate={canCreate}
            changeRequests={changeRequests}
            auditRecords={auditRecords}
            normalizeCurrencyUnit={normalizeCurrencyUnit}
            getContractTypeLabel={getContractTypeLabel}
            getContractStatusMeta={getContractStatusMeta}
            getWarrantyStatusInfo={getWarrantyStatusInfo}
            resolveParticipatingOrgs={(proj) => SystemAdminService.resolveProjectParticipatingOrgs(proj)}
            onClose={() => setDrawer360ProjectId(null)}
            onEditProject={(proj) => handleOpenModal(proj)}
            onPrintProject={(proj) => handlePrintProjectContractSummary(proj)}
            onExportBackup={isSystemAdmin ? (proj) => handleExportSingleContractBackup(proj) : undefined}
          />
        );
      })()}

      {archiveModalProject && (
        <ContractArchiveModal
          project={archiveModalProject}
          previousStatusLabel={getContractStatusMeta(archiveModalProject.previousStatus || 'ACTIVE').label}
          isRequestMode={!isSystemAdmin}
          onClose={() => setArchiveModalProject(null)}
          onConfirm={(reason) => handleConfirmArchiveToggle(archiveModalProject, reason)}
        />
      )}

      {pendingEditRequestDraft && (
        <ContractEditRequestModal
          project={pendingEditRequestDraft.liveProject}
          diffs={pendingEditRequestDraft.diffs}
          onClose={() => setPendingEditRequestDraft(null)}
          onSubmitRequest={handleSubmitEditChangeRequest}
        />
      )}

      {adminPasswordGate && (
        <AdminPasswordGateModal
          title={adminPasswordGate.title}
          description={adminPasswordGate.description}
          actionLabel={adminPasswordGate.actionLabel}
          actionContext={adminPasswordGate.actionContext}
          tone={adminPasswordGate.tone}
          onClose={() => setAdminPasswordGate(null)}
          onVerified={adminPasswordGate.onVerified}
        />
      )}

      {isSystemAdmin && isBackupImportModalOpen && (
        <ContractBackupImportModal
          onClose={() => setIsBackupImportModalOpen(false)}
          onImported={handleContractBackupImported}
        />
      )}

      {isDeleteModalOpen && projectToDelete && (() => {
        const targetProject = projects.find(p => String(p.id) === String(projectToDelete));
        if (!targetProject) return null;
        const depSummary = getProjectDependencySummary(targetProject.id);
        return (
          <ContractSafeDeleteModal
            project={targetProject}
            depSummary={depSummary}
            isSystemAdmin={isSystemAdmin}
            confirmInput={deleteConfirmInput}
            onConfirmInputChange={setDeleteConfirmInput}
            onClose={() => {
              setIsDeleteModalOpen(false);
              setProjectToDelete(null);
              setDeleteConfirmInput('');
            }}
            onArchiveInstead={() => {
              setIsDeleteModalOpen(false);
              setProjectToDelete(null);
              setDeleteConfirmInput('');
              setArchiveModalProject(targetProject);
            }}
            onEditInstead={() => {
              setIsDeleteModalOpen(false);
              setProjectToDelete(null);
              setDeleteConfirmInput('');
              handleOpenModal(targetProject);
            }}
            onConfirmDelete={handleDelete}
          />
        );
      })()}

      {isClearWbsModalOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-stone-950/60 backdrop-blur-md animate-fadeIn" dir="rtl">
          <div className="bg-white dark:bg-stone-900 rounded-3xl shadow-2xl p-6 sm:p-8 max-w-md w-full text-center border border-stone-200 dark:border-stone-800">
            <div className="w-16 h-16 bg-red-50 dark:bg-red-950/40 text-red-500 rounded-2xl mx-auto flex items-center justify-center mb-4">
              <Trash2 size={32} />
            </div>
            <h3 className="text-base font-black text-stone-900 dark:text-white">
              تأیید حذف اطلاعات جدول ساختار شکست WBS
            </h3>
            <p className="text-xs text-stone-600 dark:text-stone-400 mt-2 leading-relaxed font-bold">
              آیا از حذف کامل اطلاعات جدول ساختار شکست WBS و برنامه زمان‌بندی اولیه این پیمان اطمینان دارید؟
              تمامی ردیف‌ها از جدول و تمامی بخش‌های کنترل و برنامه‌ریزی (WBS، نمودار گانت، شاخص‌های ارزش کسب‌شده EVM و منحنی S) به صورت اتوماتیک پاکسازی خواهند شد.
            </p>
            <div className="flex gap-3 mt-6">
              <button
                type="button"
                onClick={() => setIsClearWbsModalOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 font-bold text-xs hover:bg-stone-200 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={confirmClearWbsTable}
                className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-black text-xs shadow-md cursor-pointer transition-all active:scale-95"
              >
                بله، حذف اطلاعات جدول
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Standardized A4 Official Contract Datasheet Preview & Direct Print / PDF Modal */}
      {datasheetPreviewProject && (
        <ContractDatasheetPrintModal
          project={datasheetPreviewProject}
          onClose={() => setDatasheetPreviewProject(null)}
        />
      )}

      {/* 4-STEP SMART CONTRACT, FINANCIAL ESTIMATE & BASELINE SCHEDULE WIZARD (UNIFIED CREATE & MANAGE) */}
      <ContractWizardModal
        isOpen={isSmartWizardOpen}
        onClose={() => {
          setIsSmartWizardOpen(false);
          setEditingProject(null);
        }}
        selectedProjectId={editingProject?.id || displayedProjects[0]?.id || '1'}
        activeProject={editingProject || displayedProjects[0]}
        editingProject={editingProject}
        activeCurrency={editingProject?.currency || 'ریال'}
        currentUser={currentUser}
        onCompleteContract={handleCompleteWizardInProjects}
      />

      {/* PARTICIPATING ORGANIZATIONS & PROJECT MANAGERS ASSIGNMENT MODAL (TWO-TIER GOVERNANCE) */}
      {orgAssignModalProject && (() => {
        const allOrgs = SystemAdminService.getOrganizations().filter(o => o.isActive !== false);
        const allUsers = SystemAdminService.getUsers();
        const empOrgs = allOrgs.filter(o => o.type === OrganizationType.EMPLOYER);
        const conOrgs = allOrgs.filter(o => o.type === OrganizationType.CONSULTANT);
        const ctrOrgs = allOrgs.filter(o => o.type === OrganizationType.CONTRACTOR);

        const getOrgManagersLabel = (orgId?: string) => {
          if (!orgId) return { pm: 'تعیین نشده', ws: 'تعیین نشده' };
          const pmUser = allUsers.find(
            u => u.orgId === orgId && u.isActive && (u.role === 'ORG_ADMIN' || u.jobLevel === 'مدیر پروژه' || u.jobLevel === 'مدیر ارشد سازمان')
          );
          const wsUser = allUsers.find(
            u => u.orgId === orgId && u.isActive && (u.role === 'ORG_MANAGER' || u.jobLevel === 'سرپرست کارگاه' || u.jobLevel === 'سرپرست کارگاه (مسئول پروژه)')
          );
          return {
            pm: pmUser ? `${pmUser.fullName} (${pmUser.username})` : 'ثبت نشده',
            ws: wsUser ? `${wsUser.fullName} (${wsUser.username})` : 'ثبت نشده',
          };
        };

        return (
          <div className="fixed inset-0 bg-stone-950/75 z-50 flex items-center justify-center p-4 backdrop-blur-sm animate-fadeIn" dir="rtl">
            <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-2xl w-full p-6 md:p-8 shadow-2xl border border-stone-200 dark:border-slate-800 space-y-6">
              <div className="flex items-center justify-between border-b border-stone-100 dark:border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-amber-500 text-stone-950 rounded-2xl">
                    <Building2 size={22} />
                  </div>
                  <div>
                    <h3 className="text-base md:text-lg font-black text-stone-900 dark:text-white">
                      تخصیص سازمان‌های طرف قرارداد و مدیران پروژه
                    </h3>
                    <p className="text-xs font-bold text-stone-500 dark:text-slate-400 mt-0.5">
                      پیمان: {orgAssignModalProject.title} ({orgAssignModalProject.contractNumber || orgAssignModalProject.id})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOrgAssignModalProject(null)}
                  className="p-2 rounded-xl text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="p-3.5 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-xs font-bold text-amber-900 dark:text-amber-200 leading-relaxed">
                با انتخاب هر سازمان، این قرارداد به‌صورت خودکار به آن سازمان، <strong>مدیر پروژه</strong> و <strong>سرپرست کارگاه</strong> مربوطه تخصیص می‌یابد و بلافاصله در کارتابل آن‌ها فعال می‌گردد.
              </div>

              <form onSubmit={handleSaveOrgAssignments} className="space-y-4">
                {/* 1. Employer Org */}
                <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-2">
                  <label className="text-xs font-black text-stone-800 dark:text-slate-100 flex items-center justify-between">
                    <span>۱. سازمان کارفرما (صاحب کار / دستگاه اجرایی)</span>
                    <span className="px-2 py-0.5 rounded-md text-[10px] bg-amber-100 text-amber-800 border border-amber-300">کارفرما</span>
                  </label>
                  <select
                    value={orgAssignForm.employerOrgId}
                    onChange={e => setOrgAssignForm({ ...orgAssignForm, employerOrgId: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-amber-500 cursor-pointer"
                  >
                    <option value="">-- بدون انتخاب / عدم تخصیص سازمان کارفرما --</option>
                    {empOrgs.map(org => (
                      <option key={org.id} value={org.id}>
                        {org.name} (کد: {org.code})
                      </option>
                    ))}
                  </select>
                  {orgAssignForm.employerOrgId && (() => {
                    const mgrs = getOrgManagersLabel(orgAssignForm.employerOrgId);
                    return (
                      <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] font-bold text-stone-600 dark:text-slate-300">
                        <span>مدیر پروژه: <strong className="text-emerald-700 dark:text-emerald-400">{mgrs.pm}</strong></span>
                        <span>سرپرست کارگاه: <strong className="text-amber-700 dark:text-amber-400">{mgrs.ws}</strong></span>
                      </div>
                    );
                  })()}
                </div>

                {/* 2. Consultant Org */}
                <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-2">
                  <label className="text-xs font-black text-stone-800 dark:text-slate-100 flex items-center justify-between">
                    <span>۲. سازمان مهندسین مشاور (دستگاه نظارت)</span>
                    <span className="px-2 py-0.5 rounded-md text-[10px] bg-purple-100 text-purple-800 border border-purple-300">مشاور</span>
                  </label>
                  <select
                    value={orgAssignForm.consultantOrgId}
                    onChange={e => setOrgAssignForm({ ...orgAssignForm, consultantOrgId: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-amber-500 cursor-pointer"
                  >
                    <option value="">-- بدون انتخاب / عدم تخصیص سازمان مشاور --</option>
                    {conOrgs.map(org => (
                      <option key={org.id} value={org.id}>
                        {org.name} (کد: {org.code})
                      </option>
                    ))}
                  </select>
                  {orgAssignForm.consultantOrgId && (() => {
                    const mgrs = getOrgManagersLabel(orgAssignForm.consultantOrgId);
                    return (
                      <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] font-bold text-stone-600 dark:text-slate-300">
                        <span>مدیر پروژه: <strong className="text-emerald-700 dark:text-emerald-400">{mgrs.pm}</strong></span>
                        <span>سرپرست کارگاه: <strong className="text-amber-700 dark:text-amber-400">{mgrs.ws}</strong></span>
                      </div>
                    );
                  })()}
                </div>

                {/* 3. Contractor Org */}
                <div className="p-4 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 space-y-2">
                  <label className="text-xs font-black text-stone-800 dark:text-slate-100 flex items-center justify-between">
                    <span>۳. سازمان پیمانکار (شرکت مجری پیمان)</span>
                    <span className="px-2 py-0.5 rounded-md text-[10px] bg-blue-100 text-blue-800 border border-blue-300">پیمانکار</span>
                  </label>
                  <select
                    value={orgAssignForm.contractorOrgId}
                    onChange={e => setOrgAssignForm({ ...orgAssignForm, contractorOrgId: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 text-xs font-bold text-stone-900 dark:text-white outline-none focus:border-amber-500 cursor-pointer"
                  >
                    <option value="">-- بدون انتخاب / عدم تخصیص سازمان پیمانکار --</option>
                    {ctrOrgs.map(org => (
                      <option key={org.id} value={org.id}>
                        {org.name} (کد: {org.code})
                      </option>
                    ))}
                  </select>
                  {orgAssignForm.contractorOrgId && (() => {
                    const mgrs = getOrgManagersLabel(orgAssignForm.contractorOrgId);
                    return (
                      <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] font-bold text-stone-600 dark:text-slate-300">
                        <span>مدیر پروژه: <strong className="text-emerald-700 dark:text-emerald-400">{mgrs.pm}</strong></span>
                        <span>سرپرست کارگاه: <strong className="text-amber-700 dark:text-amber-400">{mgrs.ws}</strong></span>
                      </div>
                    );
                  })()}
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-stone-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setOrgAssignModalProject(null)}
                    className="px-5 py-2.5 rounded-xl text-xs font-bold text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 font-black text-xs md:text-sm shadow-md cursor-pointer"
                  >
                    ذخیره و تخصیص فوری به سازمان‌ها و مدیران پروژه
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {orgAssignSuccessToast && (
        <div className="fixed bottom-6 left-6 z-50 bg-emerald-600 text-white px-5 py-3.5 rounded-2xl shadow-xl flex items-center gap-2.5 text-xs font-black animate-fadeIn" dir="rtl">
          <CheckCircle2 size={18} />
          <span>{orgAssignSuccessToast}</span>
        </div>
      )}

      {actionToast && (
        <div
          className={`fixed bottom-6 left-6 z-[95] px-5 py-3.5 rounded-2xl shadow-xl flex items-center gap-2.5 text-xs font-black animate-fadeIn ${
            actionToast.tone === 'error'
              ? 'bg-rose-600 text-white'
              : actionToast.tone === 'warning'
                ? 'bg-amber-500 text-stone-950'
                : 'bg-stone-900 dark:bg-emerald-600 text-white'
          }`}
          dir="rtl"
        >
          {actionToast.tone === 'error' || actionToast.tone === 'warning' ? (
            <AlertTriangle size={17} />
          ) : (
            <CheckCircle2 size={17} />
          )}
          <span>{actionToast.text}</span>
        </div>
      )}
    </div>
  );
}
