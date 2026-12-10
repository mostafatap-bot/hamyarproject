
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Plus, X, Trash2, Edit3, Building2, UserCircle, AlertTriangle, Upload, FileSpreadsheet,
  Loader2, Percent, Info, Users, Save, CheckCircle, Calendar, DollarSign, MapPin, 
  Layers, Globe, Clock, Sliders, FileText, Check, Activity, Paperclip, MessageSquare, 
  History, Settings, ShieldCheck, ChevronRight, Download, Network, Printer, Search, FolderKanban, Sparkles,
  Scale, TrendingUp, Award, BookOpen, Eye, Filter, RefreshCw, Briefcase, CheckCircle2, Lock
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
import { CbsContract } from '../types';
import { syncProjectMappingToCbsNodes } from '../utils/cbsSync';
import { PlanningV2Store } from '../src/planning/v2';
import { buildContractDatasheetReportParts } from '../services/dccOriginPrintDispatcher';
import { triggerSynchronousPortalPrint } from '../services/officialReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../src/components/common/OfficialPrintPortal';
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
const analyzeWbsHierarchy = <T extends { cbsCode?: string; code?: string }>(items: T[]): WbsHierarchyNodeInfo[] => {
  if (!items || items.length === 0) return [];

  const rawCodes = items.map(it => toEnglishDigitsStr(String(it.cbsCode ?? it.code ?? '')).trim());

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
    window.dispatchEvent(new Event('projects-updated'));
    window.dispatchEvent(new Event('storage'));
    void DatabaseBackupService.flushPendingSync([
      'hamyar_projects',
      'system_admin_projects',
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
    currency: 'تومان ایران',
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
      { id: 'rev_1', version: 'V1.0', author: 'مدیر پروژه', changes: 'تعریف و راه‌اندازی اولیه پروژه', date: new Date().toLocaleDateString('fa-IR') }
    ],
    auditLogsList: [
      { id: 'log_1', user: 'مدیر پروژه', action: 'CREATE_PROJECT', details: 'اطلاعات اولیه پروژه و ساختار شکست هزینه پایه‌ریزی شد.', date: new Date().toLocaleDateString('fa-IR') }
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
  const [mainViewTab, setMainViewTab] = useState<'registry' | 'dashboard'>('registry');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterContractType, setFilterContractType] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');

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

  // 1. Financial & Legal 25% (Article 29) Metrics per Project/Contract
  const getProjectFinancials = (p: Project) => {
    const initialBudget = Number(p.initialBudget || 0);
    const baseBudget = Number(p.baseBudget || p.initialBudget || 0);
    const revs = p.revisions || [];
    const revisionsDelta = revs.reduce((s, r) => s + Number(r.amountDifference || 0), 0);
    const positiveRevs = revs.filter(r => Number(r.amountDifference || 0) > 0).reduce((s, r) => s + Number(r.amountDifference || 0), 0);
    const negativeRevs = Math.abs(revs.filter(r => Number(r.amountDifference || 0) < 0).reduce((s, r) => s + Number(r.amountDifference || 0), 0));
    const currentCeiling = Math.max(0, initialBudget + revisionsDelta);

    const positivePct = initialBudget > 0 ? Number(((positiveRevs / initialBudget) * 100).toFixed(1)) : 0;
    const negativePct = initialBudget > 0 ? Number(((negativeRevs / initialBudget) * 100).toFixed(1)) : 0;
    const maxCeiling25 = Math.round(initialBudget * 1.25);
    const minFloor25 = Math.round(initialBudget * 0.75);
    const isOver25 = positivePct > 25 || negativePct > 25;
    const isNear25 = !isOver25 && (positivePct >= 20 || negativePct >= 20);

    // Certified work from statements or actual progress
    let certifiedWork = 0;
    try {
      const cbsStmts = JSON.parse(localStorage.getItem('hamyar_cbs_statements') || '[]');
      if (Array.isArray(cbsStmts)) {
        const projStmts = cbsStmts.filter((s: any) => String(s.projectId).trim() === String(p.id).trim());
        if (projStmts.length > 0) {
          certifiedWork = Math.max(...projStmts.map((s: any) => Number(s.cumulativeAmount || s.grossAmount || 0)), 0);
          if (certifiedWork === 0) {
            // Fallback calculation from statement values and hamyar_cbs_nodes for statements saved prior to summary fields
            const allCbsNodes = JSON.parse(localStorage.getItem('hamyar_cbs_nodes') || '[]');
            const projNodes = Array.isArray(allCbsNodes)
              ? allCbsNodes.filter((n: any) => String(n.projectId).trim() === String(p.id).trim())
              : [];
            let sumAllPeriods = 0;
            projStmts.forEach((s: any) => {
              (s.values || []).forEach((v: any) => {
                const node = projNodes.find((n: any) => n.id === v.cbsId);
                if (node) {
                  const isLeaf = !projNodes.some((ch: any) => ch.parentId === node.id);
                  if (isLeaf) {
                    sumAllPeriods += ((Number(v.currentProgressPercent) || 0) / 100) * (Number(node.budget) || 0);
                  }
                }
              });
            });
            certifiedWork = Math.round(sumAllPeriods);
          }
        }
      }
      if (certifiedWork === 0) {
        const regularStmts = JSON.parse(localStorage.getItem('hamyar_statements') || '[]');
        if (Array.isArray(regularStmts)) {
          const projReg = regularStmts.filter((s: any) => String(s.projectId).trim() === String(p.id).trim());
          if (projReg.length > 0) {
            certifiedWork = Math.max(...projReg.map((s: any) => Number(s.netAmount || s.grossAmount || 0)), 0);
          }
        }
      }
    } catch {}

    const remainingBacklog = Math.max(0, currentCeiling - certifiedWork);
    const advancePct = p.advancePaymentPercent !== undefined ? Number(p.advancePaymentPercent) : 20;
    const retentionPct = p.performanceBondPercent !== undefined ? Number(p.performanceBondPercent) : (p.goodPerformanceRetentionPercent !== undefined ? Number(p.goodPerformanceRetentionPercent) : 10);
    const insurancePct = p.insurancePercent !== undefined ? Number(p.insurancePercent) : 5;
    const taxPct = p.isTaxExempt ? 0 : (p.taxPercent !== undefined ? Number(p.taxPercent) : 10);

    const advanceAmount = Math.round((initialBudget * advancePct) / 100);
    const retentionAmount = Math.round((currentCeiling * retentionPct) / 100);
    const insuranceAmount = Math.round((currentCeiling * insurancePct) / 100);
    const taxAmount = Math.round((currentCeiling * taxPct) / 100);

    return {
      initialBudget,
      baseBudget,
      revisionsDelta,
      positiveRevs,
      negativeRevs,
      currentCeiling,
      positivePct,
      negativePct,
      maxCeiling25,
      minFloor25,
      isOver25,
      isNear25,
      certifiedWork,
      remainingBacklog,
      advancePct,
      retentionPct,
      insurancePct,
      taxPct,
      advanceAmount,
      retentionAmount,
      insuranceAmount,
      taxAmount
    };
  };

  // 2. Time, Schedule & EVM Metrics per Project/Contract
  const getProjectTimeAndEvmMetrics = (p: Project) => {
    const today = getTodayShamsi();
    const startDate = p.startDate || today;
    const initialEndDate = p.endDate || addDaysToShamsiDate(startDate, 365);
    const initialDuration = calculateShamsiDayDiff(startDate, initialEndDate) || 365;
    const extensionDays = (p.revisions || []).reduce((s, r) => s + Number(r.durationDifference || 0), 0);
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

    // Planned vs Actual Progress from hamyar_planning_activities or WBS (using Main Levels to avoid double counting)
    let plannedProgress = elapsedPct;
    let actualProgress = 0;
    try {
      const storedActs = JSON.parse(localStorage.getItem('hamyar_planning_activities') || '[]');
      if (Array.isArray(storedActs)) {
        const projActs = storedActs.filter((a: any) => String(a.projectId).trim() === String(p.id).trim());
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
      }
      if (actualProgress === 0 && (p.contractType === 'CBS' || p.contractType === 'LUMP_SUM' || p.contractType === 'COST_PLUS')) {
        const cbsStmts = JSON.parse(localStorage.getItem('hamyar_cbs_statements') || '[]');
        if (Array.isArray(cbsStmts)) {
          const projStmts = cbsStmts.filter((s: any) => String(s.projectId).trim() === String(p.id).trim());
          if (projStmts.length > 0) {
            const maxCumProg = Math.max(...projStmts.map((s: any) => Number(s.cumulativeProgressPercent || 0)), 0);
            if (maxCumProg > 0) {
              actualProgress = Number(maxCumProg.toFixed(1));
            }
          }
        }
      }
    } catch {}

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
      spi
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
    const rows = list.map((p, idx) => {
      const fin = getProjectFinancials(p);
      const tm = getProjectTimeAndEvmMetrics(p);
      return {
        'ردیف': idx + 1,
        'شماره قرارداد': p.contractNumber || `PRJ-${p.id}`,
        'عنوان رسمی پروژه / پیمان': p.title,
        'الگوی پیمان': p.contractType,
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
        'سقف جاری پیمان': fin.currentCeiling,
        'درصد افزایش ماده ۲۹ (٪)': fin.positivePct,
        'کارکرد تاییدشده': fin.certifiedWork,
        'مانده تعهدات (Backlog)': fin.remainingBacklog,
        'پیشرفت برنامه‌ای (٪)': tm.plannedProgress,
        'پیشرفت واقعی (٪)': tm.actualProgress,
        'شاخص زمان‌بندی (SPI)': tm.spi,
        'تعداد تضامین و بیمه‌نامه‌ها': (p.warranties || []).length,
        'وضعیت پیمان': p.status === 'ACTIVE' ? 'فعال' : p.status === 'REGISTERED' ? 'ثبت شده' : p.status === 'PENDING' ? 'تعلیق' : p.status === 'COMPLETED' ? 'تکمیل شده' : 'بایگانی'
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'دفتر_ثبت_قراردادها');
    XLSX.writeFile(wb, `دفتر_جامع_ثبت_قراردادها_${getTodayShamsi().replace(/\//g, '-')}.xlsx`);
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
    const list = (proj.wbsScheduleMapping || []) as CbsMappingItem[];
    const hierarchy = analyzeWbsHierarchy(list);
    const terms = proj.costPlusTerms || {};
    const baseFeePct = terms.baseManagementFeePercent !== undefined ? Number(terms.baseManagementFeePercent) : 12;
    const directMainCost = calculateWbsMainBudgetSum(list);
    const fallbackDirectCost = directMainCost > 0 ? directMainCost : Number(proj.baseBudget || proj.initialBudget || 0);

    let totalFeeAmount = 0;
    if (list.length > 0 && directMainCost > 0) {
      list.forEach((r, idx) => {
        const isMain = hierarchy[idx] ? hierarchy[idx].isMainLevel : true;
        if (!isMain) return;
        const rowAmt = Number(r.allocatedAmount || 0);
        const rowFeePct = getRowCostPlusFeePercent(r, proj);
        totalFeeAmount += Math.round(rowAmt * (rowFeePct / 100));
      });
    } else {
      totalFeeAmount = Math.round(fallbackDirectCost * (baseFeePct / 100));
    }

    // Add fixed monthly fee if feeModel === 'FIXED_FEE_PLUS_PERCENT'
    const durDays = calculateShamsiDayDiff(proj.startDate || '1403/01/15', proj.endDate || '1403/12/29') || 365;
    const approxMonths = Math.max(1, Math.round(durDays / 30));
    const fixedMonthlyFee = terms.feeModel === 'FIXED_FEE_PLUS_PERCENT' ? Number(terms.fixedMonthlyFeeAmount || 0) * approxMonths : 0;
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
      alert('ابتدا ردیف‌های برآورد فهرست‌بها را در بخش «۱. جدول برآورد مقادیر و بهای واحد (BOQ)» وارد یا از اکسل بارگذاری نمایید.');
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
      alert('لطفاً ابتدا «مبلغ اولیه پیمان» را در تب «۲. ارکان، مبالغ و کسورات قانونی» وارد نمایید.');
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
      alert('لطفاً ابتدا «مبلغ اولیه پیمان» را در تب «۲. ارکان، مبالغ و کسورات قانونی» وارد نمایید.');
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
          alert(`خطا در بارگذاری فایل اکسل برآورد: ${err.message}`);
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
        user: currentUser?.username || 'Mostafa.nasrollahnejad',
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
        user: currentUser?.username || 'Mostafa.nasrollahnejad',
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

    const html = `
      <!DOCTYPE html>
      <html dir="rtl" lang="fa">
      <head>
        <meta charset="utf-8" />
        <title>گزارش سوابق و لاگ حسابرسی - ${titleStr}</title>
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
          <p>${titleStr}</p>
        </div>
        <div class="meta">
          <span><strong>فیلتر کاربر:</strong> ${selectedUser && selectedUser !== 'ALL' ? selectedUser : 'همه کاربران'}</span>
          <span><strong>تاریخ ثبت خروجی:</strong> ${new Date().toLocaleDateString('fa-IR')} - ${new Date().toLocaleTimeString('fa-IR').substring(0, 5)}</span>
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
                <td style="font-family: monospace; text-align: center;">${log.date || ''}</td>
                <td style="font-weight: bold; color: #d97706;">${log.user || ''}</td>
                <td><span class="badge">${log.action || ''}</span></td>
                <td>${log.details || ''}</td>
              </tr>
            `).join('')}
            ${filtered.length === 0 ? `<tr><td colSpan="5" style="text-align: center; color: #94a3b8; padding: 20px;">هیچ رکوردی یافت نشد.</td></tr>` : ''}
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
      alert('لطفاً مشخصات اصلی ضمانت‌نامه/بیمه‌نامه (صادرکننده، شماره مرجع و مبلغ) را وارد کنید.');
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
        user: currentUser?.username || 'Mostafa.nasrollahnejad',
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
        user: currentUser?.username || 'Mostafa.nasrollahnejad',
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
      alert('لطفاً عنوان مصوبه/نسخه و شرح مختصر تغییرات را وارد کنید.');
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
        user: currentUser?.username || 'Mostafa.nasrollahnejad',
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
        user: 'Mostafa.nasrollahnejad',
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
    };
    window.addEventListener('cbs-nodes-updated', handleExternalSync);
    window.addEventListener('cbs-statements-updated', handleExternalSync);
    window.addEventListener('projects-updated', handleExternalSync);
    window.addEventListener('hamyar_database_restored', handleExternalSync);
    window.addEventListener('hamyar_remote_sync_completed', handleExternalSync);
    window.addEventListener('storage', handleExternalSync);
    return () => {
      window.removeEventListener('cbs-nodes-updated', handleExternalSync);
      window.removeEventListener('cbs-statements-updated', handleExternalSync);
      window.removeEventListener('projects-updated', handleExternalSync);
      window.removeEventListener('hamyar_database_restored', handleExternalSync);
      window.removeEventListener('hamyar_remote_sync_completed', handleExternalSync);
      window.removeEventListener('storage', handleExternalSync);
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
          user: 'Mostafa.nasrollahnejad',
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
        user: 'Mostafa.nasrollahnejad',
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
      author: 'Mostafa.nasrollahnejad',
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
        user: 'Mostafa.nasrollahnejad',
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
        user: 'Mostafa.nasrollahnejad',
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
          alert(`خطا: ${error.message || 'مشکل در پردازش فایل'}`);
        } finally {
          setIsUploading(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      }, 20);
    };

    reader.onerror = () => {
      alert('خطا در خواندن فایل از روی سیستم.');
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
      alert(`خطا در ایجاد قالب اکسل استاندارد: ${err.message}`);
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
          alert(`خطا در پردازش فایل اکسل: ${err.message}`);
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
      alert('خطا: شما دسترسی لازم برای ایجاد یا ویرایش پروژه را ندارید.');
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

    const calendarLabel = newContract.calendarConfig
      ? `تقویم کارگاهی (${newContract.calendarConfig.workingDays.length} روز کاری در هفته - روزانه ${newContract.calendarConfig.dailyWorkHours} ساعت)`
      : (editingProject?.calendar || initialFormState.calendar);

    const cpmReadyMapping = calculateCpmNetwork(
      syncedMapping || [],
      newContract.startDate || '1404/01/01',
      newContract.initialEndDate || '1404/12/29',
      true
    );

    const normalizedEstimates: EstimateItem[] = (estimateItemsForTechOffice || []).map((item: any, idx: number) => ({
      ...item,
      id: item.id || `est_${targetProjectId}_${idx + 1}`,
      projectId: targetProjectId,
      status: WorkflowStatus.APPROVED_BY_EMPLOYER,
      isFinalFrozen: true
    }));

    const mappedWarranties: ContractWarranty[] = advancedExtras?.warranties || [];
    const baseState = editingProject || initialFormState;

    const wizardSaveTs = Date.now();
    const savedProjectObj: Project = {
      ...baseState,
      id: targetProjectId,
      title: newContract.title,
      contractNumber: newContract.number,
      contractType: mappedContractType,
      projectType: advancedExtras?.projectType || baseState.projectType || 'EPC',
      employerName: newContract.employer,
      contractorName: newContract.contractor,
      consultantName: newContract.consultant || 'مهندسین مشاور',
      employerOrgId: newContract.employerOrgId || baseState.employerOrgId,
      contractorOrgId: newContract.contractorOrgId || baseState.contractorOrgId,
      consultantOrgId: newContract.consultantOrgId || baseState.consultantOrgId,
      location: advancedExtras?.location || baseState.location,
      startDate: newContract.startDate,
      endDate: newContract.initialEndDate,
      issueDate: advancedExtras?.issueDate || newContract.issueDate || newContract.startDate,
      siteDeliveryDate: advancedExtras?.siteDeliveryDate || newContract.startDate,
      initialBudget: Number(newContract.initialAmount || 0),
      baseBudget: Number(newContract.baseBudgetAmount || newContract.initialAmount || 0),
      currency: newContract.currency || 'ریال',
      calendar: calendarLabel,
      status: advancedExtras?.status || baseState.status || 'ACTIVE',
      advancePaymentPercent: Number(newContract.advancePaymentPercent ?? 15),
      advancePaymentAmount: Number(newContract.advancePaymentAmount ?? Math.round((Number(newContract.initialAmount || 0) * Number(newContract.advancePaymentPercent ?? 15)) / 100)),
      advancePaymentDeductionPercent: Number(
        advancedExtras?.cbsDetails?.advancePaymentDeductionPercent ??
          newContract.advancePaymentDeductionPercent ??
          newContract.advancePaymentPercent ??
          0
      ),
      performanceBondPercent: Number(newContract.goodPerformanceRetentionPercent ?? 10),
      goodPerformanceRetentionPercent: Number(newContract.goodPerformanceRetentionPercent ?? 10),
      insurancePercent: Number(newContract.insurancePercent ?? 5),
      taxPercent: Number(newContract.taxPercent ?? 3),
      isTaxExempt: Boolean(newContract.isTaxExempt),
      includeVat: Boolean(advancedExtras?.cbsDetails?.includeVat ?? newContract.includeVat ?? true),
      vatPercent: Number(advancedExtras?.cbsDetails?.vatPercent ?? newContract.vatPercent ?? 10),
      adjustmentPeriod: newContract.adjustmentPeriod || baseState.adjustmentPeriod,
      cbsTerms: advancedExtras?.cbsDetails
        ? {
            isAdjustable: advancedExtras.cbsDetails.isAdjustable,
            adjustmentIndexType: advancedExtras.cbsDetails.adjustmentIndexType,
            maxVariationCeilingPercent: baseState.cbsTerms?.maxVariationCeilingPercent ?? 25,
          }
        : baseState.cbsTerms,
      warranties: mappedWarranties,
      revisions: advancedExtras?.revisions || baseState.revisions || [],
      attachmentsList: advancedExtras?.attachments || baseState.attachmentsList || [],
      notesList: advancedExtras?.notes || baseState.notesList || [],
      priceLists: advancedExtras?.priceLists && advancedExtras.priceLists.length > 0
        ? advancedExtras.priceLists
        : baseState.priceLists,
      coefficients: {
        ...baseState.coefficients,
        generalCoefficients: generalCoeffs,
        chapterCoefficients: mappedChapterCoeffs.length > 0 ? mappedChapterCoeffs : (baseState.coefficients?.chapterCoefficients || [])
      },
      costPlusTerms: advancedExtras?.costPlusDetails
        ? {
            ...(baseState.costPlusTerms || initialFormState.costPlusTerms!),
            feeModel: advancedExtras.costPlusDetails.feeModel,
            baseManagementFeePercent: Number(newContract.managementFeePercent ?? 12),
            materialsFeePercent: Number(advancedExtras.costPlusDetails.materialsFeePercent ?? newContract.managementFeePercent ?? 10),
            laborSubcontractorFeePercent: Number(advancedExtras.costPlusDetails.laborFeePercent ?? newContract.managementFeePercent ?? 15),
            machineryEquipmentFeePercent: Number(advancedExtras.costPlusDetails.machineryFeePercent ?? newContract.managementFeePercent ?? 8),
            revolvingFundAmount: Number(advancedExtras.costPlusDetails.revolvingFundAmount || 0)
          }
        : {
            ...(baseState.costPlusTerms || initialFormState.costPlusTerms!),
            baseManagementFeePercent: Number(newContract.managementFeePercent ?? 12),
            materialsFeePercent: Number(newContract.managementFeePercent ?? 12),
            laborSubcontractorFeePercent: Number(newContract.managementFeePercent ?? 12),
            machineryEquipmentFeePercent: Number(newContract.managementFeePercent ?? 12),
          },
      wbsScheduleMapping: cpmReadyMapping,
      cbsMapping: cpmReadyMapping,
      boqEstimateItems: normalizedEstimates.length > 0 ? normalizedEstimates : (baseState.boqEstimateItems || []),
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
          date: new Date().toLocaleDateString('fa-IR')
        },
        ...(baseState.auditLogsList || [])
      ]
    };

    // 1. Save to Projects list (reading latest localStorage first to avoid stale closure overwrites) & select as active project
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
    const updatedProjects = isEditing
      ? latestProjectsList.map((p) => (String(p.id).trim() === targetProjectId ? savedProjectObj : p))
      : [savedProjectObj, ...latestProjectsList];
    setProjects(updatedProjects);
    localStorage.setItem('hamyar_projects', JSON.stringify(updatedProjects));
    localStorage.setItem('hamyar_selected_project_id', targetProjectId);
    localStorage.setItem('hamyar_active_project_id', targetProjectId);

    // 2. Sync CBS / WBS Nodes using savedProjectObj directly
    syncProjectMappingToCbsNodes(savedProjectObj, {
      overrideMapping: cpmReadyMapping,
      dispatchEvents: true,
      actorName: currentUser?.fullName || currentUser?.username || 'مدیر پروژه',
    });

    // 3. Sync Technical Office Estimates (only overwrite project estimates when wizard provides estimate rows)
    if (normalizedEstimates.length > 0) {
      try {
        const existingEstimatesRaw = localStorage.getItem('hamyar_estimates');
        const existingEstimates = existingEstimatesRaw ? JSON.parse(existingEstimatesRaw) : [];
        const cleanEstimates = Array.isArray(existingEstimates)
          ? existingEstimates.filter((e: any) => String(e.projectId) !== targetProjectId)
          : [];
        localStorage.setItem('hamyar_estimates', JSON.stringify([...normalizedEstimates, ...cleanEstimates]));
        window.dispatchEvent(new CustomEvent('estimates-updated', { detail: { projectId: targetProjectId } }));
      } catch (e) {
        console.error('Error syncing estimates from wizard:', e);
      }
    }

    // 4. Sync Baseline Schedule Activities (hamyar_planning_activities)
    try {
      const storedActs = JSON.parse(localStorage.getItem('hamyar_planning_activities') || '[]');
      const otherActs = Array.isArray(storedActs)
        ? storedActs.filter((a: any) => String(a.projectId).trim() !== targetProjectId)
        : [];
      const actsWithProjId = (planningActivitiesForSchedule || []).map((a: any) => ({
        ...a,
        projectId: targetProjectId
      }));
      localStorage.setItem('hamyar_planning_activities', JSON.stringify([...otherActs, ...actsWithProjId]));
      window.dispatchEvent(new CustomEvent('planning-activities-updated', {
        detail: { projectId: targetProjectId, activities: actsWithProjId }
      }));
    } catch (e) {
      console.error('Error syncing planning activities from wizard:', e);
    }

    // 5. Sync with hamyar_cbs_contracts
    try {
      const savedContracts = JSON.parse(localStorage.getItem('hamyar_cbs_contracts') || '[]');
      const contractWithProjId: CbsContract = {
        ...newContract,
        cbsMapping: cpmReadyMapping,
        projectId: targetProjectId
      };
      const cleanContracts = Array.isArray(savedContracts)
        ? savedContracts.filter((c: any) => String(c.projectId).trim() !== targetProjectId)
        : [];
      localStorage.setItem(
        'hamyar_cbs_contracts',
        JSON.stringify([contractWithProjId, ...cleanContracts])
      );
    } catch (e) {
      console.error('Error syncing cbs_contracts from wizard:', e);
    }

    // 6. Register in SystemAdminService
    try {
      SystemAdminService.saveProject({
        id: targetProjectId,
        name: savedProjectObj.title,
        code: savedProjectObj.contractNumber || '',
        isActive: true,
        status: savedProjectObj.status === 'ACTIVE' ? 'ACTIVE' : 'REGISTERED',
        employerName: savedProjectObj.employerName,
        consultantName: savedProjectObj.consultantName,
        contractorName: savedProjectObj.contractorName,
        employerOrgId: savedProjectObj.employerOrgId,
        consultantOrgId: savedProjectObj.consultantOrgId,
        contractorOrgId: savedProjectObj.contractorOrgId,
        createdByUsername: savedProjectObj.createdByUsername,
        createdByRole: savedProjectObj.createdByRole,
        createdByJobLevel: savedProjectObj.createdByJobLevel,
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

    // 7. Immediately synchronize Planning V2 Workspace with the updated Contract & WBS
    try {
      const latestProjRaw = localStorage.getItem('hamyar_projects');
      const latestProjs = latestProjRaw ? JSON.parse(latestProjRaw) : updatedProjects;
      const freshSavedProj = Array.isArray(latestProjs)
        ? latestProjs.find((p: any) => String(p.id).trim() === targetProjectId) || savedProjectObj
        : savedProjectObj;
      PlanningV2Store.syncProjectWithContractAndExecution(
        targetProjectId,
        getTodayShamsi(),
        freshSavedProj,
        { forceContractWbs: true }
      );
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
      'system_admin_organizations',
      'system_admin_users',
      'hamyar_hr_personnel',
      'hamyar_cbs_nodes',
      'hamyar_estimates',
      'hamyar_planning_activities',
      'hamyar_cbs_contracts',
      `hamyar_planning_v2_${targetProjectId}`,
    ]);
    setIsSmartWizardOpen(false);
    setEditingProject(null);
  };

  const handleDelete = () => {
    const isAdmin = DocumentCascadeService.isSystemAdminUser(currentUser);
    if (!canCreate && !isAdmin) {
      alert('خطا: شما دسترسی لازم برای حذف پروژه را ندارید.');
      return;
    }
    if (projectToDelete) {
      const targetId = projectToDelete;
      const nextList = projects.filter(p => String(p.id) !== String(targetId));
      setProjects(nextList);
      DocumentCascadeService.deleteProjectCascade(targetId);
      setIsDeleteModalOpen(false);
      setProjectToDelete(null);
    }
  };

  const displayedProjects = useMemo(() => {
    return projects.filter(p => {
      // 1. Standard project access check (already assigned by System Admin)
      if (SystemAdminService.canUserAccessProject(p.id, currentUser)) {
        return true;
      }

      // 2. Exception specifically for Contract Management ("مدیریت قراردادها"):
      // When Employer PM or Employer Workshop Supervisor registered a contract/project,
      // display it here in Contract Management for them even before System Admin assigns it!
      if (isEmployerPmorWS) {
        if (p.createdByUserId && currentUser?.id && String(p.createdByUserId) === String(currentUser.id)) {
          return true;
        }
        if (p.createdByUsername && currentUser?.username && String(p.createdByUsername) === String(currentUser.username)) {
          return true;
        }
        if (p.createdByOrgId && currentUser?.orgId && String(p.createdByOrgId) === String(currentUser.orgId)) {
          return true;
        }
        if (p.status === 'REGISTERED') {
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
    { id: 'revisions', label: '۴. الحاقیه‌ها و تراز ماده ۲۹ (۲۵٪)', icon: <History size={17}/> },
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

  // Filtered projects for Registry & Dashboard
  const filteredProjects = useMemo(() => {
    return displayedProjects.filter(p => {
      const q = searchQuery.trim().toLowerCase();
      const matchQuery = !q ||
        String(p.title || '').toLowerCase().includes(q) ||
        String(p.contractNumber || '').toLowerCase().includes(q) ||
        String(p.employerName || '').toLowerCase().includes(q) ||
        String(p.contractorName || '').toLowerCase().includes(q) ||
        String(p.consultantName || '').toLowerCase().includes(q);
      const matchType = filterContractType === 'ALL' || p.contractType === filterContractType;
      const matchStatus = filterStatus === 'ALL' || p.status === filterStatus;
      return matchQuery && matchType && matchStatus;
    });
  }, [displayedProjects, searchQuery, filterContractType, filterStatus]);

  // Portfolio-wide Executive Aggregations
  const portfolioMetrics = useMemo(() => {
    let totalInitial = 0;
    let totalRevisions = 0;
    let totalCeiling = 0;
    let totalCertified = 0;
    let totalBacklog = 0;
    let activeCount = 0;
    let totalWarranties = 0;
    let totalWarrantyValue = 0;
    let expiringWarranties: { project: Project; warranty: ContractWarranty; info: ReturnType<typeof getWarrantyStatusInfo> }[] = [];
    let highVariationProjects: { project: Project; fin: ReturnType<typeof getProjectFinancials> }[] = [];
    let unbalancedWbsProjects: { project: Project; tm: ReturnType<typeof getProjectTimeAndEvmMetrics> }[] = [];

    let weightedPlanSum = 0;
    let weightedActSum = 0;
    let weightBaseSum = 0;

    displayedProjects.forEach(p => {
      const fin = getProjectFinancials(p);
      const tm = getProjectTimeAndEvmMetrics(p);
      totalInitial += fin.initialBudget;
      totalRevisions += fin.revisionsDelta;
      totalCeiling += fin.currentCeiling;
      totalCertified += fin.certifiedWork;
      totalBacklog += fin.remainingBacklog;
      if (p.status === 'ACTIVE' || p.status === 'REGISTERED') activeCount++;

      const wBase = fin.currentCeiling > 0 ? fin.currentCeiling : 1;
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
          totalWarrantyValue += Number(w.amount || 0);
        }
        const info = getWarrantyStatusInfo(w);
        if (info.tone === 'warning' || info.tone === 'expired') {
          expiringWarranties.push({ project: p, warranty: w, info });
        }
      });
    });

    const avgPlanned = weightBaseSum > 0 ? Number((weightedPlanSum / weightBaseSum).toFixed(1)) : 0;
    const avgActual = weightBaseSum > 0 ? Number((weightedActSum / weightBaseSum).toFixed(1)) : 0;
    const portfolioSpi = avgPlanned > 0 ? Number((avgActual / avgPlanned).toFixed(2)) : 1.0;

    return {
      totalInitial,
      totalRevisions,
      totalCeiling,
      totalCertified,
      totalBacklog,
      activeCount,
      totalWarranties,
      totalWarrantyValue,
      expiringWarranties,
      highVariationProjects,
      unbalancedWbsProjects,
      avgPlanned,
      avgActual,
      portfolioSpi
    };
  }, [displayedProjects]);

  return (
    <div className="theme-adaptive-module space-y-6 pb-12 text-right text-stone-900 dark:text-slate-100" dir="rtl">
      
      {/* 1. EXECUTIVE COMMAND HEADER */}
      <div className="bg-white dark:bg-slate-900 p-6 md:p-8 rounded-[2.25rem] border border-stone-200/80 dark:border-slate-800 shadow-sm relative overflow-hidden">
        <div className="absolute top-0 left-0 w-44 h-44 bg-amber-500/5 rounded-br-[6rem] -translate-x-10 -translate-y-10 pointer-events-none"></div>
        
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-6 relative z-10">
          <div className="flex items-start sm:items-center gap-4">
            <div className="w-14 h-14 bg-gradient-to-br from-amber-500 to-amber-600 text-stone-950 rounded-2xl flex items-center justify-center shadow-lg shadow-amber-500/20 border border-amber-400/30 shrink-0">
              <Building2 size={28} strokeWidth={2.4} />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-xl md:text-2xl font-black text-stone-900 dark:text-white tracking-tight">
                  مدیریت جامع قراردادها و پیمان‌ها
                </h2>
                <span className="px-2.5 py-0.5 bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 rounded-lg text-[10px] font-black">
                  PMO & Contract Control
                </span>
              </div>
              <p className="text-stone-500 dark:text-slate-400 text-xs font-bold mt-1.5 leading-relaxed">
                یکپارچه‌سازی شناسنامه پیمان، کنترل سقف قانونی ۲۵٪ (ماده ۲۹)، ساختار شکست WBS/CBS، رادار تضامین و بیمه‌نامه‌ها و شاخص‌های ارزش کسب‌شده (EVM)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* View Mode Switcher */}
            <div className="flex bg-stone-100 dark:bg-slate-800 p-1 rounded-2xl border border-stone-200/70 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setMainViewTab('registry')}
                className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all cursor-pointer ${
                  mainViewTab === 'registry'
                    ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 shadow-sm'
                    : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                <BookOpen size={15} />
                <span>دفتر ثبت قراردادها ({displayedProjects.length.toLocaleString('fa-IR')})</span>
              </button>
              <button
                type="button"
                onClick={() => setMainViewTab('dashboard')}
                className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all cursor-pointer ${
                  mainViewTab === 'dashboard'
                    ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 shadow-sm'
                    : 'text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                <TrendingUp size={15} />
                <span>داشبورد تحلیلی و رادار پیمان‌ها</span>
              </button>
            </div>


            {canCreate && (
              <button 
                type="button"
                onClick={() => handleOpenModal(null)} 
                className="flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-600 text-stone-950 px-5 py-2.5 rounded-2xl shadow-lg shadow-amber-500/20 hover:scale-[1.01] active:scale-95 transition-all font-black text-xs cursor-pointer"
              >
                <Plus size={18} strokeWidth={2.8} />
                <span>ثبت قرارداد جدید</span>
              </button>
            )}
          </div>
        </div>

        {/* 2. 4-PERSPECTIVE EXECUTIVE KPI STRIP */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mt-6 pt-6 border-t border-stone-100 dark:border-slate-800">
          {/* Card 1: Contract & Budget Ceiling */}
          <div className="p-4 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/70 border border-stone-200/70 dark:border-slate-700/80 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-black text-stone-500 dark:text-slate-400">سقف کل پیمان‌های جاری (Current Ceiling)</span>
              <span className="p-2 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400"><DollarSign size={16} /></span>
            </div>
            <div className="text-lg font-black font-mono text-stone-900 dark:text-white tabular-nums">
              {portfolioMetrics.totalCeiling.toLocaleString('fa-IR')} <span className="text-[10px] font-sans text-stone-500">تومان</span>
            </div>
            <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-stone-200/60 dark:border-slate-700 text-[10px] font-bold text-stone-500 dark:text-slate-400">
              <span>مبلغ اولیه: {portfolioMetrics.totalInitial.toLocaleString('fa-IR')}</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-black">{portfolioMetrics.activeCount.toLocaleString('fa-IR')} پیمان فعال</span>
            </div>
          </div>

          {/* Card 2: Technical Office & Article 29 / Certified Work */}
          <div className="p-4 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/70 border border-stone-200/70 dark:border-slate-700/80 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-black text-stone-500 dark:text-slate-400">کارکرد تاییدشده و تراز ماده ۲۹</span>
              <span className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400"><Scale size={16} /></span>
            </div>
            <div className="text-lg font-black font-mono text-blue-700 dark:text-blue-400 tabular-nums">
              {portfolioMetrics.totalCertified.toLocaleString('fa-IR')} <span className="text-[10px] font-sans text-stone-500">تومان کارکرد</span>
            </div>
            <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-stone-200/60 dark:border-slate-700 text-[10px] font-bold text-stone-500 dark:text-slate-400">
              <span>مانده تعهدات: {portfolioMetrics.totalBacklog.toLocaleString('fa-IR')}</span>
              <span className={portfolioMetrics.totalRevisions >= 0 ? 'text-amber-600 font-black' : 'text-rose-600 font-black'}>
                الحاقیه‌ها: {portfolioMetrics.totalRevisions >= 0 ? '+' : ''}{portfolioMetrics.totalRevisions.toLocaleString('fa-IR')}
              </span>
            </div>
          </div>

          {/* Card 3: PMO Schedule & EVM (SPI) */}
          <div className="p-4 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/70 border border-stone-200/70 dark:border-slate-700/80 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-black text-stone-500 dark:text-slate-400">پیشرفت وزنی پرتفوی و شاخص SPI</span>
              <span className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"><Activity size={16} /></span>
            </div>
            <div className="flex items-baseline justify-between">
              <div className="text-lg font-black font-mono text-stone-900 dark:text-white tabular-nums">
                واقعی: {portfolioMetrics.avgActual}٪ <span className="text-xs text-stone-400 font-normal">/ برنامه: {portfolioMetrics.avgPlanned}٪</span>
              </div>
              <span className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-black ${
                portfolioMetrics.portfolioSpi >= 0.95
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : portfolioMetrics.portfolioSpi >= 0.8
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
              }`}>
                SPI: {portfolioMetrics.portfolioSpi}
              </span>
            </div>
            <div className="w-full bg-stone-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden mt-2.5">
              <div
                className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, portfolioMetrics.avgActual)}%` }}
              />
            </div>
          </div>

          {/* Card 4: Warranties & Insurance Risk Radar */}
          <div className="p-4 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/70 border border-stone-200/70 dark:border-slate-700/80 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-black text-stone-500 dark:text-slate-400">رادار تضامین بانکی و بیمه‌نامه‌ها</span>
              <span className="p-2 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400"><ShieldCheck size={16} /></span>
            </div>
            <div className="text-lg font-black font-mono text-stone-900 dark:text-white tabular-nums">
              {portfolioMetrics.totalWarranties.toLocaleString('fa-IR')} <span className="text-xs font-sans text-stone-500">سند معتبر فعال</span>
            </div>
            <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-stone-200/60 dark:border-slate-700 text-[10px] font-bold">
              <span className="text-stone-500 dark:text-slate-400">ارزش: {portfolioMetrics.totalWarrantyValue.toLocaleString('fa-IR')}</span>
              {portfolioMetrics.expiringWarranties.length > 0 ? (
                <span className="text-rose-600 dark:text-rose-400 font-black flex items-center gap-1">
                  <AlertTriangle size={12} /> {portfolioMetrics.expiringWarranties.length.toLocaleString('fa-IR')} هشدار سررسید
                </span>
              ) : (
                <span className="text-emerald-600 dark:text-emerald-400 font-black">بدون ریسک انقضا</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. SMART CONTRACTUAL & LEGAL EARLY-WARNING BANNER */}
      {(portfolioMetrics.expiringWarranties.length > 0 || portfolioMetrics.highVariationProjects.length > 0 || portfolioMetrics.unbalancedWbsProjects.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 animate-fadeIn">
          {portfolioMetrics.expiringWarranties.length > 0 && (
            <div className="p-4 rounded-2xl bg-rose-50/90 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 flex items-start gap-3">
              <AlertTriangle size={20} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <span className="font-black text-rose-900 dark:text-rose-200 block">
                  هشدار سررسید تضامین و بیمه‌نامه‌ها ({portfolioMetrics.expiringWarranties.length.toLocaleString('fa-IR')} مورد)
                </span>
                <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300 leading-relaxed">
                  {portfolioMetrics.expiringWarranties.slice(0, 2).map(x => `${x.project.title} (شماره ${x.warranty.referenceNumber}: ${x.info.label})`).join(' | ')}
                </p>
              </div>
            </div>
          )}

          {portfolioMetrics.highVariationProjects.length > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-3">
              <Scale size={20} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <span className="font-black text-amber-900 dark:text-amber-200 block">
                  کنترل سقف مجاز ۲۵٪ ماده ۲۹ شرایط عمومی پیمان ({portfolioMetrics.highVariationProjects.length.toLocaleString('fa-IR')} پیمان)
                </span>
                <p className="text-[11px] font-bold text-amber-800 dark:text-amber-300 leading-relaxed">
                  {portfolioMetrics.highVariationProjects.slice(0, 2).map(x => `${x.project.title} (افزایش: ${x.fin.positivePct}٪)`).join(' | ')}
                </p>
              </div>
            </div>
          )}

          {portfolioMetrics.unbalancedWbsProjects.length > 0 && (
            <div className="p-4 rounded-2xl bg-blue-50/90 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 flex items-start gap-3">
              <FolderKanban size={20} className="text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <span className="font-black text-blue-900 dark:text-blue-200 block">
                  عدم تراز ۱۰۰٪ اوزان ساختار شکست WBS ({portfolioMetrics.unbalancedWbsProjects.length.toLocaleString('fa-IR')} پیمان)
                </span>
                <p className="text-[11px] font-bold text-blue-800 dark:text-blue-300 leading-relaxed">
                  جهت دقت محاسبات EVM و نمودار S، وارد ویرایش پیمان شده و دکمه «نرمال‌سازی خودکار اوزان به ۱۰۰٪» را بزنید.
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. SEARCH & FILTER BAR */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-3xl border border-stone-200/70 dark:border-slate-800 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search size={17} className="absolute right-3.5 top-3 text-stone-400" />
          <input
            type="text"
            placeholder="جستجو بر اساس شماره قرارداد، عنوان پروژه، کارفرما، پیمانکار یا مشاور..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pr-10 pl-4 py-2.5 bg-[#faf8f4] dark:bg-slate-800 border border-stone-200/70 dark:border-slate-700 rounded-2xl text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 bg-[#faf8f4] dark:bg-slate-800 px-3 py-2 rounded-2xl border border-stone-200/70 dark:border-slate-700">
            <Filter size={14} className="text-stone-400" />
            <span className="text-[10px] font-black text-stone-500 dark:text-slate-400">الگوی پیمان:</span>
            <select
              value={filterContractType}
              onChange={e => setFilterContractType(e.target.value)}
              className="bg-transparent text-xs font-black text-stone-800 dark:text-slate-100 outline-none cursor-pointer"
            >
              <option value="ALL">همه الگوها</option>
              <option value="فهرست بهایی">فهرست بهایی</option>
              <option value="CBS">CBS (ساختار شکست)</option>
              <option value="LUMP_SUM">سرجمع (Lump Sum)</option>
              <option value="COST_PLUS">مدیریت پیمان (Cost-Plus)</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 bg-[#faf8f4] dark:bg-slate-800 px-3 py-2 rounded-2xl border border-stone-200/70 dark:border-slate-700">
            <span className="text-[10px] font-black text-stone-500 dark:text-slate-400">وضعیت:</span>
            <select
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
              className="bg-transparent text-xs font-black text-stone-800 dark:text-slate-100 outline-none cursor-pointer"
            >
              <option value="ALL">همه وضعیت‌ها</option>
              <option value="REGISTERED">ثبت شده</option>
              <option value="ACTIVE">فعال و در حال اجرا</option>
              <option value="PENDING">در حال تعلیق</option>
              <option value="COMPLETED">تحویل / تکمیل شده</option>
              <option value="ARCHIVED">بایگانی شده</option>
            </select>
          </div>
        </div>
      </div>

      {/* 5A. CONTRACT REGISTRY TABLE VIEW */}
      {mainViewTab === 'registry' && (
        <div className="bg-white dark:bg-slate-900 rounded-[2rem] border border-stone-200/70 dark:border-slate-800 shadow-sm overflow-hidden text-right">
          {filteredProjects.length === 0 ? (
            <div className="p-10 md:p-14 text-center space-y-5">
              <div className="w-16 h-16 rounded-3xl bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                <FileText size={32} />
              </div>
              <div className="max-w-xl mx-auto space-y-2">
                <h3 className="text-base font-black text-stone-900 dark:text-white">
                  {displayedProjects.length === 0 ? 'هنوز هیچ قرارداد یا پیمانی در سامانه ثبت نشده است' : 'قراردادی با فیلترهای انتخابی یافت نشد'}
                </h3>
                <p className="text-xs font-bold text-stone-500 dark:text-slate-400 leading-relaxed">
                  در این بخش می‌توانید قراردادهای فهرست‌بهایی، ساختار شکست هزینه (CBS)، مقطوع (Lump Sum) و مدیریت پیمان را به همراه نقاط عطف زمانی، تضامین بانکی، بیمه‌نامه‌های کارگاهی، الحاقیه‌های ماده ۲۹ و ساختار شکست WBS/CBS تعریف و مدیریت نمایید.
                </p>
              </div>
              {canCreate && displayedProjects.length === 0 && (
                <button
                  type="button"
                  onClick={() => setIsSmartWizardOpen(true)}
                  className="inline-flex items-center gap-2 px-6 py-3 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-2xl text-xs font-black shadow-lg shadow-amber-500/20 transition-all cursor-pointer"
                >
                  <Plus size={18} />
                  <span>ثبت اولین قرارداد در سامانه</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse min-w-[1150px]">
                <thead>
                  <tr className="bg-[#faf8f4] dark:bg-slate-800/90 border-b border-stone-200/70 dark:border-slate-700 text-[11px] font-black text-stone-500 dark:text-slate-400">
                    <th className="p-4">شماره و عنوان رسمی پیمان</th>
                    <th className="p-4">الگو و سلامت ساختار شکست</th>
                    <th className="p-4">ارکان پیمان (کارفرما / مشاور / پیمانکار)</th>
                    <th className="p-4">مبلغ اولیه، سقف جاری و تراز ماده ۲۹</th>
                    <th className="p-4">پیشرفت فیزیکی، زمانی و SPI</th>
                    <th className="p-4 text-center">تضامین و بیمه‌نامه‌ها</th>
                    <th className="p-4 text-center">وضعیت</th>
                    <th className="p-4 text-center">عملیات مدیریتی</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-slate-800 text-xs">
                  {filteredProjects.map((p) => {
                    const fin = getProjectFinancials(p);
                    const tm = getProjectTimeAndEvmMetrics(p);
                    const warranties = p.warranties || [];
                    const expiringCount = warranties.filter(w => {
                      const st = getWarrantyStatusInfo(w);
                      return st.tone === 'warning' || st.tone === 'expired';
                    }).length;

                    return (
                      <tr key={p.id} className="hover:bg-[#faf8f4]/70 dark:hover:bg-slate-800/50 transition-colors group">
                        {/* Col 1: Contract Number & Title */}
                        <td className="p-4 align-top">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-black text-xs text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2.5 py-0.5 rounded-lg">
                              {p.contractNumber || `PRJ-${p.id.toUpperCase().substring(0, 4)}`}
                            </span>
                            {p.projectType && (
                              <span className="text-[10px] font-black text-stone-500 dark:text-slate-400 bg-stone-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                                {p.projectType}
                              </span>
                            )}
                          </div>
                          <span className="text-xs text-stone-900 dark:text-white font-black block mt-1.5 leading-snug max-w-[240px]">
                            {p.title}
                          </span>
                          {p.location && (
                            <span className="text-[10px] text-stone-400 dark:text-slate-500 font-bold flex items-center gap-1 mt-1">
                              <MapPin size={11} /> {p.location}
                            </span>
                          )}
                        </td>

                        {/* Col 2: Contract Type & WBS Health */}
                        <td className="p-4 align-top space-y-1.5">
                          <span className={`px-3 py-1 text-[10px] font-black rounded-lg inline-block ${
                            p.contractType === 'CBS' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800' :
                            p.contractType === 'LUMP_SUM' ? 'bg-stone-900 text-white dark:bg-slate-700' :
                            p.contractType === 'COST_PLUS' ? 'bg-stone-100 text-stone-700 dark:bg-slate-800 dark:text-slate-300 border border-stone-200 dark:border-slate-700' :
                            'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60'
                          }`}>
                            {p.contractType === 'CBS' ? 'CBS (ساختار شکست)' :
                             p.contractType === 'LUMP_SUM' ? 'سرجمع (Lump Sum)' :
                             p.contractType === 'COST_PLUS' ? 'مدیریت پیمان (Cost-Plus)' :
                             'فهرست بهایی'}
                          </span>
                          <div className="text-[10px] font-bold text-stone-500 dark:text-slate-400">
                            {tm.wbsRowCount > 0 ? (
                              <span className={tm.isWbsBalanced ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                                {tm.wbsRowCount.toLocaleString('fa-IR')} ردیف WBS (وزن: {tm.wbsTotalWeight}٪)
                              </span>
                            ) : (
                              <span className="text-stone-400">فاقد جدول زمان‌بندی WBS</span>
                            )}
                          </div>
                        </td>

                        {/* Col 3: Stakeholders */}
                        <td className="p-4 align-top space-y-1 text-[11px] font-bold">
                          {(() => {
                            const linked = SystemAdminService.resolveProjectParticipatingOrgs(p);
                            return (
                              <>
                                <div className="text-stone-700 dark:text-slate-200 flex items-center gap-1">
                                  <span className="text-stone-400 text-[10px]">کارفرما: </span>
                                  <span>{p.employerName || linked.employerOrg?.name || '—'}</span>
                                  {linked.employerOrg && (
                                    <span title={`متصل به سازمان: ${linked.employerOrg.name}`} className="inline-flex shrink-0">
                                      <CheckCircle2 size={12} className="text-emerald-600" />
                                    </span>
                                  )}
                                </div>
                                <div className="text-stone-700 dark:text-slate-200 flex items-center gap-1">
                                  <span className="text-stone-400 text-[10px]">پیمانکار: </span>
                                  <span>{p.contractorName || linked.contractorOrg?.name || '—'}</span>
                                  {linked.contractorOrg && (
                                    <span title={`متصل به سازمان: ${linked.contractorOrg.name}`} className="inline-flex shrink-0">
                                      <CheckCircle2 size={12} className="text-emerald-600" />
                                    </span>
                                  )}
                                </div>
                                <div className="text-stone-500 dark:text-slate-400 text-[10px] flex items-center gap-1">
                                  <span>مشاور: </span>
                                  <span>{p.consultantName || linked.consultantOrg?.name || '—'}</span>
                                  {linked.consultantOrg && (
                                    <span title={`متصل به سازمان: ${linked.consultantOrg.name}`} className="inline-flex shrink-0">
                                      <CheckCircle2 size={12} className="text-emerald-600" />
                                    </span>
                                  )}
                                </div>
                              </>
                            );
                          })()}
                        </td>

                        {/* Col 4: Financials & Legal 25% */}
                        <td className="p-4 align-top space-y-1.5">
                          <div className="font-mono font-black text-stone-900 dark:text-white text-xs tabular-nums">
                            {fin.currentCeiling.toLocaleString('fa-IR')} <span className="text-[10px] font-sans text-stone-400">{p.currency || 'تومان'}</span>
                          </div>
                          <div className="text-[10px] font-bold text-stone-500 dark:text-slate-400">
                            اولیه: {fin.initialBudget.toLocaleString('fa-IR')}
                            {fin.revisionsDelta !== 0 && (
                              <span className={`mr-1.5 font-mono font-black ${fin.revisionsDelta > 0 ? 'text-amber-600' : 'text-rose-600'}`}>
                                ({fin.revisionsDelta > 0 ? '+' : ''}{fin.positivePct > 0 ? `${fin.positivePct}٪` : `-${fin.negativePct}٪`})
                              </span>
                            )}
                          </div>
                          {/* Legal 25% Bar */}
                          <div className="space-y-0.5 pt-0.5">
                            <div className="flex justify-between text-[9px] font-bold text-stone-400">
                              <span>ماده ۲۹ (سقف ۲۵٪):</span>
                              <span className={fin.isOver25 ? 'text-rose-600 font-black' : fin.isNear25 ? 'text-amber-600 font-black' : 'text-emerald-600 font-black'}>
                                {fin.positivePct}٪ از ۲۵٪
                              </span>
                            </div>
                            <div className="w-36 bg-stone-200 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${fin.isOver25 ? 'bg-rose-500' : fin.isNear25 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                                style={{ width: `${Math.min(100, (fin.positivePct / 25) * 100)}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        {/* Col 5: Progress, Time & SPI */}
                        <td className="p-4 align-top space-y-1.5">
                          <div className="flex items-center justify-between gap-2 max-w-[160px]">
                            <span className="text-[10px] font-black text-stone-700 dark:text-slate-200 font-mono">
                              واقعی: {tm.actualProgress}٪ <span className="text-stone-400 font-normal">/ برنامه: {tm.plannedProgress}٪</span>
                            </span>
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-black ${
                              tm.spi >= 0.95 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' :
                              tm.spi >= 0.8 ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' :
                              'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                            }`}>
                              SPI {tm.spi}
                            </span>
                          </div>
                          <div className="w-36 bg-stone-200 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden">
                            <div className="bg-amber-500 h-full rounded-full" style={{ width: `${Math.min(100, tm.actualProgress)}%` }} />
                          </div>
                          <div className="text-[10px] font-bold text-stone-400 font-mono">
                            {tm.startDate || '—'} الی {tm.currentEndDate || '—'}
                            {tm.extensionDays > 0 && <span className="text-amber-600 mr-1">(+{tm.extensionDays} روز)</span>}
                          </div>
                        </td>

                        {/* Col 6: Warranties & Insurances */}
                        <td className="p-4 align-top text-center space-y-1">
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-200 text-[10px] font-black">
                            <ShieldCheck size={13} className="text-amber-600" />
                            {warranties.length.toLocaleString('fa-IR')} سند
                          </span>
                          {expiringCount > 0 && (
                            <span className="block text-[9px] font-black text-rose-600 dark:text-rose-400">
                              ⚠️ {expiringCount.toLocaleString('fa-IR')} نزدیک انقضا
                            </span>
                          )}
                        </td>

                        {/* Col 7: Status */}
                        <td className="p-4 align-top text-center">
                          <span className={`px-3 py-1 text-[10px] font-black rounded-full border inline-block ${
                            p.status === 'REGISTERED'
                              ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800'
                              : p.status === 'ACTIVE' 
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800' 
                                : p.status === 'PENDING'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                                  : p.status === 'COMPLETED'
                                    ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800'
                                    : 'bg-stone-100 text-stone-500 border-stone-200 dark:bg-slate-800 dark:text-slate-400'
                          }`}>
                            {p.status === 'REGISTERED' ? 'ثبت اولیه' :
                             p.status === 'ACTIVE' ? 'ابلاغ و فعال' :
                             p.status === 'PENDING' ? 'تعلیق شده' :
                             p.status === 'COMPLETED' ? 'تحویل / تکمیل' : 'بایگانی'}
                          </span>
                        </td>

                        {/* Col 8: Actions */}
                        <td className="p-4 align-top text-center">
                          <div className="flex items-center justify-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => handlePrintProjectContractSummary(p)}
                              className="p-2 text-stone-500 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-slate-800 rounded-xl transition-all border border-stone-200/70 dark:border-slate-700 cursor-pointer"
                              title="چاپ شناسنامه رسمی و خلاصه مدیریتی پیمان (A4)"
                            >
                              <Printer size={15} />
                            </button>
                            {canAssignProjectOrgs && (
                              <button
                                type="button"
                                onClick={() => handleOpenOrgAssignModal(p)}
                                className="px-2.5 py-2 bg-amber-500/15 hover:bg-amber-500 text-amber-900 dark:text-amber-300 hover:text-stone-950 rounded-xl transition-all text-[11px] font-black flex items-center gap-1 border border-amber-400/40 cursor-pointer"
                                title="تخصیص سازمان‌های کارفرما، مشاور و پیمانکار و اعطای دسترسی خودکار به مدیران پروژه آن‌ها"
                              >
                                <Building2 size={14} />
                                <span>تخصیص سازمان‌ها</span>
                              </button>
                            )}
                            {canCreate && (
                              <>
                                <button 
                                  type="button"
                                  onClick={() => handleOpenModal(p)} 
                                  className="px-3 py-2 bg-stone-900 dark:bg-amber-500 hover:bg-amber-600 text-white dark:text-stone-950 rounded-xl transition-all text-[11px] font-black flex items-center gap-1.5 shadow-sm cursor-pointer" 
                                  title="مدیریت جامع، ویرایش مشخصات، تضامین، الحاقیه‌ها و WBS پیمان"
                                >
                                  <Edit3 size={14}/>
                                  <span>مدیریت پیمان</span>
                                </button>
                                <button 
                                  type="button"
                                  onClick={() => { setProjectToDelete(p.id); setIsDeleteModalOpen(true); }} 
                                  className="p-2 text-rose-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition-all border border-transparent hover:border-rose-200 cursor-pointer" 
                                  title="حذف قرارداد"
                                >
                                  <Trash2 size={15}/>
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 5B. ANALYTICAL DASHBOARD & PMO RADAR VIEW */}
      {mainViewTab === 'dashboard' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Grid of Contract Financial & Legal 25% Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {filteredProjects.map(p => {
              const fin = getProjectFinancials(p);
              const tm = getProjectTimeAndEvmMetrics(p);
              const cur = p.currency || 'تومان';
              return (
                <div key={p.id} className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm space-y-4">
                  <div className="flex items-start justify-between gap-3 border-b border-stone-100 dark:border-slate-800 pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-xs px-2.5 py-0.5 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
                          {p.contractNumber || `PRJ-${p.id}`}
                        </span>
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300">
                          {p.contractType}
                        </span>
                      </div>
                      <h4 className="text-sm font-black text-stone-900 dark:text-white mt-1.5">{p.title}</h4>
                      <p className="text-[11px] font-bold text-stone-400 mt-0.5">
                        کارفرما: {p.employerName || '—'} | پیمانکار: {p.contractorName || '—'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handlePrintProjectContractSummary(p)}
                        className="p-2 rounded-xl bg-stone-100 dark:bg-slate-800 hover:bg-amber-100 text-stone-600 dark:text-slate-300 cursor-pointer"
                        title="چاپ شناسنامه رسمی پیمان"
                      >
                        <Printer size={15} />
                      </button>
                      {canAssignProjectOrgs && (
                        <button
                          type="button"
                          onClick={() => handleOpenOrgAssignModal(p)}
                          className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500 text-amber-900 dark:text-amber-300 hover:text-stone-950 text-[11px] font-black flex items-center gap-1 border border-amber-400/40 cursor-pointer"
                          title="تخصیص سازمان‌های طرف قرارداد"
                        >
                          <Building2 size={13} />
                          <span>سازمان‌ها</span>
                        </button>
                      )}
                      {canCreate && (
                        <button
                          type="button"
                          onClick={() => handleOpenModal(p)}
                          className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-[11px] font-black cursor-pointer"
                        >
                          پرونده پیمان
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Financial & Deductions Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div className="p-3 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/60 border border-stone-200/60 dark:border-slate-700">
                      <span className="text-[10px] text-stone-400 font-bold block">مبلغ اولیه پیمان</span>
                      <span className="font-mono font-black text-stone-800 dark:text-slate-100 text-xs mt-1 block">{fin.initialBudget.toLocaleString('fa-IR')}</span>
                    </div>
                    <div className="p-3 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/60 border border-stone-200/60 dark:border-slate-700">
                      <span className="text-[10px] text-stone-400 font-bold block">سقف جاری (با الحاقیه)</span>
                      <span className="font-mono font-black text-amber-700 dark:text-amber-400 text-xs mt-1 block">{fin.currentCeiling.toLocaleString('fa-IR')}</span>
                    </div>
                    <div className="p-3 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/60 border border-stone-200/60 dark:border-slate-700">
                      <span className="text-[10px] text-stone-400 font-bold block">کارکرد تاییدشده</span>
                      <span className="font-mono font-black text-emerald-700 dark:text-emerald-400 text-xs mt-1 block">{fin.certifiedWork.toLocaleString('fa-IR')}</span>
                    </div>
                    <div className="p-3 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/60 border border-stone-200/60 dark:border-slate-700">
                      <span className="text-[10px] text-stone-400 font-bold block">مانده تعهدات پیمان</span>
                      <span className="font-mono font-black text-blue-700 dark:text-blue-400 text-xs mt-1 block">{fin.remainingBacklog.toLocaleString('fa-IR')}</span>
                    </div>
                  </div>

                  {/* Article 29 (±25%) & EVM Bars */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="p-3 rounded-2xl bg-stone-50 dark:bg-slate-800/40 border border-stone-200/50 dark:border-slate-700/60 space-y-1.5">
                      <div className="flex justify-between text-[10px] font-black">
                        <span className="text-stone-600 dark:text-slate-300">تراز ماده ۲۹ (سقف ۲۵٪ تغییر مقادیر)</span>
                        <span className={fin.isOver25 ? 'text-rose-600' : 'text-emerald-600'}>
                          افزایش: {fin.positivePct}٪ | کاهش: {fin.negativePct}٪
                        </span>
                      </div>
                      <div className="w-full bg-stone-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${fin.isOver25 ? 'bg-rose-500' : fin.isNear25 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                          style={{ width: `${Math.min(100, (fin.positivePct / 25) * 100)}%` }}
                        />
                      </div>
                      <div className="text-[9px] font-bold text-stone-400 flex justify-between">
                        <span>حداکثر مجاز (+۲۵٪): {fin.maxCeiling25.toLocaleString('fa-IR')} {cur}</span>
                      </div>
                    </div>

                    <div className="p-3 rounded-2xl bg-stone-50 dark:bg-slate-800/40 border border-stone-200/50 dark:border-slate-700/60 space-y-1.5">
                      <div className="flex justify-between text-[10px] font-black">
                        <span className="text-stone-600 dark:text-slate-300">پیشرفت فیزیکی و زمانی (SPI: {tm.spi})</span>
                        <span className="text-amber-600 font-mono">واقعی {tm.actualProgress}٪ / برنامه {tm.plannedProgress}٪</span>
                      </div>
                      <div className="w-full bg-stone-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                        <div className="bg-amber-500 h-full rounded-full" style={{ width: `${Math.min(100, tm.actualProgress)}%` }} />
                      </div>
                      <div className="text-[9px] font-bold text-stone-400 flex justify-between">
                        <span>زمان سپری‌شده: {tm.elapsedPct}٪ ({tm.elapsedDays} از {tm.totalDuration} روز)</span>
                        <span>پایان جاری: {tm.currentEndDate}</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* All Active Warranties & Insurances Radar Table */}
          <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-stone-200/80 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck size={20} className="text-amber-600" />
                <h3 className="text-sm font-black text-stone-900 dark:text-white">
                  رادار یکپارچه تضامین بانکی و بیمه‌نامه‌های کارگاهی (CAR و اشخاص ثالث)
                </h3>
              </div>
              <span className="text-xs font-black text-stone-500">
                مجموع اسناد فعال: {portfolioMetrics.totalWarranties.toLocaleString('fa-IR')} سند
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="bg-[#faf8f4] dark:bg-slate-800 text-stone-500 dark:text-slate-400 font-black border-b border-stone-200/70 dark:border-slate-700">
                    <th className="p-3">پروژه / پیمان</th>
                    <th className="p-3">نوع تضمین / بیمه‌نامه</th>
                    <th className="p-3">شماره سند</th>
                    <th className="p-3">بانک / شرکت بیمه‌گر</th>
                    <th className="p-3">مبلغ تضمین</th>
                    <th className="p-3 text-center">تاریخ انقضا</th>
                    <th className="p-3 text-center">وضعیت اعتبار و شمارش معکوس</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-bold">
                  {displayedProjects.flatMap(p => (p.warranties || []).map(w => ({ p, w }))).length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-stone-400">
                        هیچ ضمانت‌نامه یا بیمه‌نامه‌ای در قراردادها ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    displayedProjects.flatMap(p => (p.warranties || []).map(w => {
                      const info = getWarrantyStatusInfo(w);
                      return (
                        <tr key={`${p.id}_${w.id}`} className="hover:bg-stone-50/60 dark:hover:bg-slate-800/40">
                          <td className="p-3 font-black text-stone-900 dark:text-white">{p.title}</td>
                          <td className="p-3 text-stone-700 dark:text-slate-300">
                            {w.type === 'PERFORMANCE_BOND' ? 'ضمانت‌نامه حسن انجام تعهدات' :
                             w.type === 'ADVANCE_PAYMENT' ? 'ضمانت‌نامه پیش‌پرداخت' :
                             w.type === 'INSURANCE_CAR' ? 'بیمه تمام‌خطر پیمانکاران (CAR)' :
                             w.type === 'THIRD_PARTY_INSURANCE' ? 'بیمه مسئولیت مدنی و اشخاص ثالث' :
                             w.type === 'BID_BOND' ? 'ضمانت‌نامه شرکت در مناقصه' : 'ضمانت‌نامه استرداد کسورات'}
                          </td>
                          <td className="p-3 font-mono text-stone-600 dark:text-slate-400">{w.referenceNumber}</td>
                          <td className="p-3 text-stone-600 dark:text-slate-400">{w.issuerBank}</td>
                          <td className="p-3 font-mono font-black text-amber-700 dark:text-amber-400">{Number(w.amount || 0).toLocaleString('fa-IR')} {p.currency || 'تومان'}</td>
                          <td className="p-3 text-center font-mono">{w.expiryDate}</td>
                          <td className="p-3 text-center">
                            <span className={`px-2.5 py-1 rounded-full text-[10px] font-black ${
                              info.tone === 'valid' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                              info.tone === 'warning' ? 'bg-amber-50 text-amber-700 border border-amber-200' :
                              info.tone === 'expired' ? 'bg-rose-50 text-rose-700 border border-rose-200' :
                              'bg-stone-100 text-stone-500'
                            }`}>
                              {info.label}
                            </span>
                          </td>
                        </tr>
                      );
                    }))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 6. COMPREHENSIVE CONTRACT CREATION & WORKSPACE MODAL */}
      {isModalOpen && (() => {
        const modalFin = getProjectFinancials(formData);
        const modalTm = getProjectTimeAndEvmMetrics(formData);
        const lifecycleStatuses: { id: Project['status']; label: string }[] = [
          { id: 'REGISTERED', label: '۱. ثبت اولیه و برآورد' },
          { id: 'ACTIVE', label: '۲. ابلاغ و در حال اجرا' },
          { id: 'PENDING', label: '۳. تعلیق / رسیدگی' },
          { id: 'COMPLETED', label: '۴. تحویل موقت / قطعی' },
          { id: 'ARCHIVED', label: '۵. اختتام و بایگانی' }
        ];

        return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 md:p-5 bg-stone-900/65 backdrop-blur-md animate-fadeIn">
          <div className="bg-white dark:bg-slate-900 w-full max-w-6xl rounded-3xl shadow-2xl flex flex-col max-h-[92vh] text-right border border-stone-200/70 dark:border-slate-800 overflow-hidden">
            
            {/* Modal Top Header + Sticky Live Financial/Time Ribbon */}
            <div className="p-5 border-b border-stone-200/80 dark:border-slate-800 bg-[#faf8f4] dark:bg-slate-850 space-y-4 shrink-0">
              <div className="flex flex-wrap justify-between items-center gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-amber-500 text-stone-950 flex items-center justify-center font-black shadow-md shadow-amber-500/20">
                    <FileText size={22} />
                  </div>
                  <div>
                    <h3 className="text-base md:text-lg font-black text-stone-900 dark:text-white">
                      {editingProject ? `پرونده جامع و ویرایش پیمان: ${formData.title || ''}` : 'تعریف و ثبت قرارداد جدید (مبتنی بر استانداردهای پیمان و PMO)'}
                    </h3>
                    <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 mt-0.5">
                      شماره پیمان: <span className="font-mono text-amber-700 dark:text-amber-400">{formData.contractNumber || 'در حال ثبت'}</span> | الگوی پیمان: <span className="text-stone-800 dark:text-slate-200">{formData.contractType}</span>
                    </p>
                  </div>
                </div>

                {/* Interactive Lifecycle Stepper Pills */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {lifecycleStatuses.map(st => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setFormData({ ...formData, status: st.id })}
                      className={`px-3 py-1.5 rounded-xl text-[10px] font-black transition-all cursor-pointer ${
                        formData.status === st.id
                          ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 shadow-sm'
                          : 'bg-white dark:bg-slate-800 text-stone-500 dark:text-slate-400 border border-stone-200/70 dark:border-slate-700 hover:border-amber-400'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="p-2 text-stone-400 hover:bg-stone-200 dark:hover:bg-slate-800 rounded-full transition-all mr-1 cursor-pointer"
                  >
                    <X size={20}/>
                  </button>
                </div>
              </div>

              {/* Live Executive Summary Bar inside Modal */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
                <div className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-stone-200/70 dark:border-slate-700">
                  <span className="text-[9px] font-bold text-stone-400 block">مبلغ اولیه پیمان</span>
                  <span className="text-xs font-mono font-black text-stone-800 dark:text-white">{modalFin.initialBudget.toLocaleString('fa-IR')} {formData.currency || 'تومان'}</span>
                </div>
                <div className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-stone-200/70 dark:border-slate-700">
                  <span className="text-[9px] font-bold text-stone-400 block">تغییرات ماده ۲۹ (سقف ۲۵٪)</span>
                  <span className={`text-xs font-mono font-black ${modalFin.isOver25 ? 'text-rose-600' : 'text-amber-600'}`}>
                    {modalFin.revisionsDelta >= 0 ? '+' : ''}{modalFin.revisionsDelta.toLocaleString('fa-IR')} ({modalFin.positivePct}٪)
                  </span>
                </div>
                <div className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-stone-200/70 dark:border-slate-700">
                  <span className="text-[9px] font-bold text-stone-400 block">سقف مبلغ جاری پیمان</span>
                  <span className="text-xs font-mono font-black text-emerald-700 dark:text-emerald-400">{modalFin.currentCeiling.toLocaleString('fa-IR')} {formData.currency || 'تومان'}</span>
                </div>
                <div className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-stone-200/70 dark:border-slate-700">
                  <span className="text-[9px] font-bold text-stone-400 block">مدت کل و پایان جاری</span>
                  <span className="text-xs font-mono font-black text-stone-800 dark:text-white">{modalTm.totalDuration} روز ({modalTm.currentEndDate || '—'})</span>
                </div>
                <div className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-stone-200/70 dark:border-slate-700">
                  <span className="text-[9px] font-bold text-stone-400 block">تراز وزنی WBS / تضامین</span>
                  <span className="text-xs font-mono font-black text-blue-700 dark:text-blue-400">
                    وزن: {modalTm.wbsTotalWeight}٪ | {(formData.warranties || []).length} تضمین
                  </span>
                </div>
              </div>

              {/* Cross-Module Readiness & Synchronization Radar (PMO / Technical Office / Finance) */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-stone-100/90 dark:bg-slate-800/80 border border-stone-200/70 dark:border-slate-700 text-[10px] font-bold">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-black text-stone-700 dark:text-slate-200 flex items-center gap-1">
                    <Sparkles size={13} className="text-amber-600" />
                    هماهنگی با سایر بخش‌ها:
                  </span>
                  <span className={`px-2 py-0.5 rounded-lg font-black ${
                    modalTm.wbsRowCount > 0 && modalTm.isWbsBalanced
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}>
                    کنترل پروژه (WBS): {modalTm.wbsRowCount > 0 ? `${modalTm.wbsRowCount.toLocaleString('fa-IR')} ردیف (${modalTm.isWbsBalanced ? 'تراز ۱۰۰٪' : `وزن: ${modalTm.wbsTotalWeight}٪`})` : 'بدون ردیف'}
                  </span>
                  <span className={`px-2 py-0.5 rounded-lg font-black ${
                    (modalTm.wbsRowCount > 0 || (formData.priceLists || []).length > 0)
                      ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'bg-stone-200 text-stone-600 dark:bg-slate-700 dark:text-slate-300'
                  }`}>
                    دفتر فنی و صورت‌وضعیت: {formData.contractType === 'فهرست بهایی'
                      ? `${modalTm.wbsRowCount.toLocaleString('fa-IR')} ردیف برآورد · ${(formData.priceLists || []).length.toLocaleString('fa-IR')} فهرست بها`
                      : formData.contractType === 'LUMP_SUM'
                        ? `${modalTm.wbsRowCount.toLocaleString('fa-IR')} بسته مقطوع · ${(formData.priceLists || []).length.toLocaleString('fa-IR')} فهرست بها`
                        : formData.contractType === 'COST_PLUS'
                          ? `${modalTm.wbsRowCount.toLocaleString('fa-IR')} ردیف هزینه هدف · کارمزد ${formData.costPlusTerms?.baseManagementFeePercent ?? 12}٪`
                          : `${modalTm.wbsRowCount.toLocaleString('fa-IR')} گره ساختار شکست CBS`}
                  </span>
                  <span className={`px-2 py-0.5 rounded-lg font-black ${
                    modalFin.initialBudget > 0
                      ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300'
                      : 'bg-stone-200 text-stone-600'
                  }`}>
                    مالی و کسورات: پیش‌پرداخت {modalFin.advancePct}٪ · حسن انجام کار {modalFin.retentionPct}٪ · بیمه {modalFin.insurancePct}٪
                  </span>
                </div>
                {modalTm.wbsRowCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const normalized = normalizeHierarchicalItems(formData.wbsScheduleMapping || []);
                      syncUnifiedWbsCbsAndEstimates(normalized, { persistStores: true });
                      setWbsUploadSuccessMsg('همگام‌سازی جامع انجام شد: ساختار شکست، برآورد دفتر فنی، گره‌های CBS و برنامه زمان‌بندی کنترل پروژه به صورت یکپارچه تراز و ثبت شدند.');
                    }}
                    className="px-2.5 py-1 bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 rounded-lg text-[10px] font-black hover:opacity-90 transition-all cursor-pointer flex items-center gap-1"
                    title="تراز ۱۰۰٪ اوزان و همگام‌سازی فوری با دفتر فنی و کنترل پروژه"
                  >
                    <RefreshCw size={11} />
                    <span>همگام‌سازی با دفتر فنی و کنترل پروژه</span>
                  </button>
                )}
              </div>
            </div>
            
            <div className="flex flex-1 min-h-0">
              <nav className="w-64 border-l border-stone-100 dark:border-slate-800 p-4 space-y-1.5 bg-[#faf8f4]/60 dark:bg-slate-900 overflow-y-auto shrink-0">
                {modalTabs.map(tab => (
                  <button 
                    key={tab.id} 
                    type="button"
                    onClick={() => {
                      setActiveModalTab(tab.id as any);
                      setCbsUploadSuccessMsg(null);
                      setWbsUploadSuccessMsg(null);
                    }} 
                    className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl text-xs font-black transition-all text-right cursor-pointer ${
                      activeModalTab === tab.id
                        ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 shadow-md'
                        : 'text-stone-600 dark:text-slate-400 hover:bg-stone-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {tab.icon} <span className="truncate">{tab.label}</span>
                  </button>
                ))}
              </nav>

              <form onSubmit={handleSubmit} className="flex-1 p-6 md:p-8 overflow-y-auto space-y-6">
                {/* TAB 1: GENERAL INFO & CONTRACTUAL MILESTONES */}
                {activeModalTab === 'info' && (
                  <div className="space-y-6 animate-fadeIn text-right" dir="rtl">
                    {formData.contractType === 'CBS' ? (
                      <div className="p-4 bg-amber-50 border border-amber-100 rounded-3xl text-right">
                        <span className="text-xs font-black text-amber-800 block mb-1">🛠️ پیکربندی مدیریت پروژه بر اساس ساختار شکست هزینه (CBS)</span>
                        <p className="text-[10px] text-stone-500 font-bold leading-relaxed">این پروژه با پیمان ساختار شکست هزینه (CBS) مدیریت می‌شود. این متدولوژی برای ابرپروژه‌های مهندسی، تدارک و ساخت (EPC)، صنعتی، نفت و گاز، فولادی و زیرساختی بسیار مناسب بوده و تمرکز آن بر پیشرفت فیزیکی مبتنی بر وزن مالی فعالیت‌هاست.</p>
                      </div>
                    ) : formData.contractType === 'LUMP_SUM' ? (
                      <div className="p-4 bg-stone-900 text-white border border-stone-900 rounded-3xl text-right">
                        <span className="text-xs font-black text-amber-400 block mb-1">🛠️ پیکربندی مدیریت پروژه بر اساس قرارداد سرجمع (Lump Sum)</span>
                        <p className="text-[10px] text-stone-300 font-bold leading-relaxed">این پروژه با قرارداد سرجمع (Lump Sum / مقطوع) مدیریت می‌شود. در این نوع پیمان، مبلغ نهایی برای انجام کل کارها ثابت بوده و پرداخت‌ها بر اساس پیشرفت فیزیکی ساختار شکست کار (WBS) یا مایلستون‌های مصوب انجام می‌شود.</p>
                      </div>
                    ) : formData.contractType === 'COST_PLUS' ? (
                      <div className="p-4 bg-[#efe8db] border border-[#e5ded0] rounded-3xl text-right">
                        <span className="text-xs font-black text-stone-800 block mb-1">🛠️ پیکربندی مدیریت پروژه بر اساس پیمان مدیریت پیمان (Cost-Plus)</span>
                        <p className="text-[10px] text-stone-600 font-bold leading-relaxed">این پروژه با الگوی مدیریت پیمان (Cost-Plus / هزینه به علاوه کارمزد) مدیریت می‌شود. در این قراردادها هزینه‌های واقعی خرید مصالح و اجرا ردیابی شده و درصد مدیریت مصوب پیمانکار (حق‌العمل) به صورت شفاف محاسبه و پرداخت می‌گردد.</p>
                      </div>
                    ) : (
                      <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-3xl text-right">
                        <span className="text-xs font-black text-emerald-800 block mb-1">🛠️ پیکربندی مدیریت پروژه بر اساس قرارداد فهرست بهایی</span>
                        <p className="text-[10px] text-stone-500 font-bold leading-relaxed">این پروژه با پیمان فهرست بهایی سازمان برنامه و بودجه مدیریت می‌شود و برای متره، برآورد مقادیر، صورت‌وضعیت‌نویسی بر پایه ردیف‌ها و فصول فهارس بهای ابلاغی و ارتباط مستقیم با دفتر فنی ایده‌آل می‌باشد.</p>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="md:col-span-2">
                        <label className="text-[10px] font-black text-stone-500 block mb-1">عنوان رسمی قرارداد / پروژه *</label>
                        <input required placeholder="مثال: احداث مجتمع اداری تجاری سپهر" value={formData.title} onChange={e => setFormData({...formData, title: e.target.value})} className="w-full p-3.5 bg-[#faf8f4] border border-stone-200/80 rounded-2xl text-xs font-bold text-stone-800 outline-none focus:border-amber-500"/>
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">شماره رسمی قرارداد پیمان *</label>
                        <input required placeholder="مثال: 1403/CON/104" value={formData.contractNumber} onChange={e => setFormData({...formData, contractNumber: e.target.value})} className="w-full p-3.5 bg-[#faf8f4] border border-stone-200/80 rounded-2xl text-xs font-mono font-black text-stone-800 outline-none focus:border-amber-500"/>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">ساختار محاسباتی (الگوی پیمان)</label>
                        <select
                          value={formData.contractType || 'فهرست بهایی'}
                          onChange={e => {
                            const nextType = e.target.value as any;
                            setFormData({ ...formData, contractType: nextType });
                            setUnifiedViewMode('BOQ_CBS');
                          }}
                          className="w-full p-3.5 bg-[#faf8f4] border border-stone-200/80 rounded-2xl text-xs font-bold text-stone-700 outline-none focus:border-amber-500"
                        >
                          <option value="فهرست بهایی">فهرست بهایی (فهرست بها پایه)</option>
                          <option value="CBS">ساختار شکست هزینه (CBS)</option>
                          <option value="LUMP_SUM">سرجمع (Lump Sum / مقطوع)</option>
                          <option value="COST_PLUS">مدیریت پیمان (Cost-Plus)</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">حوزه تخصصی / کاربری پروژه</label>
                        <select
                          value={formData.projectType || 'EPC'}
                          onChange={e => setFormData({...formData, projectType: e.target.value})}
                          className="w-full p-3.5 bg-[#faf8f4] border border-stone-200/80 rounded-2xl text-xs font-bold text-stone-700 outline-none focus:border-amber-500"
                        >
                          <option value="EPC">طرح و ساخت (EPC)</option>
                          <option value="Industrial">پروژه صنعتی / کارخانجات</option>
                          <option value="Oil & Gas">صنایع نفت، گاز و پتروشیمی</option>
                          <option value="Steel Plant">احداث کارخانه فولاد و صنایع سنگین</option>
                          <option value="Infrastructure">پروژه‌های زیرساختی و عمرانی</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">واحد پول مرجع پیمان</label>
                        <select
                          value={formData.currency || 'تومان'}
                          onChange={e => setFormData({...formData, currency: e.target.value})}
                          className="w-full p-3.5 bg-[#faf8f4] border border-stone-200/80 rounded-2xl text-xs font-bold text-stone-700 outline-none"
                        >
                          <option value="تومان">تومان ایران (IRT)</option>
                          <option value="ریال">ریال ایران (IRR)</option>
                          <option value="USD">دلار آمریکا ($)</option>
                        </select>
                      </div>
                    </div>

                    {/* CONTRACTUAL MILESTONES TIMELINE BOX */}
                    <div className="p-5 rounded-3xl bg-[#faf8f4] border border-stone-200/80 space-y-4">
                      <div className="flex items-center justify-between border-b border-stone-200/70 pb-3">
                        <span className="text-xs font-black text-stone-800 flex items-center gap-2">
                          <Calendar size={17} className="text-amber-600" />
                          <span>نقاط عطف زمانی پیمان (Contractual Milestones & Guarantee Period)</span>
                        </span>
                        <span className="text-[11px] font-mono font-black text-amber-700 bg-amber-100/70 px-3 py-1 rounded-xl">
                          مدت اولیه: {modalTm.initialDuration} روز | پایان جاری با تمدید: {modalTm.currentEndDate || '—'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                        <div>
                          <label className="text-[10px] font-black text-stone-500 block mb-1">۱. تاریخ ابلاغ قرارداد</label>
                          <ShamsiDatePicker
                            placeholder="1403/01/10"
                            value={formData.issueDate || ''}
                            onChange={val => setFormData({ ...formData, issueDate: val })}
                            inputClassName="!p-3 !bg-white !border-stone-200 !rounded-xl !text-xs !font-bold !text-stone-800 !text-center"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-black text-stone-500 block mb-1">۲. تاریخ تحویل زمین / کارگاه</label>
                          <ShamsiDatePicker
                            placeholder="1403/01/20"
                            value={formData.siteDeliveryDate || ''}
                            onChange={val => setFormData({ ...formData, siteDeliveryDate: val })}
                            inputClassName="!p-3 !bg-white !border-stone-200 !rounded-xl !text-xs !font-bold !text-stone-800 !text-center"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-black text-stone-500 block mb-1">۳. تاریخ شروع واقعی پیمان</label>
                          <ShamsiDatePicker
                            placeholder="1403/01/25"
                            value={formData.startDate || ''}
                            onChange={val => setFormData({ ...formData, startDate: val })}
                            inputClassName="!p-3 !bg-white !border-stone-200 !rounded-xl !text-xs !font-bold !text-stone-800 !text-center"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-black text-stone-500 block mb-1">۴. تاریخ پایان اولیه پیمان</label>
                          <ShamsiDatePicker
                            placeholder="1404/01/25"
                            value={formData.endDate || ''}
                            onChange={val => setFormData({ ...formData, endDate: val })}
                            inputClassName="!p-3 !bg-white !border-stone-200 !rounded-xl !text-xs !font-bold !text-stone-800 !text-center"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                        <div>
                          <label className="text-[10px] font-black text-stone-500 block mb-1">۵. تاریخ تحویل موقت (در صورت انجام)</label>
                          <ShamsiDatePicker
                            placeholder="انتخاب تاریخ تحویل موقت"
                            value={formData.tempDeliveryDate || ''}
                            onChange={val => setFormData({ ...formData, tempDeliveryDate: val })}
                            inputClassName="!p-3 !bg-white !border-stone-200 !rounded-xl !text-xs !font-bold !text-stone-800 !text-center"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-black text-stone-500 block mb-1">۶. دوره تضمین و رفع نقص (ماه)</label>
                          <input
                            type="number"
                            placeholder="مثال: 12"
                            value={formData.guaranteePeriodMonths !== undefined ? formData.guaranteePeriodMonths : 12}
                            onChange={e => setFormData({ ...formData, guaranteePeriodMonths: Number(e.target.value) })}
                            className="w-full p-3 bg-white border border-stone-200 rounded-xl text-xs font-mono font-black text-stone-800 text-center"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-black text-stone-500 block mb-1">۷. تاریخ تحویل قطعی (پایان دوره تضمین)</label>
                          <ShamsiDatePicker
                            placeholder="انتخاب تاریخ تحویل قطعی"
                            value={formData.finalDeliveryDate || ''}
                            onChange={val => setFormData({ ...formData, finalDeliveryDate: val })}
                            inputClassName="!p-3 !bg-white !border-stone-200 !rounded-xl !text-xs !font-bold !text-stone-800 !text-center"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">محل و موقعیت جغرافیایی اجرای پروژه</label>
                        <div className="relative">
                          <input placeholder="مثال: تهران - کیلومتر ۱۵ جاده مخصوص کرج" value={formData.location || ''} onChange={e => setFormData({...formData, location: e.target.value})} className="w-full p-3.5 pr-10 bg-[#faf8f4] border border-stone-200/80 rounded-2xl text-xs font-bold text-stone-800 outline-none"/>
                          <MapPin size={16} className="absolute right-3.5 top-4 text-stone-400" />
                        </div>
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">واحد اندازه‌گیری مرجع (UOM)</label>
                        <input placeholder="مثال: دستگاه / مترمکعب / مترمربع" value={formData.uom || ''} onChange={e => setFormData({...formData, uom: e.target.value})} className="w-full p-3.5 bg-[#faf8f4] border border-stone-200/80 rounded-2xl text-xs font-bold text-stone-900"/>
                      </div>
                    </div>

                    <div className="p-5 rounded-3xl bg-amber-50/50 border border-amber-200/60 text-right space-y-2" dir="rtl">
                      <div className="flex items-center justify-between gap-4">
                        <div className="space-y-1 flex-1">
                          <label className="text-xs font-black text-amber-900 flex items-center gap-2">
                            🛡️ مجوز استثنایی ثبت اسناد فنی توسط مشاور و کارفرما
                          </label>
                          <p className="text-[10px] text-stone-700 font-bold max-w-2xl leading-relaxed">
                            به صورت پیش‌فرض، ثبت اولیه ریزمتره، صورت‌جلسات و صورت‌وضعیت‌ها بر عهده پیمانکار است. با فعال‌سازی این کلید، مهندسین مشاور و کارفرما نیز مجاز به ثبت مستقیم اسناد فنی خواهند بود.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, allowConsultantEmployerCreation: !formData.allowConsultantEmployerCreation })}
                          className={`w-14 h-8 flex items-center rounded-full p-1 transition-all duration-300 outline-none shrink-0 cursor-pointer ${formData.allowConsultantEmployerCreation ? 'bg-amber-600 justify-end' : 'bg-stone-300 justify-start'}`}
                        >
                          <span className="bg-white w-6 h-6 rounded-full shadow-md"></span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 2: STAKEHOLDERS, BUDGET & LEGAL DEDUCTIONS */}
                {activeModalTab === 'stakeholders_finance' && (
                  <div className="space-y-6 animate-fadeIn text-right" dir="rtl">
                    <div className="p-4 bg-[#faf8f4] border border-stone-200/80 rounded-3xl text-right">
                      <span className="text-xs font-black text-stone-800 block mb-1">👥 ارکان پیمان، مبالغ پایه و کسورات قانونی صورت‌وضعیت‌ها</span>
                      <p className="text-[10px] text-stone-500 font-bold leading-relaxed">
                        مشخصات کارفرما، مشاور و پیمانکار، مبلغ اولیه پیمان و ضرایب کسورات قانونی (پیش‌پرداخت، استهلاک پیش‌پرداخت، ۱۰٪ سپرده حسن انجام کار، حق بیمه ماده ۳۸ و مالیات بر ارزش افزوده) را دقیقاً مطابق شرایط خصوصی پیمان تنظیم نمایید.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">نام سازمان کارفرما (Employer) *</label>
                        <input required placeholder="مثال: شرکت مهندسی آب و فاضلاب" value={formData.employerName || ''} onChange={e => setFormData({...formData, employerName: e.target.value})} className="w-full p-3.5 bg-[#faf8f4] border border-stone-200/80 rounded-2xl text-xs font-bold text-stone-900"/>
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">نام مهندسین مشاور (Consultant)</label>
                        <input placeholder="مثال: مهندسین مشاور سازه و آب" value={formData.consultantName || ''} onChange={e => setFormData({...formData, consultantName: e.target.value})} className="w-full p-3.5 bg-[#faf8f4] border border-stone-200/80 rounded-2xl text-xs font-bold text-stone-900"/>
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">نام شرکت پیمانکار (Contractor) *</label>
                        <input required placeholder="مثال: شرکت ساختمانی و تاسیساتی البرز" value={formData.contractorName || ''} onChange={e => setFormData({...formData, contractorName: e.target.value})} className="w-full p-3.5 bg-[#faf8f4] border border-stone-200/80 rounded-2xl text-xs font-bold text-stone-900"/>
                      </div>
                    </div>

                    {/* Contract Amounts */}
                    <div className="p-5 bg-[#faf8f4] border border-stone-200/80 rounded-3xl space-y-4">
                      <h4 className="text-xs font-black text-stone-800 flex items-center gap-2">
                        <DollarSign size={16} className="text-amber-600" />
                        <span>مبالغ پایه و سقف بودجه مصوب پیمان</span>
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="text-[10px] font-black text-stone-600 block mb-1">مبلغ اولیه کل پیمان (Initial Contract Amount) *</label>
                          <div className="relative">
                            <input
                              type="text"
                              required
                              placeholder="مثال: 50,000,000,000"
                              value={formData.initialBudget ? new Intl.NumberFormat('en-US').format(formData.initialBudget) : ''}
                              onChange={e => {
                                const clean = e.target.value.replace(/,/g, '');
                                const val = clean === '' ? 0 : Number(clean);
                                if (!isNaN(val)) {
                                  setFormData({
                                    ...formData,
                                    initialBudget: val,
                                    baseBudget: formData.baseBudget || val
                                  });
                                }
                              }}
                              className="w-full p-3.5 pl-16 bg-white border border-stone-200 rounded-2xl text-sm font-mono font-black text-stone-900 text-left ltr"
                            />
                            <div className="absolute left-4 top-3.5 text-xs font-bold text-amber-600">{formData.currency || 'تومان'}</div>
                          </div>
                        </div>

                        <div>
                          <label className="text-[10px] font-black text-stone-600 block mb-1">برآورد اولیه کارفرما / بودجه مصوب مبنا (BAC)</label>
                          <div className="relative">
                            <input
                              type="text"
                              placeholder="مثال: 48,000,000,000"
                              value={formData.baseBudget ? new Intl.NumberFormat('en-US').format(formData.baseBudget) : ''}
                              onChange={e => {
                                const clean = e.target.value.replace(/,/g, '');
                                const val = clean === '' ? 0 : Number(clean);
                                if (!isNaN(val)) {
                                  setFormData({ ...formData, baseBudget: val });
                                }
                              }}
                              className="w-full p-3.5 pl-16 bg-white border border-stone-200 rounded-2xl text-sm font-mono font-black text-stone-900 text-left ltr"
                            />
                            <div className="absolute left-4 top-3.5 text-xs font-bold text-stone-400">{formData.currency || 'تومان'}</div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Legal Deductions & Terms */}
                    <div className="p-5 bg-white border border-stone-200/80 rounded-3xl space-y-4 shadow-xs">
                      <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                        <h4 className="text-xs font-black text-stone-800 flex items-center gap-2">
                          <Scale size={16} className="text-amber-600" />
                          <span>ضرایب کسورات قانونی، پیش‌پرداخت، بیمه و مالیات بر ارزش افزوده</span>
                        </h4>
                        <label className="flex items-center gap-2 text-xs font-black text-stone-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!!formData.isTaxExempt}
                            onChange={e => setFormData({ ...formData, isTaxExempt: e.target.checked })}
                            className="rounded border-stone-300 text-amber-600 focus:ring-amber-500"
                          />
                          <span>پروژه معاف از مالیات و ارزش افزوده است</span>
                        </label>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                        <div>
                          <label className="text-[10px] font-black text-stone-500 block mb-1">پیش‌پرداخت (٪)</label>
                          <input
                            type="number"
                            step="0.5"
                            value={formData.advancePaymentPercent !== undefined ? formData.advancePaymentPercent : 20}
                            onChange={e => setFormData({ ...formData, advancePaymentPercent: Number(e.target.value) })}
                            className="w-full p-3 bg-[#faf8f4] border border-stone-200 rounded-xl text-xs font-mono font-black text-center"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-black text-stone-500 block mb-1">استهلاک پیش‌پرداخت (٪)</label>
                          <input
                            type="number"
                            step="0.5"
                            value={formData.advanceRetentionPercent !== undefined ? formData.advanceRetentionPercent : 20}
                            onChange={e => setFormData({ ...formData, advanceRetentionPercent: Number(e.target.value) })}
                            className="w-full p-3 bg-[#faf8f4] border border-stone-200 rounded-xl text-xs font-mono font-black text-center"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-black text-stone-500 block mb-1">سپرده حسن انجام کار (٪)</label>
                          <input
                            type="number"
                            step="0.5"
                            value={formData.performanceBondPercent !== undefined ? formData.performanceBondPercent : 10}
                            onChange={e => setFormData({ ...formData, performanceBondPercent: Number(e.target.value), goodPerformanceRetentionPercent: Number(e.target.value) })}
                            className="w-full p-3 bg-[#faf8f4] border border-stone-200 rounded-xl text-xs font-mono font-black text-center"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-black text-stone-500 block mb-1">حق بیمه پیمان (٪)</label>
                          <input
                            type="number"
                            step="0.1"
                            value={formData.insurancePercent !== undefined ? formData.insurancePercent : 5}
                            onChange={e => setFormData({ ...formData, insurancePercent: Number(e.target.value) })}
                            className="w-full p-3 bg-[#faf8f4] border border-stone-200 rounded-xl text-xs font-mono font-black text-center"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-black text-stone-500 block mb-1">ارزش افزوده و مالیات (٪)</label>
                          <input
                            type="number"
                            step="0.5"
                            disabled={!!formData.isTaxExempt}
                            value={formData.isTaxExempt ? 0 : (formData.taxPercent !== undefined ? formData.taxPercent : 10)}
                            onChange={e => setFormData({ ...formData, taxPercent: Number(e.target.value) })}
                            className="w-full p-3 bg-[#faf8f4] border border-stone-200 rounded-xl text-xs font-mono font-black text-center disabled:opacity-50"
                          />
                        </div>
                      </div>

                      {/* Live Deductions Simulation Preview */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                        <div className="p-3 rounded-2xl bg-amber-50/60 border border-amber-200/60">
                          <span className="text-[9px] font-bold text-amber-800 block">مبلغ کل پیش‌پرداخت ({modalFin.advancePct}٪)</span>
                          <span className="text-xs font-mono font-black text-amber-950 mt-0.5 block">{modalFin.advanceAmount.toLocaleString('fa-IR')} {formData.currency || 'تومان'}</span>
                        </div>
                        <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200/60">
                          <span className="text-[9px] font-bold text-stone-500 block">کل سپرده حسن انجام کار ({modalFin.retentionPct}٪)</span>
                          <span className="text-xs font-mono font-black text-stone-800 mt-0.5 block">{modalFin.retentionAmount.toLocaleString('fa-IR')} {formData.currency || 'تومان'}</span>
                        </div>
                        <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200/60">
                          <span className="text-[9px] font-bold text-stone-500 block">کسور بیمه پیمان ({modalFin.insurancePct}٪)</span>
                          <span className="text-xs font-mono font-black text-stone-800 mt-0.5 block">{modalFin.insuranceAmount.toLocaleString('fa-IR')} {formData.currency || 'تومان'}</span>
                        </div>
                        <div className="p-3 rounded-2xl bg-emerald-50/60 border border-emerald-200/60">
                          <span className="text-[9px] font-bold text-emerald-800 block">مالیات و ارزش افزوده ({modalFin.taxPct}٪)</span>
                          <span className="text-xs font-mono font-black text-emerald-950 mt-0.5 block">{modalFin.taxAmount.toLocaleString('fa-IR')} {formData.currency || 'تومان'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">شاخص مبنای تعدیل قرارداد (دوره مبنا)</label>
                        <input placeholder="مثال: سه ماهه چهارم ۱۴۰۲" value={formData.priceIndexPeriod || ''} onChange={e => setFormData({...formData, priceIndexPeriod: e.target.value})} className="w-full p-3 bg-[#faf8f4] border border-stone-200 rounded-xl text-xs font-bold text-stone-900 text-center"/>
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">دوره ارسال صورت‌وضعیت‌ها</label>
                        <select
                          value={formData.billingPeriod || 'ماهانه'}
                          onChange={e => setFormData({ ...formData, billingPeriod: e.target.value })}
                          className="w-full p-3 bg-[#faf8f4] border border-stone-200 rounded-xl text-xs font-bold text-stone-900"
                        >
                          <option value="ماهانه">ماهانه (طبق ماده ۳۷ شرایط عمومی پیمان)</option>
                          <option value="دو ماه یکبار">دو ماه یک‌بار</option>
                          <option value="مایلستونی (مرحله‌ای)">مایلستونی / مرحله‌ای (EPC)</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">وضعیت تعدیل‌پذیری پیمان</label>
                        <select
                          value={formData.adjustmentPeriod || 'مشمول تعدیل طبق بخشنامه'}
                          onChange={e => setFormData({ ...formData, adjustmentPeriod: e.target.value })}
                          className="w-full p-3 bg-[#faf8f4] border border-stone-200 rounded-xl text-xs font-bold text-stone-900"
                        >
                          <option value="مشمول تعدیل طبق بخشنامه">مشمول تعدیل آحادبها (طبق شاخص‌های سازمان برنامه)</option>
                          <option value="فاقد تعدیل (مقطوع)">فاقد تعدیل (قیمت مقطوع)</option>
                          <option value="تعدیل توافقی فرمولی">تعدیل توافقی (طبق فرمول شرایط خصوصی)</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">شرایط پرداخت و نحوه تسویه صورت‌وضعیت‌ها</label>
                        <textarea
                          rows={2}
                          placeholder="شرح مهلت بررسی مشاور و کارفرما و نحوه پرداخت..."
                          value={formData.paymentTerms || ''}
                          onChange={e => setFormData({ ...formData, paymentTerms: e.target.value })}
                          className="w-full p-3 bg-[#faf8f4] border border-stone-200 rounded-2xl text-xs font-bold text-stone-800 resize-none"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-black text-stone-500 block mb-1">شروط ویژه و تعهدات اختصاصی شرایط خصوصی</label>
                        <textarea
                          rows={2}
                          placeholder="جرایم تاخیر، پاداش تسریع، تعهدات تامین مصالح کارفرما..."
                          value={formData.specialConditions || ''}
                          onChange={e => setFormData({ ...formData, specialConditions: e.target.value })}
                          className="w-full p-3 bg-[#faf8f4] border border-stone-200 rounded-2xl text-xs font-bold text-stone-800 resize-none"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 5: STANDARD SEPARATED UNIT-PRICE BOQ (5-A) & PMBOK/CPM WBS SCHEDULE (5-B) WORKBENCH */}
                {activeModalTab === 'wbs_schedule' && (() => {
                  const fullList = (formData.wbsScheduleMapping || []) as CbsMappingItem[];
                  const hierarchy = analyzeWbsHierarchy(fullList);
                  const mainCount = hierarchy.filter(h => h.isMainLevel).length;
                  const subCount = fullList.length - mainCount;
                  const totalW = calculateWbsMainWeightsSum(fullList);
                  const isBalanced = Math.abs(totalW - 100) <= 0.2;
                  const totalMainBudget = calculateWbsMainBudgetSum(fullList);
                  const compoundMult = getCompoundContractCoefficient(formData);
                  const totalWithCoeff = Math.round(totalMainBudget * compoundMult);
                  const contractInit = Number(formData.initialBudget || 0);
                  const critCount = fullList.filter(r => r.isCriticalPath).length;

                  const isLumpSum = formData.contractType === 'LUMP_SUM';
                  const isCostPlus = formData.contractType === 'COST_PLUS';
                  const isUnitPriceContract = formData.contractType === 'فهرست بهایی';
                  const costPlusSummary = isCostPlus ? getCostPlusSummary(formData) : null;

                  // Dedicated Unit-Price BOQ Calculations (from uploadedEstimateItems)
                  const boqItems = uploadedEstimateItems || [];
                  const totalBoqBaseSum = boqItems.reduce(
                    (s, it) => s + Math.round(Number(it.quantity || 0) * Number(it.unitPrice || 0)),
                    0
                  );
                  const totalBoqWithCoeffSum = boqItems.reduce(
                    (s, it) =>
                      s +
                      Math.round(
                        Number(it.quantity || 0) *
                          Number(it.unitPrice || 0) *
                          getEstimateItemMultiplier(it, formData)
                      ),
                    0
                  );
                  const boqNormalCount = boqItems.filter(r => !r.itemType || r.itemType === 'NORMAL').length;
                  const boqStarredCount = boqItems.filter(r => r.itemType === 'STARRED').length;
                  const boqInvoiceCount = boqItems.filter(r => r.itemType === 'INVOICE').length;

                  // Discipline breakdown for Unit-Price BOQ
                  const boqDisciplineStats: Record<DisciplineKey, { count: number; baseSum: number; coeffSum: number }> = {
                    CIVIL: { count: 0, baseSum: 0, coeffSum: 0 },
                    MECHANICAL: { count: 0, baseSum: 0, coeffSum: 0 },
                    ELECTRICAL: { count: 0, baseSum: 0, coeffSum: 0 },
                    ROAD: { count: 0, baseSum: 0, coeffSum: 0 }
                  };
                  boqItems.forEach(it => {
                    const d: DisciplineKey = (it.discipline as DisciplineKey) || 'CIVIL';
                    const b = Math.round(Number(it.quantity || 0) * Number(it.unitPrice || 0));
                    const c = Math.round(b * getEstimateItemMultiplier(it, formData));
                    if (!boqDisciplineStats[d]) boqDisciplineStats[d] = { count: 0, baseSum: 0, coeffSum: 0 };
                    boqDisciplineStats[d].count += 1;
                    boqDisciplineStats[d].baseSum += b;
                    boqDisciplineStats[d].coeffSum += c;
                  });

                  const filteredBoqRows = boqItems
                    .map((item, idx) => ({ item, idx }))
                    .filter(({ item }) => {
                      const d = (item.discipline as DisciplineKey) || 'CIVIL';
                      if (boqDisciplineFilter !== 'ALL' && d !== boqDisciplineFilter) return false;
                      const rType = item.itemType || 'NORMAL';
                      if (estimateTypeFilter !== 'ALL' && rType !== estimateTypeFilter) return false;
                      const q = wbsSearchQuery.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        String(item.code || '').toLowerCase().includes(q) ||
                        String(item.description || '').toLowerCase().includes(q) ||
                        String(item.disciplineTitle || '').toLowerCase().includes(q)
                      );
                    });

                  const BOQ_PAGE_SIZE = 50;
                  const totalBoqPages = Math.max(1, Math.ceil(filteredBoqRows.length / BOQ_PAGE_SIZE));
                  const safeBoqPage = Math.min(Math.max(1, boqPage), totalBoqPages);
                  const paginatedBoqRows = filteredBoqRows.slice((safeBoqPage - 1) * BOQ_PAGE_SIZE, safeBoqPage * BOQ_PAGE_SIZE);

                  const normalCount = fullList.filter(r => !r.itemType || r.itemType === 'NORMAL').length;
                  const starredRows = fullList.filter(r => r.itemType === 'STARRED');
                  const invoiceRows = fullList.filter(r => r.itemType === 'INVOICE');

                  // Aggregate CBS Cost Categories across main levels
                  const cbsCategoryMap: Record<string, { amount: number; weight: number; count: number }> = {};
                  fullList.forEach((r, idx) => {
                    const isMain = hierarchy[idx] ? hierarchy[idx].isMainLevel : true;
                    if (!isMain) return;
                    const cat = inferRowCostCategory(String(r.cbsCode || ''), String(r.description || ''), r.costCategory);
                    if (!cbsCategoryMap[cat]) cbsCategoryMap[cat] = { amount: 0, weight: 0, count: 0 };
                    cbsCategoryMap[cat].amount += Number(r.allocatedAmount || 0);
                    cbsCategoryMap[cat].weight = Number((cbsCategoryMap[cat].weight + Number(r.weightPercent || 0)).toFixed(2));
                    cbsCategoryMap[cat].count += 1;
                  });
                  const cbsCategoriesSummary = Object.entries(cbsCategoryMap).sort((a, b) => b[1].amount - a[1].amount);

                  // Filter WBS rows
                  const filteredRows = fullList
                    .map((row, idx) => ({ row, idx, h: hierarchy[idx] }))
                    .filter(({ row, h }) => {
                      const isMain = h ? h.isMainLevel : true;
                      if (wbsLevelFilter === 'MAIN' && !isMain) return false;
                      if (wbsLevelFilter === 'SUB' && isMain) return false;

                      const rType = row.itemType || 'NORMAL';
                      if (estimateTypeFilter !== 'ALL' && rType !== estimateTypeFilter) return false;

                      const q = wbsSearchQuery.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        String(row.cbsCode || '').toLowerCase().includes(q) ||
                        String(row.description || '').toLowerCase().includes(q) ||
                        String(row.costCategory || '').toLowerCase().includes(q) ||
                        String(row.predecessorCodes || '').toLowerCase().includes(q)
                      );
                    });

                  // Pagination (50 rows per page for zero lag)
                  const WBS_PAGE_SIZE = 50;
                  const totalWbsPages = Math.max(1, Math.ceil(filteredRows.length / WBS_PAGE_SIZE));
                  const safeWbsPage = Math.min(Math.max(1, wbsPage), totalWbsPages);
                  const paginatedRows = filteredRows.slice((safeWbsPage - 1) * WBS_PAGE_SIZE, safeWbsPage * WBS_PAGE_SIZE);

                  // Calculate BOQ-to-WBS Mapping Coverage for Step 2 & Step 4
                  const allMappedBoqCodesSet = new Set(
                    fullList.flatMap(w => (w.mappedBoqCodes || []).map(c => String(c).trim()))
                  );
                  const mappedBoqItemsCount = boqItems.filter(it =>
                    allMappedBoqCodesSet.has(String(it.code).trim())
                  ).length;
                  const boqCoveragePct =
                    boqItems.length > 0 ? Math.round((mappedBoqItemsCount / boqItems.length) * 100) : 100;

                  const selectWizardStep = (step: 1 | 2 | 3 | 4) => {
                    setUnitPriceWizardStep(step);
                    if (isUnitPriceContract) {
                      if (step === 1) {
                        setUnifiedViewMode('BOQ_CBS');
                      } else if (step === 2 || step === 3) {
                        setUnifiedViewMode('WBS_GANTT');
                      } else {
                        setUnifiedViewMode('ALL');
                      }
                    } else {
                      if (step === 1 || step === 2) {
                        setUnifiedViewMode('BOQ_CBS');
                      } else if (step === 3) {
                        setUnifiedViewMode('WBS_GANTT');
                      } else {
                        setUnifiedViewMode('ALL');
                      }
                    }
                  };

                  const wizardStepsMeta = isUnitPriceContract
                    ? [
                        {
                          step: 1 as const,
                          title: 'گام ۱: ورود برآورد فهرست‌بها (BOQ)',
                          subtitle: 'مقادیر، بهای واحد، ستاره‌دار و فاکتوری',
                          badge:
                            boqItems.length > 0
                              ? `✓ ${boqItems.length.toLocaleString('fa-IR')} ردیف ثبت شد`
                              : 'در انتظار ورود برآورد',
                          isDone: boqItems.length > 0,
                          inputWhat:
                            'فایل اکسل برآورد پیمان (تک‌شیتی یا چندشیتی به تفکیک دفترچه‌های ابنیه، مکانیک، برق و راه) را بارگذاری کنید یا ردیف‌های فهرست‌بها، ستاره‌دار ⭐ و فاکتوری 🧾 را وارد نمایید.',
                          calcWhat:
                            'سیستم ضریب موثر هر دفترچه/ردیف را اعمال کرده، «جمع کل برآورد پایه» و «جمع کل با ضرایب پیمان» را محاسبه می‌کند و ردیف‌ها را مستقیماً با بخش برآورد دفتر فنی همگام می‌سازد.'
                        },
                        {
                          step: 2 as const,
                          title: 'گام ۲: ساخت ساختار شکست (WBS) و نگاشت',
                          subtitle: 'فازهای کارگاهی سیویل/مکانیک/برق یا فصول',
                          badge:
                            fullList.length > 0
                              ? `✓ ${fullList.length.toLocaleString('fa-IR')} بسته کاری (پوشش ${boqCoveragePct.toLocaleString('fa-IR')}٪)`
                              : 'انتخاب الگوی WBS',
                          isDone: fullList.length > 0,
                          inputWhat:
                            'الگوی ساختار شکست پروژه را انتخاب کنید: ۱) WBS اجرایی کارگاهی (سیویل: خاکبرداری، بتن مگر، قالب‌بندی، آرماتوربندی، بتن‌ریزی | مکانیکال | الکتریکال) یا ۲) WBS بر اساس فصول فهرست‌بها، و با دکمه «🔗» آیتم‌های مرتبط با هر فعالیت را بررسی کنید.',
                          calcWhat:
                            'سیستم آیتم‌های برآورد گام ۱ را به بسته‌های کاری متصل کرده، «بودجه تخصیصی پایه (BAC)» و «وزن مالی (ریالی ٪)» هر فعالیت را از جمع آیتم‌های متصل محاسبه و به ۱۰۰٪ تراز می‌کند.'
                        },
                        {
                          step: 3 as const,
                          title: 'گام ۳: زمان‌بندی و محاسبه شبکه CPM',
                          subtitle: 'پیش‌نیازها (FS/SS)، شناوری کل و مسیر بحرانی',
                          badge:
                            fullList.length > 0 && critCount > 0
                              ? `✓ ${critCount.toLocaleString('fa-IR')} فعالیت بحرانی (TF=0)`
                              : 'تنظیم پیش‌نیاز و CPM',
                          isDone: fullList.length > 0 && critCount > 0,
                          inputWhat:
                            'برای هر بسته کاری، «کدهای پیش‌نیاز» (مانند 01.02FS یا 01.04SS+5d)، «مدت زمان (روز)» و «وزن فیزیکی/زمانی (٪)» را بررسی یا ویرایش کنید و دکمه «اجرای محاسبات شبکه CPM» را بزنید.',
                          calcWhat:
                            'موتور CPM محاسبات رو به جلو و رو به عقب (Forward & Backward Pass) را اجرا کرده و تاریخ‌های زودترین (ES/EF)، دیرترین (LS/LF)، شناوری کل (Total Float) و فعالیت‌های مسیر بحرانی (TF=0) را استخراج می‌کند.'
                        },
                        {
                          step: 4 as const,
                          title: 'گام ۴: کنترل نهایی سلامت و گانت‌چارت',
                          subtitle: 'چک‌لیست ۴گانه، گانت و انتشار به کنترل پروژه',
                          badge:
                            boqItems.length > 0 && fullList.length > 0 && isBalanced
                              ? '✓ آماده بهره‌برداری'
                              : 'کنترل و تثبیت نهایی',
                          isDone: boqItems.length > 0 && fullList.length > 0 && isBalanced,
                          inputWhat:
                            'چک‌لیست ۴گانه صحت‌سنجی مهندسی (تطابق بودجه، پوشش آیتم‌های BOQ، تراز ۱۰۰٪ اوزان بدون شمارش مضاعف، و مسیر بحرانی گانت) را بررسی و تأیید نهایی نمایید.',
                          calcWhat:
                            'سیستم صرفاً بسته‌های کاری اجرایی (Leaf Nodes) را به ماژول برنامه‌ریزی و کنترل پروژه (EVM) منتقل می‌کند تا جمع اوزان دقیقاً ۱۰۰٪ بماند و ارتباط زنده با ریزمتره‌های دفتر فنی برقرار گردد.'
                        }
                      ]
                    : [
                        {
                          step: 1 as const,
                          title: 'گام ۱: تعریف ساختار شکست و مراکز هزینه (WBS / CBS)',
                          subtitle: 'سطوح اصلی، بسته‌های کاری فرعی و رشته',
                          badge:
                            fullList.length > 0
                              ? `✓ ${fullList.length.toLocaleString('fa-IR')} ردیف (${subCount.toLocaleString('fa-IR')} بسته کاری)`
                              : 'انتخاب الگوی ساختار شکست',
                          isDone: fullList.length > 0,
                          inputWhat:
                            'الگوی اولیه ساختار شکست را انتخاب کنید: ۱) الگوی اجرایی کارگاهی (سیویل / مکانیکال / الکتریکال)، ۲) الگوی استاندارد مراکز هزینه (CBS / مراحل پرداخت)، یا ۳) بارگذاری فایل اکسل / تعریف دستی کدهای درختی (01 و 01.01) و شرح فعالیت‌ها.',
                          calcWhat:
                            'سیستم به صورت خودکار ساختار درختی سطوح اصلی خلاصه (Summary Tasks) و بسته‌های کاری اجرایی (Leaf Nodes) را تشخیص داده و تفکیک مراکز هزینه (ابنیه، سازه، مکانیک، برق و تجهیزات) را سازمان‌دهی می‌کند.'
                        },
                        {
                          step: 2 as const,
                          title: 'گام ۲: بودجه‌بندی بسته‌های کاری (BAC) و تراز اوزان (۱۰۰٪)',
                          subtitle: isLumpSum
                            ? 'مبالغ مقطوع، شرط Milestone و اوزان'
                            : isCostPlus
                              ? 'هزینه مستقیم هدف، ضریب مدیریت و اوزان'
                              : 'مبلغ مصوب ردیف (BAC)، تجمیع والد و تراز ۱۰۰٪ اوزان',
                          badge:
                            totalMainBudget > 0 && isBalanced
                              ? `✓ تراز ${totalW.toLocaleString('fa-IR')}٪`
                              : 'ورود مبالغ و تراز اوزان',
                          isDone: totalMainBudget > 0 && isBalanced,
                          inputWhat: isLumpSum
                            ? 'برای هر بسته کاری، شرط آزادسازی پرداخت (Milestone) و مبلغ مقطوع یا درصد وزنی آن را وارد نمایید.'
                            : isCostPlus
                              ? 'برای هر بسته کاری، هزینه مستقیم هدف (Target Cost) و درصد حق‌الزحمه مدیریت پیمان را وارد نمایید.'
                              : 'برای هر بسته کاری اجرایی (Leaf Node)، «مبلغ مصوب ردیف (BAC)» یا «ضریب وزنی (٪)» را وارد نمایید یا سقف بودجه پیمان را بین بسته‌های کاری توزیع کنید.',
                          calcWhat:
                            'سیستم مبالغ و اوزان بسته‌های کاری فرعی را به صورت خودکار و قفل‌شده در سطوح اصلی تجمیع (Roll-up) کرده، «وزن مالی (ریالی ٪)» و «وزن فیزیکی (٪)» هر ردیف را به ۱۰۰٪ تراز می‌کند و با درخت CBS دفتر فنی همگام می‌سازد.'
                        },
                        {
                          step: 3 as const,
                          title: 'گام ۳: زمان‌بندی و محاسبه شبکه مسیر بحرانی (CPM)',
                          subtitle: 'پیش‌نیازها (FS/SS)، شناوری کل و مسیر بحرانی',
                          badge:
                            fullList.length > 0 && critCount > 0
                              ? `✓ ${critCount.toLocaleString('fa-IR')} فعالیت بحرانی (TF=0)`
                              : 'تنظیم پیش‌نیاز و CPM',
                          isDone: fullList.length > 0 && critCount > 0,
                          inputWhat:
                            'برای هر بسته کاری اجرایی، «کدهای پیش‌نیاز» (مانند 01FS یا 01.02SS+5d)، «مدت زمان (روز)» و تاریخ‌های مبنا را تنظیم کرده و دکمه «اجرای محاسبات شبکه CPM» را بزنید.',
                          calcWhat:
                            'موتور CPM محاسبات رو به جلو و رو به عقب (Forward & Backward Pass) را اجرا کرده و تاریخ‌های زودترین (ES/EF)، دیرترین (LS/LF)، شناوری کل (Total Float) و فعالیت‌های مسیر بحرانی (TF=0) را استخراج می‌کند.'
                        },
                        {
                          step: 4 as const,
                          title: 'گام ۴: کنترل نهایی سلامت و گانت‌چارت',
                          subtitle: 'چک‌لیست ۴گانه، گانت و انتشار به دفتر فنی و کنترل پروژه',
                          badge:
                            fullList.length > 0 && isBalanced
                              ? '✓ آماده بهره‌برداری'
                              : 'کنترل و تثبیت نهایی',
                          isDone: fullList.length > 0 && isBalanced,
                          inputWhat:
                            'چک‌لیست ۴گانه سلامت مهندسی (ساختار درختی WBS/CBS، تطابق مبالغ با سقف پیمان، تراز ۱۰۰٪ اوزان بدون جمع مضاعف، و شبکه مسیر بحرانی گانت) را بررسی و تأیید نهایی نمایید.',
                          calcWhat:
                            'سیستم صرفاً بسته‌های کاری اجرایی (Leaf Nodes) را به ماژول برنامه‌ریزی و کنترل پروژه (EVM) منتقل کرده و ساختار درختی CBS را مستقیماً به «ساختار شکست هزینه و صورت‌وضعیت‌های درصدی CBS در دفتر فنی» متصل می‌نماید.'
                        }
                      ];

                  const activeStepInfo =
                    wizardStepsMeta.find(s => s.step === unitPriceWizardStep) || wizardStepsMeta[0];

                  return (
                    <div className="space-y-5 animate-fadeIn text-right" dir="rtl">
                      {/* 1. Clean Top Header Bar */}
                      <div className="bg-white dark:bg-stone-900 p-4 sm:p-5 rounded-3xl border border-stone-200/80 dark:border-stone-700 shadow-sm flex flex-col gap-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h4 className="text-sm font-black text-stone-900 dark:text-white flex items-center gap-2">
                              <FolderKanban size={19} className="text-amber-600 dark:text-amber-400 shrink-0"/>
                              <span>
                                {isUnitPriceContract
                                  ? '۵. فرآیند گام‌به‌گام برآورد فهرست‌بها (BOQ)، ساختار شکست کارگاهی (WBS) و شبکه زمان‌بندی (CPM)'
                                  : isLumpSum
                                    ? '۵. فرآیند گام‌به‌گام ساختار شکست مقطوع (WBS)، مراحل پرداخت (Milestones) و زمان‌بندی CPM'
                                    : isCostPlus
                                      ? '۵. فرآیند گام‌به‌گام ساختار شکست هزینه‌های هدف (Target Cost CBS)، ضریب مدیریت و زمان‌بندی CPM'
                                      : '۵. فرآیند گام‌به‌گام ساختار شکست یکپارچه (WBS / CBS)، اوزان بودجه و شبکه زمان‌بندی (CPM)'}
                              </span>
                            </h4>
                            <p className="text-[11px] text-stone-500 dark:text-stone-400 font-bold mt-1 leading-relaxed">
                              {isUnitPriceContract
                                ? 'برای جلوگیری از هرگونه خطا یا سردرگمی، اطلاعات برآورد و زمان‌بندی در ۴ گام استاندارد مهندسی از ورود ردیف‌های فهرست‌بها تا استخراج مسیر بحرانی (CPM) هدایت و محاسبه می‌شود.'
                                : 'اطلاعات ساختار شکست، برآورد مبالغ، اوزان مالی/فیزیکی و برنامه زمان‌بندی در ۴ گام استاندارد مهندسی از تعریف درختواره WBS/CBS تا استخراج مسیر بحرانی (CPM) هدایت و محاسبه می‌شود.'}
                            </p>
                          </div>

                          {/* Contextual Primary Actions in Top Right */}
                          <div className="flex flex-wrap items-center gap-2">
                            {isUnitPriceContract && unitPriceWizardStep === 1 ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => boqFileInputRef.current?.click()}
                                  disabled={isUploadingEstimate}
                                  className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                                >
                                  {isUploadingEstimate ? <Loader2 size={15} className="animate-spin"/> : <Upload size={15}/>}
                                  <span>بارگذاری اکسل برآورد فهرست‌بها (BOQ)</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => exportUnitPriceBoqToExcel(uploadedEstimateItems, formData, true)}
                                  className="px-3 py-2 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 text-stone-700 dark:text-stone-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                                >
                                  <Download size={14}/>
                                  <span>دانلود قالب استاندارد برآورد (BOQ)</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={handleAddManualEstimateItem}
                                  className="px-3 py-2 bg-stone-900 dark:bg-stone-700 hover:bg-stone-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                                >
                                  <Plus size={14}/>
                                  <span>افزودن ردیف فهرست‌بها</span>
                                </button>

                                {boqItems.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => exportUnitPriceBoqToExcel(uploadedEstimateItems, formData, false)}
                                    className="px-3 py-2 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                                  >
                                    <FileSpreadsheet size={14}/>
                                    <span>خروجی اکسل برآورد (چند شیتی)</span>
                                  </button>
                                )}
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => wbsFileInputRef.current?.click()}
                                  disabled={isUploading}
                                  className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                                >
                                  {isUploading ? <Loader2 size={15} className="animate-spin"/> : <Upload size={15}/>}
                                  <span>بارگذاری اکسل ساختار شکست (WBS/CPM)</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => exportStandardWbsScheduleToExcel(fullList, formData, true)}
                                  className="px-3 py-2 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 text-stone-700 dark:text-stone-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                                >
                                  <Download size={14}/>
                                  <span>دانلود قالب استاندارد (WBS/CPM)</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={handleAddWbsRow}
                                  className="px-3 py-2 bg-stone-900 dark:bg-stone-700 hover:bg-stone-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                                >
                                  <Plus size={14}/>
                                  <span>افزودن بسته کاری (WBS)</span>
                                </button>

                                {!isUnitPriceContract && (
                                  <button
                                    type="button"
                                    onClick={handleLoadDefaultCBS}
                                    className="px-3 py-2 bg-amber-50 dark:bg-stone-800 hover:bg-amber-100 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-stone-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                                  >
                                    <Sparkles size={14}/>
                                    <span>{isLumpSum ? 'ساخت مراحل پرداخت نمونه (Milestones)' : 'ساخت ساختار شکست نمونه'}</span>
                                  </button>
                                )}

                                {fullList.length > 0 && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleRunCpmCalculation(true)}
                                      className="px-3 py-2 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer"
                                    >
                                      <RefreshCw size={14}/>
                                      <span>محاسبه شبکه و مسیر بحرانی (CPM)</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => exportStandardWbsScheduleToExcel(fullList, formData, false)}
                                      className="px-3 py-2 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
                                    >
                                      <FileSpreadsheet size={14}/>
                                      <span>خروجی اکسل WBS/CPM</span>
                                    </button>
                                  </>
                                )}
                              </>
                            )}
                            <input type="file" ref={boqFileInputRef} onChange={handleUploadUnitPriceBoqExcel} className="hidden" accept=".xlsx, .xls"/>
                            <input type="file" ref={wbsFileInputRef} onChange={handleUploadWbsScheduleExcel} className="hidden" accept=".xlsx, .xls"/>
                          </div>
                        </div>

                        {/* =========================================================================
                            4-STEP GUIDED WIZARD STEPPER FOR ALL CONTRACTS (فهرست‌بهایی و ساختار شکست)
                           ========================================================================= */}
                        <div className="space-y-3 pt-3 border-t border-stone-100 dark:border-stone-800">
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                            {wizardStepsMeta.map(st => {
                              const isActive = unitPriceWizardStep === st.step;
                              return (
                                <button
                                  key={st.step}
                                  type="button"
                                  onClick={() => selectWizardStep(st.step)}
                                  className={`p-3 rounded-2xl border text-right transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                                    isActive
                                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-md ring-2 ring-indigo-300 dark:ring-indigo-800'
                                      : st.isDone
                                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70 text-stone-800 dark:text-stone-200 hover:bg-emerald-100/70'
                                        : 'bg-stone-50 dark:bg-stone-800/70 border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className={`text-xs font-black ${isActive ? 'text-white' : 'text-stone-900 dark:text-white'}`}>
                                      {st.title}
                                    </span>
                                    <span
                                      className={`w-6 h-6 rounded-full text-[11px] font-mono font-black flex items-center justify-center shrink-0 ${
                                        isActive
                                          ? 'bg-white text-indigo-700'
                                          : st.isDone
                                            ? 'bg-emerald-600 text-white'
                                            : 'bg-stone-200 dark:bg-stone-700 text-stone-700 dark:text-stone-300'
                                      }`}
                                    >
                                      {st.isDone && !isActive ? '✓' : st.step.toLocaleString('fa-IR')}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-1 text-[10px]">
                                    <span className={isActive ? 'text-indigo-100 font-bold' : 'text-stone-500 dark:text-stone-400 font-bold'}>
                                      {st.subtitle}
                                    </span>
                                    <span
                                      className={`px-2 py-0.5 rounded-md font-black ${
                                        isActive
                                          ? 'bg-indigo-800 text-amber-300'
                                          : st.isDone
                                            ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300'
                                            : 'bg-stone-200/70 dark:bg-stone-700 text-stone-600 dark:text-stone-300'
                                      }`}
                                    >
                                      {st.badge}
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>

                          {/* Step Guidance Box: What to Enter vs What System Calculates */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-indigo-50/50 dark:bg-indigo-950/25 p-3.5 rounded-2xl border border-indigo-200/70 dark:border-indigo-800/50">
                            <div className="flex items-start gap-2.5">
                              <span className="px-2 py-1 rounded-lg bg-indigo-600 text-white text-[10px] font-black shrink-0 mt-0.5">
                                ۱. اقدام شما در گام {unitPriceWizardStep.toLocaleString('fa-IR')}
                              </span>
                              <p className="text-[11px] font-bold text-stone-700 dark:text-stone-200 leading-relaxed">
                                {activeStepInfo.inputWhat}
                              </p>
                            </div>
                            <div className="flex items-start gap-2.5 md:border-r md:border-indigo-200/60 dark:md:border-indigo-800/60 md:pr-3">
                              <span className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-black shrink-0 mt-0.5">
                                ۲. محاسبه خودکار سیستم
                              </span>
                              <p className="text-[11px] font-bold text-stone-700 dark:text-stone-200 leading-relaxed">
                                {activeStepInfo.calcWhat}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>

                      {(wbsUploadSuccessMsg || estimateUploadSuccessMsg || cbsUploadSuccessMsg) && (
                        <div className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 p-3.5 rounded-2xl border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between gap-2 text-xs font-bold animate-fadeIn">
                          <div className="flex items-center gap-2">
                            <CheckCircle size={17} className="shrink-0" />
                            <span>{wbsUploadSuccessMsg || estimateUploadSuccessMsg || cbsUploadSuccessMsg}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setWbsUploadSuccessMsg(null);
                              setEstimateUploadSuccessMsg(null);
                              setCbsUploadSuccessMsg(null);
                            }}
                            className="text-emerald-600 hover:text-emerald-900 px-2 font-black cursor-pointer"
                          >
                            ✕
                          </button>
                        </div>
                      )}

                      {/* =====================================================================
                          STEP 1 FOR UNIT-PRICE CONTRACTS: DEDICATED MULTI-DISCIPLINE BOQ TABLE
                         ===================================================================== */}
                      {isUnitPriceContract && unitPriceWizardStep === 1 ? (
                        <div className="space-y-4">
                          {/* BOQ 3-Card Summary Strip */}
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            {/* Card 1: Base vs Coefficient Financial Summary */}
                            <div className="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-stone-200/80 dark:border-stone-700 shadow-sm flex flex-col justify-between gap-2">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-bold text-stone-500">جمع کل برآورد فهرست‌بها (پایه و با ضریب)</span>
                                <span className="text-[10px] font-mono font-bold text-amber-700 dark:text-amber-400">
                                  ضریب عمومی: {compoundMult}
                                </span>
                              </div>
                              <div className="flex items-baseline justify-between gap-2 flex-wrap">
                                <span className="text-sm font-mono font-black text-stone-900 dark:text-white">
                                  پایه: {totalBoqBaseSum.toLocaleString('fa-IR')} <span className="text-[10px] font-sans text-stone-500">{formData.currency || 'تومان'}</span>
                                </span>
                                <span className="text-xs font-mono font-black text-emerald-700 dark:text-emerald-400">
                                  با ضرایب دفترچه‌ها: {totalBoqWithCoeffSum.toLocaleString('fa-IR')}
                                </span>
                              </div>
                              <div className="flex items-center gap-3 pt-1 border-t border-stone-100 dark:border-stone-800 text-[10px] font-black flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => handleApplyEstimateToInitialBudget(false)}
                                  className="text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                                >
                                  ثبت جمع پایه در بودجه مصوب (BAC)
                                </button>
                                <span className="text-stone-300">·</span>
                                <button
                                  type="button"
                                  onClick={() => handleApplyEstimateToInitialBudget(true)}
                                  className="text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                                >
                                  ثبت جمع با ضریب در مبلغ اولیه پیمان
                                </button>
                              </div>
                            </div>

                            {/* Card 2: Multi-Discipline Composition */}
                            <div className="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-stone-200/80 dark:border-stone-700 shadow-sm flex flex-col justify-between gap-2">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-bold text-stone-500">تفکیک ردیف‌های برآورد دفتر فنی</span>
                                <span className="text-[10px] font-black text-emerald-600">
                                  ✓ همگام با بخش برآورد پیمان دفتر فنی
                                </span>
                              </div>
                              <div className="text-xs font-black text-stone-900 dark:text-white">
                                مجموع {boqItems.length.toLocaleString('fa-IR')} ردیف فهرست‌بها
                              </div>
                              <div className="pt-1 border-t border-stone-100 dark:border-stone-800 text-[10px] font-bold text-stone-500 flex items-center gap-2 flex-wrap">
                                <span>پایه: {boqNormalCount.toLocaleString('fa-IR')}</span>
                                <span>·</span>
                                <span className="text-amber-700 dark:text-amber-400">ستاره‌دار ⭐: {boqStarredCount.toLocaleString('fa-IR')}</span>
                                <span>·</span>
                                <span className="text-blue-700 dark:text-blue-400">فاکتوری 🧾: {boqInvoiceCount.toLocaleString('fa-IR')}</span>
                              </div>
                            </div>

                            {/* Card 3: Dual-Mode Operational & Chapter WBS Generator */}
                            <div className="bg-indigo-50/60 dark:bg-indigo-950/30 p-4 rounded-2xl border border-indigo-200/80 dark:border-indigo-800/70 shadow-sm flex flex-col justify-between gap-2">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-black text-indigo-900 dark:text-indigo-200">
                                  تولید هوشمند ساختار شکست کار (WBS اجرایی کارگاهی)
                                </span>
                                <span className="text-[10px] font-mono font-bold text-indigo-700 dark:text-indigo-300">
                                  {fullList.length.toLocaleString('fa-IR')} بسته کاری
                                </span>
                              </div>
                              <p className="text-[10px] text-indigo-800/90 dark:text-indigo-300 font-bold leading-relaxed">
                                آیتم‌های فهرست‌بها، ستاره‌دار ⭐ و فاکتوری 🧾 را به فازهای اجرایی کارگاهی (سیویل: خاکبرداری، بتن مگر، آرماتوربندی، بتن‌ریزی | مکانیکال | الکتریکال) تخصیص دهید.
                              </p>
                              <div className="grid grid-cols-2 gap-1.5">
                                <button
                                  type="button"
                                  onClick={handleGenerateOperationalWbsFromBoq}
                                  className="py-1.5 px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-black flex items-center justify-center gap-1 transition-all cursor-pointer"
                                >
                                  <Sparkles size={12}/>
                                  <span>WBS اجرایی (سیویل/مکانیک/برق)</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={handleGenerateStandardWbsFromBoq}
                                  className="py-1.5 px-2.5 bg-white dark:bg-stone-900 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700 rounded-xl text-[10px] font-black flex items-center justify-center gap-1 transition-all cursor-pointer"
                                >
                                  <Layers size={12}/>
                                  <span>WBS بر اساس فصول</span>
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Discipline Filter Tabs & Search Bar */}
                          <div className="bg-stone-50 dark:bg-stone-800/70 p-3 rounded-2xl border border-stone-200/80 dark:border-stone-700 flex flex-col gap-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {([
                                  { key: 'ALL', label: `همه دفترچه‌ها (${boqItems.length.toLocaleString('fa-IR')})` },
                                  { key: 'CIVIL', label: `ابنیه و سیویل (${boqDisciplineStats.CIVIL.count.toLocaleString('fa-IR')})` },
                                  { key: 'MECHANICAL', label: `تاسیسات مکانیکی (${boqDisciplineStats.MECHANICAL.count.toLocaleString('fa-IR')})` },
                                  { key: 'ELECTRICAL', label: `تاسیسات برقی (${boqDisciplineStats.ELECTRICAL.count.toLocaleString('fa-IR')})` },
                                  { key: 'ROAD', label: `راه و محوطه (${boqDisciplineStats.ROAD.count.toLocaleString('fa-IR')})` }
                                ] as const).map(tab => (
                                  <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => {
                                      setBoqDisciplineFilter(tab.key);
                                      setBoqPage(1);
                                    }}
                                    className={`px-3 py-1.5 rounded-xl text-[11px] font-black transition-all cursor-pointer ${
                                      boqDisciplineFilter === tab.key
                                        ? 'bg-amber-500 text-stone-950 shadow-xs'
                                        : 'bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-700 hover:bg-stone-100'
                                    }`}
                                  >
                                    {tab.label}
                                  </button>
                                ))}
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                <div className="relative">
                                  <Search size={14} className="absolute right-2.5 top-2.5 text-stone-400" />
                                  <input
                                    type="text"
                                    placeholder="جستجوی کد ۶ رقمی یا شرح آیتم..."
                                    value={wbsSearchQuery}
                                    onChange={e => {
                                      setWbsSearchQuery(e.target.value);
                                      setBoqPage(1);
                                    }}
                                    className="pr-8 pl-3 py-1.5 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-bold outline-none focus:border-amber-500 w-56"
                                  />
                                </div>

                                <select
                                  value={estimateTypeFilter}
                                  onChange={e => {
                                    setEstimateTypeFilter(e.target.value as any);
                                    setBoqPage(1);
                                  }}
                                  className="px-3 py-1.5 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-bold text-stone-700 dark:text-stone-200"
                                >
                                  <option value="ALL">همه انواع ردیف</option>
                                  <option value="NORMAL">پایه فهرست‌بها ({boqNormalCount.toLocaleString('fa-IR')})</option>
                                  <option value="STARRED">ستاره‌دار ⭐ ({boqStarredCount.toLocaleString('fa-IR')})</option>
                                  <option value="INVOICE">فاکتوری 🧾 ({boqInvoiceCount.toLocaleString('fa-IR')})</option>
                                </select>
                              </div>
                            </div>
                          </div>

                          {/* Multi-Discipline Unit-Price BOQ Table */}
                          {boqItems.length === 0 ? (
                            <div className="bg-white dark:bg-stone-900 border border-dashed border-stone-300 dark:border-stone-700 rounded-3xl p-8 text-center space-y-3">
                              <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center mx-auto">
                                <FileSpreadsheet size={24} />
                              </div>
                              <h5 className="text-sm font-black text-stone-900 dark:text-white">
                                هنوز ردیفی در جدول برآورد مقادیر و بهای واحد (BOQ) ثبت نشده است
                              </h5>
                              <p className="text-xs text-stone-500 dark:text-stone-400 font-bold max-w-xl mx-auto leading-relaxed">
                                فایل اکسل برآورد پیمان (تک‌شیتی یا چندشیتی به تفکیک ابنیه، مکانیک و برق) را بارگذاری کنید، یا از بخش ۶ ردیف‌های فهرست‌بها را منتقل نمایید.
                              </p>
                              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => boqFileInputRef.current?.click()}
                                  className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Upload size={14}/>
                                  <span>بارگذاری فایل اکسل برآورد فهرست‌بها</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => exportUnitPriceBoqToExcel([], formData, true)}
                                  className="px-4 py-2 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 text-stone-700 dark:text-stone-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Download size={14}/>
                                  <span>دانلود قالب نمونه چندرشته‌ای (اکسل)</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="border border-stone-200 dark:border-stone-700 rounded-2xl overflow-x-auto overflow-y-auto max-h-[440px] bg-white dark:bg-stone-900 shadow-sm custom-scrollbar">
                                <table className="w-full min-w-[1080px] text-right text-xs">
                                  <thead className="bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 font-black sticky top-0 border-b border-stone-200 dark:border-stone-700 z-10 text-[11px]">
                                    <tr>
                                      <th className="p-2.5 w-10 text-center">#</th>
                                      <th className="p-2.5 w-32 text-center">دفترچه / رشته</th>
                                      <th className="p-2.5 w-28 text-center font-mono">کد ردیف (۶ رقمی)</th>
                                      <th className="p-2.5 w-20 text-center">فصل</th>
                                      <th className="p-2.5 min-w-[220px]">شرح ردیف فهرست‌بها</th>
                                      <th className="p-2.5 w-28 text-center">نوع ردیف</th>
                                      <th className="p-2.5 w-24 text-center">ضریب موثر</th>
                                      <th className="p-2.5 w-20 text-center">واحد</th>
                                      <th className="p-2.5 w-24 text-center">مقدار برآورد</th>
                                      <th className="p-2.5 w-28 text-center">بهای واحد پایه</th>
                                      <th className="p-2.5 w-32 text-center">مبلغ کل پایه</th>
                                      <th className="p-2.5 w-32 text-center">مبلغ کل با ضریب</th>
                                      <th className="p-2.5 w-20 text-center">سهم مالی</th>
                                      <th className="p-2.5 w-10 text-center">حذف</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800 font-bold text-stone-700 dark:text-stone-300">
                                    {paginatedBoqRows.map(({ item, idx }) => {
                                      const disc: DisciplineKey = (item.discipline as DisciplineKey) || 'CIVIL';
                                      const chCode = detectChapterCodeFromItemCode(item.code || '');
                                      const rType = item.itemType || 'NORMAL';
                                      const effMult = getEstimateItemMultiplier(item, formData);
                                      const baseAmt = Math.round(Number(item.quantity || 0) * Number(item.unitPrice || 0));
                                      const coeffAmt = Math.round(baseAmt * effMult);
                                      const finShare = totalBoqWithCoeffSum > 0
                                        ? Number(((coeffAmt / totalBoqWithCoeffSum) * 100).toFixed(2))
                                        : 0;

                                      return (
                                        <tr key={item.id || idx} className="hover:bg-amber-50/25 dark:hover:bg-stone-800/50 transition-colors">
                                          <td className="p-2 text-center text-stone-400 text-[11px] font-mono">{idx + 1}</td>
                                          <td className="p-2">
                                            <select
                                              value={disc}
                                              onChange={e => handleUpdateEstimateItem(idx, 'discipline', e.target.value)}
                                              className="w-full px-2 py-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg text-[10px] font-black text-stone-800 dark:text-stone-200"
                                            >
                                              <option value="CIVIL">ابنیه و سیویل</option>
                                              <option value="MECHANICAL">تاسیسات مکانیکی</option>
                                              <option value="ELECTRICAL">تاسیسات برقی</option>
                                              <option value="ROAD">راه و باند</option>
                                            </select>
                                          </td>
                                          <td className="p-2">
                                            <input
                                              type="text"
                                              value={item.code || ''}
                                              onChange={e => handleUpdateEstimateItem(idx, 'code', e.target.value)}
                                              className="w-full px-2 py-1.5 bg-amber-50/70 dark:bg-stone-800 border border-amber-300 dark:border-amber-700 rounded-lg font-mono font-black text-center text-xs text-amber-950 dark:text-amber-300"
                                            />
                                          </td>
                                          <td className="p-2 text-center">
                                            <span className="px-2 py-0.5 bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 rounded-md text-[10px] font-mono font-black">
                                              فصل {chCode}
                                            </span>
                                          </td>
                                          <td className="p-2">
                                            <input
                                              type="text"
                                              value={item.description || ''}
                                              onChange={e => handleUpdateEstimateItem(idx, 'description', e.target.value)}
                                              className="w-full px-2.5 py-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg font-bold text-stone-900 dark:text-white text-xs"
                                            />
                                          </td>
                                          <td className="p-2">
                                            <select
                                              value={rType}
                                              onChange={e => handleUpdateEstimateItem(idx, 'itemType', e.target.value)}
                                              className={`w-full px-2 py-1.5 rounded-lg text-[10px] font-black border ${
                                                rType === 'STARRED'
                                                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                                                  : rType === 'INVOICE'
                                                    ? 'bg-blue-100 text-blue-900 border-blue-300'
                                                    : 'bg-stone-50 dark:bg-stone-800 text-stone-700 dark:text-stone-200 border-stone-200 dark:border-stone-700'
                                              }`}
                                            >
                                              <option value="NORMAL">پایه فهرست‌بها</option>
                                              <option value="STARRED">ستاره‌دار ⭐</option>
                                              <option value="INVOICE">فاکتوری 🧾</option>
                                            </select>
                                          </td>
                                          <td className="p-2">
                                            {rType === 'STARRED' || rType === 'INVOICE' ? (
                                              <input
                                                type="number"
                                                step="0.01"
                                                title="ضریب مستقل ردیف ستاره‌دار یا فاکتوری"
                                                value={item.independentCoefficient ?? effMult}
                                                onChange={e => handleUpdateEstimateItem(idx, 'independentCoefficient', Number(e.target.value))}
                                                className="w-full px-2 py-1.5 bg-amber-50 dark:bg-stone-800 border border-amber-300 rounded-lg font-mono font-black text-center text-xs text-amber-900 dark:text-amber-300"
                                              />
                                            ) : (
                                              <div className="text-center font-mono text-[11px] font-black text-stone-600 dark:text-stone-400">
                                                {effMult}
                                              </div>
                                            )}
                                          </td>
                                          <td className="p-2">
                                            <input
                                              type="text"
                                              value={item.unit || ''}
                                              onChange={e => handleUpdateEstimateItem(idx, 'unit', e.target.value)}
                                              className="w-full px-2 py-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg text-center text-xs"
                                            />
                                          </td>
                                          <td className="p-2">
                                            <input
                                              type="number"
                                              step="any"
                                              value={item.quantity ?? 1}
                                              onChange={e => handleUpdateEstimateItem(idx, 'quantity', Number(e.target.value))}
                                              className="w-full px-2 py-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg font-mono text-center text-xs"
                                            />
                                          </td>
                                          <td className="p-2">
                                            <input
                                              type="number"
                                              step="any"
                                              value={item.unitPrice ?? 0}
                                              onChange={e => handleUpdateEstimateItem(idx, 'unitPrice', Number(e.target.value))}
                                              className="w-full px-2 py-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg font-mono text-center text-xs"
                                            />
                                          </td>
                                          <td className="p-2 text-center font-mono font-bold text-stone-700 dark:text-stone-300 text-[11px]">
                                            {baseAmt.toLocaleString('fa-IR')}
                                          </td>
                                          <td className="p-2 text-center font-mono font-black text-emerald-700 dark:text-emerald-400 text-[11px]">
                                            {coeffAmt.toLocaleString('fa-IR')}
                                          </td>
                                          <td className="p-2 text-center font-mono font-black text-indigo-700 dark:text-indigo-300 text-[11px]">
                                            {finShare}٪
                                          </td>
                                          <td className="p-2 text-center">
                                            <button
                                              type="button"
                                              onClick={() => handleRemoveEstimateItem(idx)}
                                              className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"
                                              title="حذف ردیف برآورد"
                                            >
                                              <Trash2 size={14} />
                                            </button>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>

                              {totalBoqPages > 1 && (
                                <div className="flex flex-wrap items-center justify-between gap-2 bg-stone-50 dark:bg-stone-800/70 px-4 py-2.5 rounded-2xl border border-stone-200/80 dark:border-stone-700 text-xs font-bold">
                                  <span className="text-stone-600 dark:text-stone-300">
                                    نمایش ردیف‌های {((safeBoqPage - 1) * BOQ_PAGE_SIZE + 1).toLocaleString('fa-IR')} تا {Math.min(safeBoqPage * BOQ_PAGE_SIZE, filteredBoqRows.length).toLocaleString('fa-IR')} از مجموع {filteredBoqRows.length.toLocaleString('fa-IR')} ردیف برآورد
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={safeBoqPage <= 1}
                                      onClick={() => setBoqPage(p => Math.max(1, p - 1))}
                                      className="px-3 py-1 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg disabled:opacity-40 cursor-pointer"
                                    >
                                      صفحه قبل
                                    </button>
                                    <span className="px-3 py-1 font-mono font-black text-amber-700 dark:text-amber-400">
                                      صفحه {safeBoqPage.toLocaleString('fa-IR')} از {totalBoqPages.toLocaleString('fa-IR')}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={safeBoqPage >= totalBoqPages}
                                      onClick={() => setBoqPage(p => Math.min(totalBoqPages, p + 1))}
                                      className="px-3 py-1 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg disabled:opacity-40 cursor-pointer"
                                    >
                                      صفحه بعد
                                    </button>
                                  </div>
                                </div>
                              )}
                            </>
                          )}

                          {/* Step 1 Bottom Navigation Bar */}
                          <div className="bg-indigo-950 text-white p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-md">
                            <div className="space-y-0.5">
                              <div className="text-xs font-black flex items-center gap-2">
                                <span className="px-2 py-0.5 rounded bg-amber-400 text-stone-950 text-[10px] font-black">پایان گام ۱</span>
                                <span>
                                  جمع کل برآورد پایه: {totalBoqBaseSum.toLocaleString('fa-IR')} {formData.currency || 'تومان'} | با ضرایب پیمان: {totalBoqWithCoeffSum.toLocaleString('fa-IR')} {formData.currency || 'تومان'}
                                </span>
                              </div>
                              <p className="text-[11px] text-indigo-200 font-bold">
                                پس از اطمینان از صحت ردیف‌های فهرست‌بها، ستاره‌دار و فاکتوری، به گام ۲ بروید تا ساختار شکست کار (WBS) ساخته شود.
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {totalBoqWithCoeffSum > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleApplyEstimateToInitialBudget(true)}
                                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black cursor-pointer transition-all"
                                >
                                  ✓ ثبت مبلغ برآورد در بودجه پیمان
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => selectWizardStep(2)}
                                className="px-5 py-2.5 bg-amber-400 hover:bg-amber-300 text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all shadow-sm"
                              >
                                <span>تأیید برآورد و رفتن به گام ۲ (ساختار شکست کار WBS)</span>
                                <span>⬅️</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : unitPriceWizardStep === 4 ? (
                        /* =====================================================================
                           STEP 4 FOR ALL CONTRACTS: 4-POINT HEALTH CHECKLIST, GANTT & FINAL SYNC
                           ===================================================================== */
                        <div className="space-y-4 animate-fadeIn">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {/* Check 1: BOQ / CBS Structure & Contract Budget */}
                            <div className="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-emerald-200 dark:border-emerald-800/70 shadow-sm space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-black text-stone-900 dark:text-white flex items-center gap-1.5">
                                  <CheckCircle2 size={16} className="text-emerald-600" />
                                  <span>
                                    {isUnitPriceContract
                                      ? '۱. کنترل برآورد مقادیر و بهای واحد (BOQ دفتر فنی)'
                                      : '۱. کنترل ساختار درختی شکست کار و مراکز هزینه (WBS / CBS)'}
                                  </span>
                                </span>
                                <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-black">
                                  {isUnitPriceContract
                                    ? boqItems.length > 0
                                      ? 'تأیید شده ✓'
                                      : 'فاقد ردیف برآورد'
                                    : fullList.length > 0
                                      ? 'تأیید شده ✓'
                                      : 'فاقد ساختار شکست'}
                                </span>
                              </div>
                              <p className="text-[11px] font-bold text-stone-600 dark:text-stone-300 leading-relaxed">
                                {isUnitPriceContract
                                  ? `مجموع ${boqItems.length.toLocaleString('fa-IR')} ردیف (فهرست‌بها: ${boqNormalCount.toLocaleString('fa-IR')} · ستاره‌دار ⭐: ${boqStarredCount.toLocaleString('fa-IR')} · فاکتوری 🧾: ${boqInvoiceCount.toLocaleString('fa-IR')}) با مبلغ پایه ${totalBoqBaseSum.toLocaleString('fa-IR')} و مبلغ با ضریب ${totalBoqWithCoeffSum.toLocaleString('fa-IR')} ${formData.currency || 'تومان'} ثبت و با دفتر فنی همگام شده است.`
                                  : `ساختار شکست شامل ${fullList.length.toLocaleString('fa-IR')} ردیف (${mainCount.toLocaleString('fa-IR')} سطح اصلی خلاصه و ${subCount.toLocaleString('fa-IR')} بسته کاری اجرایی) به تفکیک مراکز هزینه تعریف و سازمان‌دهی شده است.`}
                              </p>
                            </div>

                            {/* Check 2: BOQ-to-WBS Mapping OR CBS Cost Roll-up */}
                            <div className="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-indigo-200 dark:border-indigo-800/70 shadow-sm space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-black text-stone-900 dark:text-white flex items-center gap-1.5">
                                  <CheckCircle2 size={16} className="text-indigo-600" />
                                  <span>
                                    {isUnitPriceContract
                                      ? '۲. کنترل نگاشت آیتم‌های برآورد به بسته‌های کاری (WBS)'
                                      : '۲. کنترل تجمیع مبالغ بسته‌های کاری و تطابق با بودجه پیمان'}
                                  </span>
                                </span>
                                <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10px] font-black">
                                  {isUnitPriceContract
                                    ? `پوشش: ${boqCoveragePct.toLocaleString('fa-IR')}٪`
                                    : `${totalMainBudget.toLocaleString('fa-IR')} ${formData.currency || 'تومان'}`}
                                </span>
                              </div>
                              <p className="text-[11px] font-bold text-stone-600 dark:text-stone-300 leading-relaxed">
                                {isUnitPriceContract
                                  ? `از مجموع ${boqItems.length.toLocaleString('fa-IR')} ردیف برآورد، ${mappedBoqItemsCount.toLocaleString('fa-IR')} ردیف به فعالیت‌های اجرایی WBS متصل شده است و جمع بودجه تخصیصی بسته‌های کاری معادل ${totalMainBudget.toLocaleString('fa-IR')} ${formData.currency || 'تومان'} می‌باشد.`
                                  : `مبالغ بسته‌های کاری فرعی در سطوح اصلی تجمیع (Roll-up) شده و جمع کل بودجه مصوب ساختار شکست (BAC) معادل ${totalMainBudget.toLocaleString('fa-IR')} ${formData.currency || 'تومان'} محاسبه و با ساختار شکست هزینه (CBS) و صورت‌وضعیت‌های درصدی دفتر فنی همگام گردیده است.`}
                              </p>
                            </div>

                            {/* Check 3: 100% Weight Balance & Zero Double Counting */}
                            <div className="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-amber-200 dark:border-amber-800/70 shadow-sm space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-black text-stone-900 dark:text-white flex items-center gap-1.5">
                                  <CheckCircle2 size={16} className={isBalanced ? 'text-emerald-600' : 'text-amber-600'} />
                                  <span>۳. کنترل تراز ۱۰۰٪ اوزان و عدم شمارش مضاعف</span>
                                </span>
                                <span className={`px-2 py-0.5 rounded-md text-[10px] font-black ${isBalanced ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                                  جمع سطوح اصلی: {totalW.toLocaleString('fa-IR')}٪
                                </span>
                              </div>
                              <p className="text-[11px] font-bold text-stone-600 dark:text-stone-300 leading-relaxed">
                                ساختار شکست شامل {mainCount.toLocaleString('fa-IR')} سطح اصلی و {subCount.toLocaleString('fa-IR')} بسته کاری فرعی است؛ صرفاً بسته‌های کاری برگ (Leaf Nodes) به جدول برنامه‌ریزی و کنترل پروژه منتقل می‌شوند تا جمع کل دقیقاً ۱۰۰٪ باشد.
                              </p>
                            </div>

                            {/* Check 4: CPM Critical Path & Float */}
                            <div className="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-rose-200 dark:border-rose-800/70 shadow-sm space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-black text-stone-900 dark:text-white flex items-center gap-1.5">
                                  <CheckCircle2 size={16} className="text-rose-600" />
                                  <span>۴. کنترل شبکه تقدم و تاخر (CPM) و مسیر بحرانی</span>
                                </span>
                                <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 text-[10px] font-black">
                                  {critCount.toLocaleString('fa-IR')} فعالیت بحرانی (TF=0)
                                </span>
                              </div>
                              <p className="text-[11px] font-bold text-stone-600 dark:text-stone-300 leading-relaxed">
                                محاسبات رو به جلو و رو به عقب (ES/EF/LS/LF) و شناوری کل (Total Float) برای تمامی فعالیت‌ها انجام شده و مسیر بحرانی پروژه مشخص گردیده است.
                              </p>
                            </div>
                          </div>

                          {/* Visual CPM Gantt Preview in Step 4 */}
                          <div className="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-stone-200 dark:border-stone-700 shadow-sm space-y-3">
                            <div className="flex flex-wrap justify-between items-center border-b border-stone-100 dark:border-stone-800 pb-2.5 gap-2">
                              <span className="text-xs font-black text-stone-900 dark:text-white flex items-center gap-2">
                                <Calendar size={16} className="text-amber-600"/>
                                <span>نمای گرافیکی برنامه زمان‌بندی و مسیر بحرانی (CPM Gantt Preview)</span>
                              </span>
                              <div className="flex flex-wrap items-center gap-2">
                                {isUnitPriceContract && (
                                  <button
                                    type="button"
                                    onClick={() => exportUnitPriceBoqToExcel(uploadedEstimateItems, formData, false)}
                                    className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-[11px] font-black flex items-center gap-1 cursor-pointer"
                                  >
                                    <FileSpreadsheet size={13}/>
                                    <span>دانلود اکسل چندشیتی BOQ</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => exportStandardWbsScheduleToExcel(fullList, formData, false)}
                                  className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-[11px] font-black flex items-center gap-1 cursor-pointer"
                                >
                                  <FileSpreadsheet size={13}/>
                                  <span>دانلود اکسل ساختار شکست و برنامه زمان‌بندی (WBS/CPM)</span>
                                </button>
                              </div>
                            </div>
                            <div className="space-y-2 max-h-[300px] overflow-y-auto custom-scrollbar">
                              {fullList.map((item, gIdx) => {
                                const weight = item.weightPercent || 0;
                                const isCrit = Boolean(item.isCriticalPath);
                                return (
                                  <div key={gIdx} className="space-y-1 p-2.5 rounded-xl bg-stone-50/70 dark:bg-stone-800/40 border border-stone-200/60 dark:border-stone-700">
                                    <div className="flex justify-between text-[10px] font-black text-stone-700 dark:text-stone-300 gap-2">
                                      <span className="font-mono text-stone-900 dark:text-amber-400 truncate flex items-center gap-1.5">
                                        <span>{item.cbsCode} - {item.description}</span>
                                        {item.predecessorCodes && (
                                          <span className="px-1.5 py-0.5 rounded bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-300 text-[9px]">
                                            پیش‌نیاز: {item.predecessorCodes}
                                          </span>
                                        )}
                                        {(item.mappedBoqCodes || []).length > 0 && (
                                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[9px]">
                                            {(item.mappedBoqCodes || []).length.toLocaleString('fa-IR')} آیتم BOQ
                                          </span>
                                        )}
                                      </span>
                                      <span className="text-stone-500 font-mono shrink-0">
                                        {item.baselineStartDate || '1403/01/15'} تا {item.baselineEndDate || '1403/06/30'} · وزن فیزیکی: {weight}% · وزن مالی: {item.financialWeightPercent ?? weight}% · شناوری: {item.totalFloatDays ?? 0} روز
                                      </span>
                                    </div>
                                    <div className="w-full bg-stone-200 dark:bg-stone-700 rounded-full h-2 overflow-hidden">
                                      <div
                                        className={`${isCrit ? 'bg-rose-500' : 'bg-amber-500'} h-full rounded-full`}
                                        style={{ width: `${Math.min(100, Math.max(8, weight * 2))}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          {/* Step 4 Bottom Navigation Bar */}
                          <div className="bg-emerald-950 text-white p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-md">
                            <button
                              type="button"
                              onClick={() => selectWizardStep(3)}
                              className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold cursor-pointer"
                            >
                              ➡️ بازگشت به گام ۳ (ویرایش جدول زمان‌بندی CPM)
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (isUnitPriceContract) {
                                  syncBoqEstimateItems(uploadedEstimateItems, { persistStores: true });
                                }
                                syncUnifiedWbsCbsAndEstimates(fullList, { persistStores: true });
                                setWbsUploadSuccessMsg(
                                  isUnitPriceContract
                                    ? '✅ برآورد فهرست‌بها (BOQ) و برنامه زمان‌بندی مسیر بحرانی (WBS/CPM) با موفقیت تثبیت و به ماژول‌های «دفتر فنی» و «برنامه‌ریزی و کنترل پروژه» منتشر گردید.'
                                    : '✅ ساختار شکست (WBS/CBS)، مبالغ و برنامه زمان‌بندی مسیر بحرانی (CPM) با موفقیت تثبیت و به ماژول‌های «دفتر فنی» و «برنامه‌ریزی و کنترل پروژه» منتشر گردید.'
                                );
                              }}
                              className="px-5 py-2.5 bg-emerald-400 hover:bg-emerald-300 text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
                            >
                              <CheckCircle size={15} />
                              <span>تثبیت نهایی و انتشار هم‌زمان به دفتر فنی و کنترل پروژه (EVM)</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        /* =====================================================================
                           STEPS 1, 2 & 3 FOR BREAKDOWN CONTRACTS (AND STEPS 2 & 3 FOR UNIT-PRICE)
                           ===================================================================== */
                        <>
                          {/* Pattern Selection Cards: Shown in Step 2 for Unit-Price OR Step 1 for Breakdown Contracts */}
                          {((isUnitPriceContract && unitPriceWizardStep === 2) ||
                            (!isUnitPriceContract && unitPriceWizardStep === 1)) && (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-indigo-50/40 dark:bg-indigo-950/20 p-3.5 rounded-2xl border border-indigo-200/80 dark:border-indigo-800/60">
                              <div className="bg-white dark:bg-stone-900 p-3.5 rounded-xl border-2 border-indigo-500 shadow-xs flex flex-col justify-between gap-2">
                                <div>
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-black text-indigo-950 dark:text-indigo-200">
                                      الگوی الف: ساختار شکست اجرایی کارگاهی (پیشنهادی)
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[9px] font-black">
                                      سیویل / مکانیک / برق
                                    </span>
                                  </div>
                                  <p className="text-[10px] text-stone-500 font-bold mt-1 leading-relaxed">
                                    {isUnitPriceContract
                                      ? 'ساختار شکست بر اساس فازهای ساخت (خاکبرداری، بتن مگر، قالب‌بندی، آرماتوربندی، بتن‌ریزی، نازک‌کاری، لوله‌کشی، موتورخانه و برق) و تخصیص خودکار آیتم‌های برآورد.'
                                      : 'ایجاد خودکار درختواره استاندارد ۳ رشته‌ای (۱. ابنیه و سیویل شامل خاکبرداری، بتن مگر، قالب‌بندی، آرماتوربندی، بتن‌ریزی و نازک‌کاری | ۲. مکانیکال | ۳. الکتریکال).'}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={handleGenerateOperationalWbsFromBoq}
                                  className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  <Sparkles size={14} />
                                  <span>
                                    {isUnitPriceContract
                                      ? 'ساخت خودکار WBS اجرایی کارگاهی و نگاشت آیتم‌ها'
                                      : 'ساخت خودکار ساختار شکست اجرایی (سیویل / مکانیک / برق)'}
                                  </span>
                                </button>
                              </div>

                              <div className="bg-white dark:bg-stone-900 p-3.5 rounded-xl border border-stone-200 dark:border-stone-700 shadow-xs flex flex-col justify-between gap-2">
                                <div>
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-black text-stone-800 dark:text-stone-200">
                                      {isUnitPriceContract
                                        ? 'الگوی ب: WBS بر اساس فصول فهرست‌بها'
                                        : isLumpSum
                                          ? 'الگوی ب: ساختار شکست مراحل پرداخت (Milestones)'
                                          : 'الگوی ب: ساختار شکست نمونه مراکز هزینه (CBS)'}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-600 text-[9px] font-black">
                                      {isUnitPriceContract ? 'مبتنی بر فصول' : 'استاندارد پیمان'}
                                    </span>
                                  </div>
                                  <p className="text-[10px] text-stone-500 font-bold mt-1 leading-relaxed">
                                    {isUnitPriceContract
                                      ? 'تجمیع ردیف‌های برآورد گام ۱ بر اساس دفترچه‌ها و فصول فهرست‌بها (فصل ۱، فصل ۲، ...) به عنوان بسته‌های کاری.'
                                      : 'ایجاد ساختار شکست نمونه استاندارد بر اساس سرفصل‌های مراکز هزینه و مراحل تحویل پروژه به همراه توزیع اولیه بودجه.'}
                                  </p>
                                </div>
                                {isUnitPriceContract ? (
                                  <button
                                    type="button"
                                    onClick={handleGenerateStandardWbsFromBoq}
                                    className="w-full py-2 px-3 bg-stone-100 hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                                  >
                                    <Layers size={14} />
                                    <span>ساخت خودکار WBS از فصول برآورد ({boqItems.length.toLocaleString('fa-IR')} ردیف)</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={handleLoadDefaultCBS}
                                    className="w-full py-2 px-3 bg-stone-100 hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                                  >
                                    <Layers size={14} />
                                    <span>
                                      {isLumpSum
                                        ? 'ساخت خودکار مراحل پرداخت نمونه (Milestones)'
                                        : 'ساخت خودکار ساختار شکست نمونه (CBS)'}
                                    </span>
                                  </button>
                                )}
                              </div>

                              <div className="bg-white dark:bg-stone-900 p-3.5 rounded-xl border border-stone-200 dark:border-stone-700 shadow-xs flex flex-col justify-between gap-2">
                                <div>
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-black text-stone-800 dark:text-stone-200">
                                      الگوی ج: اکسل مستقل (MSP / P6) یا دستی
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-black">
                                      سفارشی
                                    </span>
                                  </div>
                                  <p className="text-[10px] text-stone-500 font-bold mt-1 leading-relaxed">
                                    {isUnitPriceContract
                                      ? 'بارگذاری فایل اکسل ساختار شکست مستقل یا تعریف دستی بسته‌های کاری و اتصال تیکی آیتم‌ها با دکمه «🔗».'
                                      : 'بارگذاری فایل اکسل ساختار شکست و زمان‌بندی (WBS/CBS) یا تعریف دستی سطوح اصلی و بسته‌های کاری فرعی.'}
                                  </p>
                                </div>
                                <div className="grid grid-cols-2 gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => wbsFileInputRef.current?.click()}
                                    className="py-2 px-2 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-[11px] font-black flex items-center justify-center gap-1 cursor-pointer"
                                  >
                                    <Upload size={13} />
                                    <span>بارگذاری اکسل</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleAddWbsRow}
                                    className="py-2 px-2 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-[11px] font-black flex items-center justify-center gap-1 cursor-pointer"
                                  >
                                    <Plus size={13} />
                                    <span>افزودن ردیف</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}

                          {/* Step 2 Dedicated Financial Roll-Up & 100% Weighting Calculation Bar (for Breakdown Contracts) */}
                          {!isUnitPriceContract && unitPriceWizardStep === 2 && fullList.length > 0 && (
                            <div className="bg-amber-50/70 dark:bg-amber-950/25 p-3.5 rounded-2xl border border-amber-200 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-3">
                              <div className="space-y-0.5">
                                <div className="text-xs font-black text-amber-950 dark:text-amber-200 flex items-center gap-2">
                                  <span>⚡ موتور تجمیع مبالغ ساختار شکست (CBS Roll-up) و تراز ۱۰۰٪ اوزان مالی و فیزیکی</span>
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-black ${isBalanced ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'}`}>
                                    جمع اوزان سطوح اصلی: {totalW.toLocaleString('fa-IR')}٪
                                  </span>
                                </div>
                                <p className="text-[11px] text-amber-900 dark:text-amber-300 font-bold">
                                  مبلغ مصوب (BAC) یا ضریب وزنی هر بسته کاری اجرایی (Leaf) را در جدول زیر وارد کنید؛ سطوح اصلی (والد) به صورت خودکار و قفل‌شده از جمع فرزندان محاسبه (Roll-up) می‌شوند.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                {contractInit > 0 && (
                                  <button
                                    type="button"
                                    onClick={handleScaleWbsToContractBudget}
                                    className="px-3.5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs"
                                  >
                                    <Scale size={14} />
                                    <span>{isLumpSum ? 'توزیع مبلغ مقطوع پیمان بر اساس وزن' : 'توزیع و تراز خودکار مبالغ با سقف پیمان'}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={handleSyncPhysicalWithFinancialWeights}
                                  className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black cursor-pointer shadow-xs"
                                >
                                  محاسبه خودکار وزن فیزیکی از روی مبلغ (وزن فیزیکی = مالی)
                                </button>
                                <button
                                  type="button"
                                  onClick={handleNormalizeWbsWeights}
                                  className="px-3 py-2 bg-white dark:bg-stone-900 hover:bg-blue-50 text-blue-700 border border-blue-200 rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer"
                                >
                                  <RefreshCw size={13} />
                                  <span>تراز ۱۰۰٪ اوزان</span>
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Step 3 Dedicated CPM Calculation Action Bar (for ALL Contracts) */}
                          {unitPriceWizardStep === 3 && fullList.length > 0 && (
                            <div className="bg-rose-50/70 dark:bg-rose-950/25 p-3.5 rounded-2xl border border-rose-200 dark:border-rose-800/70 flex flex-wrap items-center justify-between gap-3">
                              <div className="space-y-0.5">
                                <div className="text-xs font-black text-rose-950 dark:text-rose-200 flex items-center gap-2">
                                  <span>⚡ موتور محاسبات شبکه تقدم و تاخر و مسیر بحرانی (CPM Network Engine)</span>
                                  <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-black">
                                    {critCount.toLocaleString('fa-IR')} فعالیت بحرانی (TF=0)
                                  </span>
                                </div>
                                <p className="text-[11px] text-rose-800 dark:text-rose-300 font-bold">
                                  پس از تغییر هر پیش‌نیاز (FS/SS/FF+Lag) یا مدت زمان در جدول زیر، دکمه روبرو را بزنید تا تاریخ‌های شروع و پایان مبنا (ES/EF)، دیرترین زمان‌ها (LS/LF) و شناوری کل محاسبه شوند.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleRunCpmCalculation(true)}
                                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
                                >
                                  <RefreshCw size={14} />
                                  <span>اجرای محاسبات شبکه CPM و به‌روزرسانی تاریخ‌ها</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={handleSyncPhysicalWithFinancialWeights}
                                  className="px-3 py-2 bg-white dark:bg-stone-900 hover:bg-amber-50 text-amber-800 border border-amber-300 rounded-xl text-xs font-black cursor-pointer"
                                >
                                  همسان‌سازی وزن فیزیکی با وزن مالی
                                </button>
                              </div>
                            </div>
                          )}

                          {/* 2. Clean 3-Card Summary Strip (Only shown when rows exist) */}
                          {fullList.length > 0 && (
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                              {/* Summary Card 1: Contextual Financial Estimate & Contract Budget */}
                              <div className="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-stone-200/80 dark:border-stone-700 shadow-sm flex flex-col justify-between gap-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-bold text-stone-500">
                                    {isLumpSum
                                      ? 'جمع مبالغ مقطوع بسته‌های کاری (سطوح اصلی)'
                                      : isCostPlus
                                        ? 'جمع هزینه‌های مستقیم هدف (سطوح اصلی)'
                                        : 'جمع مالی بسته‌های کاری ساختار شکست (سطوح اصلی)'}
                                  </span>
                                  {isUnitPriceContract && (
                                    <span className="text-[10px] font-mono font-bold text-amber-700 dark:text-amber-400">
                                      ضریب پیمان: {compoundMult}
                                    </span>
                                  )}
                                  {isCostPlus && costPlusSummary && (
                                    <span className="text-[10px] font-mono font-bold text-indigo-700 dark:text-indigo-400">
                                      حق‌الزحمه مدیریت: {costPlusSummary.effectiveFeePct}٪
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-baseline justify-between gap-2 flex-wrap">
                                  <span className="text-sm font-mono font-black text-stone-900 dark:text-white">
                                    {totalMainBudget.toLocaleString('fa-IR')} <span className="text-[10px] font-sans text-stone-500">{formData.currency || 'تومان'}</span>
                                  </span>
                                  {isUnitPriceContract && compoundMult !== 1 && (
                                    <span className="text-xs font-mono font-black text-emerald-700 dark:text-emerald-400">
                                      با ضریب: {totalWithCoeff.toLocaleString('fa-IR')}
                                    </span>
                                  )}
                                  {isCostPlus && costPlusSummary && (
                                    <span className="text-xs font-mono font-black text-emerald-700 dark:text-emerald-400">
                                      با حق‌الزحمه: {costPlusSummary.totalEmployerCeiling.toLocaleString('fa-IR')}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-3 pt-1 border-t border-stone-100 dark:border-stone-800 text-[10px] font-black flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => handleApplyEstimateToInitialBudget(false)}
                                    className="text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                                  >
                                    {isLumpSum ? 'ثبت به عنوان مبلغ مقطوع پیمان' : isCostPlus ? 'ثبت هزینه مستقیم در بودجه پایه' : 'ثبت به عنوان مبلغ پایه'}
                                  </button>
                                  {isUnitPriceContract ? (
                                    <>
                                      <span className="text-stone-300">·</span>
                                      <button
                                        type="button"
                                        onClick={() => handleApplyEstimateToInitialBudget(true)}
                                        className="text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                                      >
                                        ثبت با ضریب در مبلغ اولیه پیمان
                                      </button>
                                    </>
                                  ) : isCostPlus && costPlusSummary ? (
                                    <>
                                      <span className="text-stone-300">·</span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setFormData(prev => ({
                                            ...prev,
                                            baseBudget: costPlusSummary.directCost,
                                            initialBudget: costPlusSummary.totalEmployerCeiling
                                          }));
                                          setWbsUploadSuccessMsg(`سقف کل تعهد کارفرما (${costPlusSummary.totalEmployerCeiling.toLocaleString('fa-IR')} شامل هزینه مستقیم + حق‌الزحمه مدیریت پیمان) در مبلغ اولیه قرارداد ثبت شد.`);
                                        }}
                                        className="text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                                      >
                                        ثبت جمع کل (با حق‌الزحمه) در مبلغ اولیه پیمان
                                      </button>
                                    </>
                                  ) : contractInit > 0 ? (
                                    <>
                                      <span className="text-stone-300">·</span>
                                      <button
                                        type="button"
                                        onClick={handleScaleWbsToContractBudget}
                                        className="text-purple-700 dark:text-purple-400 hover:underline cursor-pointer"
                                      >
                                        {isLumpSum ? 'توزیع مبلغ مقطوع پیمان بر اساس وزن فیزیکی' : 'تراز خودکار با بودجه پیمان'}
                                      </button>
                                    </>
                                  ) : null}
                                </div>
                              </div>

                              {/* Summary Card 2: Physical vs Financial Weights (Main Levels) */}
                              <div className="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-stone-200/80 dark:border-stone-700 shadow-sm flex flex-col justify-between gap-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-bold text-stone-500">مجموع اوزان فیزیکی (سطوح اصلی WBS)</span>
                                  <span className={`text-[10px] font-black ${isBalanced ? 'text-emerald-600' : 'text-amber-600'}`}>
                                    {isBalanced ? '✓ تراز کامل ۱۰۰٪ (بدون جمع مضاعف)' : 'نیازمند نرمال‌سازی'}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className={`text-base font-mono font-black ${isBalanced ? 'text-emerald-600' : 'text-amber-600'}`}>
                                    {totalW.toLocaleString('fa-IR')}٪
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={handleNormalizeWbsWeights}
                                      className="px-2.5 py-1 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 text-blue-700 dark:text-blue-300 rounded-lg text-[10px] font-black flex items-center gap-1 cursor-pointer"
                                    >
                                      <RefreshCw size={11}/>
                                      <span>تراز ۱۰۰٪</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={handleSyncPhysicalWithFinancialWeights}
                                      className="px-2.5 py-1 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 text-amber-800 dark:text-amber-300 rounded-lg text-[10px] font-black cursor-pointer"
                                      title="همسان‌سازی درصد وزن فیزیکی با وزن مالی (ریالی)"
                                    >
                                      وزن فیزیکی = مالی
                                    </button>
                                  </div>
                                </div>
                                <div className="pt-1 border-t border-stone-100 dark:border-stone-800 text-[10px] font-bold text-stone-400">
                                  تنها بسته‌های کاری اجرایی (Leaf Nodes) به جدول کنترل پروژه منتقل می‌شوند تا جمع ۲۰۰٪ رخ ندهد.
                                </div>
                              </div>

                              {/* Summary Card 3: CPM Network & Critical Path Summary */}
                              <div className="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-stone-200/80 dark:border-stone-700 shadow-sm flex flex-col justify-between gap-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-bold text-stone-500">
                                    شبکه تقدم و تاخر (CPM) و مسیر بحرانی
                                  </span>
                                  <span className="px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-[10px] font-black">
                                    {critCount.toLocaleString('fa-IR')} فعالیت بحرانی (TF=0)
                                  </span>
                                </div>
                                <div className="text-xs font-black text-stone-900 dark:text-white flex items-center justify-between">
                                  <span>{fullList.length.toLocaleString('fa-IR')} ردیف ({mainCount.toLocaleString('fa-IR')} سطح اصلی · {subCount.toLocaleString('fa-IR')} بسته کاری)</span>
                                </div>
                                <div className="pt-1 border-t border-stone-100 dark:border-stone-800 text-[10px] font-bold text-stone-500 flex items-center justify-between gap-2">
                                  <span>روابط پشتیبانی‌شده: FS, SS, FF, SF + Lag</span>
                                  <button
                                    type="button"
                                    onClick={() => handleRunCpmCalculation(true)}
                                    className="text-rose-600 dark:text-rose-400 font-black hover:underline cursor-pointer"
                                  >
                                    محاسبه مجدد CPM
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}

                          {/* 3. Main Content: Either Clean Empty Notice OR Clean Filter Bar + Paginated WBS/CPM Table */}
                          {fullList.length === 0 ? (
                            <div className="bg-white dark:bg-stone-900 border border-dashed border-stone-300 dark:border-stone-700 rounded-3xl p-8 text-center space-y-3">
                              <div className="w-11 h-11 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center mx-auto">
                                <Calendar size={24} />
                              </div>
                              <h5 className="text-sm font-black text-stone-900 dark:text-white">
                                هنوز ساختار شکست کار (WBS) و برنامه زمان‌بندی ثبت نشده است
                              </h5>
                              <p className="text-xs text-stone-500 dark:text-stone-400 font-bold max-w-lg mx-auto leading-relaxed">
                                {isUnitPriceContract
                                  ? 'می‌توانید با یک کلیک ساختار شکست کار و شبکه CPM را به صورت استاندارد از روی فصول و دفترچه‌های برآورد (BOQ) تولید نمایید یا فایل اکسل زمان‌بندی را بارگذاری کنید.'
                                  : 'می‌توانید از کارت‌های بالای صفحه، ساختار شکست اجرایی کارگاهی (سیویل/مکانیک/برق) یا الگوی نمونه استاندارد را با یک کلیک ایجاد کنید.'}
                              </p>
                              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                                <button
                                  type="button"
                                  onClick={handleGenerateOperationalWbsFromBoq}
                                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
                                >
                                  <Sparkles size={14}/>
                                  <span>
                                    ساخت WBS اجرایی کارگاهی (سیویل: خاکبرداری، بتن مگر، آرماتوربندی، بتن‌ریزی | مکانیکال | الکتریکال)
                                  </span>
                                </button>
                                {isUnitPriceContract && boqItems.length > 0 ? (
                                  <button
                                    type="button"
                                    onClick={handleGenerateStandardWbsFromBoq}
                                    className="px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <Layers size={14}/>
                                    <span>تولید WBS بر اساس فصول فهرست‌بها ({boqItems.length.toLocaleString('fa-IR')} ردیف)</span>
                                  </button>
                                ) : !isUnitPriceContract ? (
                                  <button
                                    type="button"
                                    onClick={handleLoadDefaultCBS}
                                    className="px-4 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
                                  >
                                    <Layers size={14}/>
                                    <span>{isLumpSum ? 'ساخت مراحل پرداخت نمونه (Milestones)' : 'ساخت ساختار شکست نمونه استاندارد (CBS)'}</span>
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          ) : (
                            <>
                              {/* Clean Single-Row Filter & Search Bar */}
                              <div className="bg-stone-50 dark:bg-stone-800/70 p-3 rounded-2xl border border-stone-200/80 dark:border-stone-700 flex flex-wrap items-center justify-between gap-2.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <div className="relative">
                                    <Search size={14} className="absolute right-2.5 top-2.5 text-stone-400" />
                                    <input
                                      type="text"
                                      placeholder="جستجوی کد WBS، شرح یا پیش‌نیاز..."
                                      value={wbsSearchQuery}
                                      onChange={e => {
                                        setWbsSearchQuery(e.target.value);
                                        setWbsPage(1);
                                      }}
                                      className="pr-8 pl-3 py-1.5 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-bold outline-none focus:border-amber-500 w-56"
                                    />
                                  </div>

                                  <select
                                    value={wbsLevelFilter}
                                    onChange={e => {
                                      setWbsLevelFilter(e.target.value as any);
                                      setWbsPage(1);
                                    }}
                                    className="px-3 py-1.5 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-bold text-stone-700 dark:text-stone-200"
                                  >
                                    <option value="ALL">همه سطوح ({fullList.length.toLocaleString('fa-IR')})</option>
                                    <option value="MAIN">فقط سطوح اصلی / خلاصه ({mainCount.toLocaleString('fa-IR')})</option>
                                    <option value="SUB">فقط بسته‌های کاری فرعی ({subCount.toLocaleString('fa-IR')})</option>
                                  </select>
                                </div>

                                <div className="flex items-center gap-2">
                                  {contractInit > 0 && (
                                    <button
                                      type="button"
                                      onClick={handleScaleWbsToContractBudget}
                                      className="px-3 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                      title="تراز خودکار مبالغ با سقف پیمان"
                                    >
                                      <Scale size={13} />
                                      <span>{isLumpSum ? 'توزیع مبلغ مقطوع بر اساس وزن' : 'تراز با بودجه پیمان'}</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={handleClearWbsTable}
                                    className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                  >
                                    <Trash2 size={13} />
                                    <span>پاکسازی</span>
                                  </button>
                                </div>
                              </div>

                              {/* Standard PMBOK / CPM WBS Schedule Table */}
                              <div className="border border-stone-200 dark:border-stone-700 rounded-2xl overflow-x-auto overflow-y-auto max-h-[460px] bg-white dark:bg-stone-900 shadow-sm custom-scrollbar">
                                <table className="w-full min-w-[1160px] text-right text-xs">
                                  <thead className="bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 font-black sticky top-0 border-b border-stone-200 dark:border-stone-700 z-10 text-[11px]">
                                    <tr>
                                      <th className="p-2.5 w-10 text-center">#</th>
                                      <th className="p-2.5 w-28 text-center font-mono">
                                        {formData.contractType === 'CBS' ? 'کد CBS و سطح' : 'کد WBS و سطح'}
                                      </th>
                                      <th className="p-2.5 min-w-[210px]">
                                        {isLumpSum
                                          ? 'شرح بسته کاری مقطوع / مرحله پرداخت (Milestone)'
                                          : isCostPlus
                                            ? 'شرح بسته کاری / سرفصل هزینه هدف (Target Cost)'
                                            : formData.contractType === 'CBS'
                                              ? 'شرح سرفصل / بسته کاری ساختار شکست هزینه (CBS)'
                                              : 'شرح بسته کاری / فعالیت ساختار شکست (WBS)'}
                                      </th>
                                      {isLumpSum && (
                                        <th className="p-2.5 w-40 text-center">شرط آزادسازی پرداخت (Milestone)</th>
                                      )}
                                      <th className="p-2.5 w-32 text-center">مرکز هزینه / رشته</th>
                                      {isUnitPriceContract && (
                                        <th className="p-2.5 w-36 text-center" title="کدهای ردیف‌های برآورد فهرست‌بها که به این بسته کاری متصل هستند">
                                          کدهای برآورد مرتبط (BOQ)
                                        </th>
                                      )}
                                      {isCostPlus && (
                                        <th className="p-2.5 w-24 text-center">حق‌الزحمه مدیریت (٪)</th>
                                      )}
                                      <th className="p-2.5 w-36 text-center">
                                        {isLumpSum
                                          ? 'مبلغ مقطوع بسته'
                                          : isCostPlus
                                            ? 'هزینه مستقیم هدف (Cost)'
                                            : formData.contractType === 'CBS'
                                              ? 'مبلغ مصوب بسته (BAC)'
                                              : 'مبلغ برآورد بسته'}
                                      </th>
                                      {isCostPlus && (
                                        <th className="p-2.5 w-36 text-center bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-900 dark:text-indigo-300" title="هزینه مستقیم هدف + سهم حق‌الزحمه مدیریت پیمان">
                                          سقف کل ردیف (با حق‌الزحمه)
                                        </th>
                                      )}
                                      <th className="p-2.5 w-20 text-center" title="سهم ریالی از کل مبلغ مصوب پیمان">
                                        وزن مالی (٪)
                                      </th>
                                      <th className="p-2.5 w-24 text-center" title="ضریب وزنی مبنای ثبت درصد پیشرفت در صورت‌وضعیت CBS و منحنی S">
                                        وزن فیزیکی (٪)
                                      </th>
                                      <th className="p-2.5 w-32 text-center" title="مثال: 01FS+5d یا 01.01SS">
                                        پیش‌نیازها (FS/SS/FF+Lag)
                                      </th>
                                      <th className="p-2.5 w-28 text-center">شروع مبنا (ES)</th>
                                      <th className="p-2.5 w-28 text-center">پایان مبنا (EF)</th>
                                      <th className="p-2.5 w-16 text-center">مدت</th>
                                      <th className="p-2.5 w-32 text-center">شناوری کل و مسیر بحرانی</th>
                                      <th className="p-2.5 w-20 text-center">عملیات</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800 font-bold text-stone-700 dark:text-stone-300">
                                    {paginatedRows.length > 0 ? paginatedRows.map(({ row, idx, h }) => {
                                      const isMain = h ? h.isMainLevel : true;
                                      const isSummary = h ? h.childIndices.length > 0 : false;
                                      const lvl = h ? h.level : 1;
                                      const rowCat = inferRowCostCategory(String(row.cbsCode || ''), String(row.description || ''), row.costCategory);
                                      const rowFeePct = isCostPlus ? getRowCostPlusFeePercent(row, formData) : 0;
                                      const finWeight = row.financialWeightPercent !== undefined ? row.financialWeightPercent : (row.weightPercent || 0);
                                      const tf = row.totalFloatDays !== undefined ? row.totalFloatDays : 0;
                                      const isCrit = Boolean(row.isCriticalPath);

                                      return (
                                        <tr key={idx} className={`${isMain ? 'bg-amber-50/20 dark:bg-stone-900' : 'bg-white dark:bg-stone-800/35'} hover:bg-amber-50/40 dark:hover:bg-stone-800/60 transition-colors`}>
                                          <td className="p-2 text-center text-stone-400 text-[11px] font-mono">{idx + 1}</td>
                                          <td className="p-2">
                                            <div className="flex items-center gap-1">
                                              <input
                                                type="text"
                                                value={row.cbsCode || ''}
                                                onChange={e => handleUpdateWbsRow(idx, 'cbsCode', e.target.value)}
                                                className={`w-full px-2 py-1 border rounded-lg font-mono font-black text-center text-xs ${
                                                  isMain
                                                    ? 'bg-amber-50/80 dark:bg-stone-800 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-300'
                                                    : 'bg-stone-50 dark:bg-stone-800/60 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'
                                                }`}
                                              />
                                              <span className={`text-[9px] px-1.5 py-0.5 rounded font-black shrink-0 ${
                                                isSummary
                                                  ? 'text-amber-900 bg-amber-200/80'
                                                  : isMain
                                                    ? 'text-amber-800 bg-amber-100/80'
                                                    : 'text-indigo-700 bg-indigo-50'
                                              }`} title={isSummary ? 'سرفصل خلاصه / والد (مبلغ و وزن از جمع فرزندان محاسبه می‌شود)' : `بسته کاری اجرایی برگ (سطح ${lvl})`}>
                                                {isSummary ? 'والد Σ' : isMain ? 'سطح ۱' : `بسته کاری`}
                                              </span>
                                            </div>
                                          </td>

                                          <td className="p-2">
                                            <input
                                              type="text"
                                              value={row.description || ''}
                                              onChange={e => handleUpdateWbsRow(idx, 'description', e.target.value)}
                                              className={`w-full px-2.5 py-1.5 border rounded-lg text-xs ${
                                                isSummary
                                                  ? 'bg-amber-50/40 dark:bg-stone-800 border-amber-200 dark:border-stone-700 font-black text-stone-900 dark:text-white'
                                                  : 'bg-stone-50 dark:bg-stone-800 border-stone-200 dark:border-stone-700 font-bold text-stone-800 dark:text-stone-200'
                                              }`}
                                            />
                                          </td>

                                          {isLumpSum && (
                                            <td className="p-2">
                                              <select
                                                value={row.milestoneCondition || 'پیشرفت فیزیکی مستمر'}
                                                onChange={e => handleUpdateWbsRow(idx, 'milestoneCondition', e.target.value)}
                                                className="w-full px-2 py-1.5 bg-amber-50/60 dark:bg-stone-800 border border-amber-200 dark:border-stone-700 rounded-lg text-[10px] font-bold text-stone-800 dark:text-stone-200"
                                              >
                                                <option value="پیشرفت فیزیکی مستمر">پیشرفت فیزیکی مستمر</option>
                                                <option value="تأیید مدارک مهندسی">تأیید مدارک مهندسی</option>
                                                <option value="تأمین و حمل به سایت">تأمین و حمل به سایت</option>
                                                <option value="نصب و اجرای کامل">نصب و اجرای کامل</option>
                                                <option value="تست، راه‌اندازی و تحویل">تست، راه‌اندازی و تحویل</option>
                                              </select>
                                            </td>
                                          )}

                                          <td className="p-2">
                                            <select
                                              value={rowCat}
                                              onChange={e => handleUpdateWbsRow(idx, 'costCategory', e.target.value)}
                                              className="w-full px-2 py-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg text-[10px] font-bold text-stone-700 dark:text-stone-200"
                                            >
                                              <option value="عمومی و تجهیز کارگاه">عمومی و تجهیز کارگاه</option>
                                              <option value="عملیات خاکی و زیرسازی">عملیات خاکی و زیرسازی</option>
                                              <option value="سازه و اسکلت">سازه و اسکلت</option>
                                              <option value="ابنیه و سیویل">ابنیه و سیویل</option>
                                              <option value="تاسیسات مکانیکی و پایپینگ">تاسیسات مکانیکی و پایپینگ</option>
                                              <option value="تاسیسات برقی و ابزاردقیق">تاسیسات برقی و ابزاردقیق</option>
                                              <option value="تامین تجهیزات و مصالح">تامین تجهیزات و مصالح</option>
                                            </select>
                                          </td>

                                          {isUnitPriceContract && (
                                            <td className="p-2">
                                              <div className="flex flex-col gap-1">
                                                <div className="flex items-center gap-1">
                                                  <input
                                                    type="text"
                                                    placeholder="کد آیتم‌ها..."
                                                    value={(row.mappedBoqCodes || []).join(', ')}
                                                    onChange={e =>
                                                      handleUpdateWbsRow(
                                                        idx,
                                                        'mappedBoqCodes',
                                                        e.target.value
                                                          .split(/[,،;\s]+/)
                                                          .map(s => s.trim())
                                                          .filter(Boolean)
                                                      )
                                                    }
                                                    className="w-full px-2 py-1 bg-indigo-50/50 dark:bg-stone-800 border border-indigo-200 dark:border-stone-700 rounded-lg font-mono text-[10px] text-indigo-900 dark:text-indigo-300 text-center"
                                                  />
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      setMappingModalWbsIdx(idx);
                                                      setMappingModalSearch('');
                                                      setMappingModalDiscFilter('ALL');
                                                      setMappingModalTypeFilter('ALL');
                                                    }}
                                                    className="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[10px] font-black shrink-0 flex items-center gap-1 cursor-pointer shadow-xs"
                                                    title="تخصیص و انتخاب تیکی ردیف‌های فهرست‌بها، ستاره‌دار ⭐ و فاکتوری 🧾 برای این فعالیت WBS"
                                                  >
                                                    <span>🔗</span>
                                                    <span>{(row.mappedBoqCodes || []).length.toLocaleString('fa-IR')}</span>
                                                  </button>
                                                </div>
                                              </div>
                                            </td>
                                          )}

                                          {isCostPlus && (
                                            <td className="p-2">
                                              <input
                                                type="number"
                                                step="0.5"
                                                value={rowFeePct}
                                                onChange={e => handleUpdateWbsRow(idx, 'costPlusFeePercent', Number(e.target.value))}
                                                className="w-full px-2 py-1.5 bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-lg font-mono font-black text-center text-xs text-indigo-800 dark:text-indigo-300"
                                              />
                                            </td>
                                          )}

                                          <td className="p-2">
                                            {isSummary ? (
                                              <div
                                                className="w-full px-2 py-1.5 bg-amber-100/60 dark:bg-stone-800 border border-amber-300/80 dark:border-amber-800 rounded-lg font-mono font-black text-center text-[11px] text-amber-950 dark:text-amber-300 flex items-center justify-center gap-1 select-none"
                                                title="مبلغ سرفصل والد به صورت خودکار از جمع مبالغ زیرمجموعه‌ها (Roll-up) محاسبه می‌شود"
                                              >
                                                <span>{(row.allocatedAmount || 0).toLocaleString('fa-IR')}</span>
                                                <span className="text-[9px] text-amber-700 dark:text-amber-400">Σ</span>
                                              </div>
                                            ) : (
                                              <input
                                                type="number"
                                                step="any"
                                                value={row.allocatedAmount !== undefined ? row.allocatedAmount : 0}
                                                onChange={e => handleUpdateWbsRow(idx, 'allocatedAmount', Number(e.target.value))}
                                                className="w-full px-2 py-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg font-mono font-black text-center text-[11px] text-stone-900 dark:text-white"
                                              />
                                            )}
                                          </td>

                                          {isCostPlus && (
                                            <td className="p-2 text-center bg-indigo-50/30 dark:bg-indigo-950/20">
                                              <div
                                                className="px-2 py-1.5 bg-indigo-100/70 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 rounded-lg font-mono font-black text-[11px] text-indigo-900 dark:text-indigo-200 select-none"
                                                title={`هزینه مستقیم (${(row.allocatedAmount || 0).toLocaleString('fa-IR')}) + حق‌الزحمه مدیریت (${rowFeePct}٪)`}
                                              >
                                                {Math.round((row.allocatedAmount || 0) * (1 + rowFeePct / 100)).toLocaleString('fa-IR')}
                                              </div>
                                            </td>
                                          )}

                                          <td className="p-2 text-center font-mono text-[11px] font-bold text-stone-500 dark:text-stone-400">
                                            {finWeight}٪
                                          </td>

                                          <td className="p-2">
                                            {isSummary ? (
                                              <div
                                                className="w-full px-2 py-1.5 bg-emerald-100/70 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-800 rounded-lg font-mono font-black text-center text-xs text-emerald-900 dark:text-emerald-300 flex items-center justify-center gap-1 select-none"
                                                title="وزن سرفصل والد به صورت خودکار از جمع اوزان زیرمجموعه‌ها (Roll-up) محاسبه می‌شود"
                                              >
                                                <span>{row.weightPercent !== undefined ? row.weightPercent : 0}٪</span>
                                                <span className="text-[9px]">Σ</span>
                                              </div>
                                            ) : (
                                              <input
                                                type="number"
                                                step="0.01"
                                                value={row.weightPercent !== undefined ? row.weightPercent : 0}
                                                onChange={e => handleUpdateWbsRow(idx, 'weightPercent', Number(e.target.value))}
                                                className={`w-full px-2 py-1.5 border rounded-lg font-mono font-black text-center text-xs ${
                                                  isMain
                                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                                                    : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                                }`}
                                              />
                                            )}
                                          </td>

                                          <td className="p-2">
                                            <input
                                              type="text"
                                              placeholder="مثال: 01FS+5d"
                                              value={row.predecessorCodes || ''}
                                              onChange={e => handleUpdateWbsRow(idx, 'predecessorCodes', e.target.value)}
                                              disabled={isSummary}
                                              className="w-full px-2 py-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg font-mono text-[11px] text-center dir-ltr disabled:opacity-40"
                                            />
                                          </td>

                                          <td className="p-2 min-w-[135px]">
                                            <ShamsiDatePicker
                                              placeholder="1403/01/15"
                                              value={row.baselineStartDate || ''}
                                              onChange={val => handleUpdateWbsRow(idx, 'baselineStartDate', val)}
                                              showClearButton={false}
                                              inputClassName="!px-2 !py-1.5 !pr-7 !pl-2 !bg-stone-50 dark:!bg-stone-800 !border !border-stone-200 dark:!border-stone-700 !rounded-lg font-mono text-center !text-xs dir-ltr"
                                            />
                                          </td>

                                          <td className="p-2 min-w-[135px]">
                                            <ShamsiDatePicker
                                              placeholder="1403/06/30"
                                              value={row.baselineEndDate || ''}
                                              onChange={val => handleUpdateWbsRow(idx, 'baselineEndDate', val)}
                                              showClearButton={false}
                                              inputClassName="!px-2 !py-1.5 !pr-7 !pl-2 !bg-stone-50 dark:!bg-stone-800 !border !border-stone-200 dark:!border-stone-700 !rounded-lg font-mono text-center !text-xs dir-ltr"
                                            />
                                          </td>

                                          <td className="p-2">
                                            <input
                                              type="number"
                                              min={1}
                                              value={row.durationDays || 30}
                                              onChange={e => handleUpdateWbsRow(idx, 'durationDays', Number(e.target.value))}
                                              className="w-full px-1.5 py-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg font-mono text-center text-xs"
                                            />
                                          </td>

                                          <td className="p-2 text-center">
                                            <div
                                              className="flex flex-col items-center gap-0.5"
                                              title={`LS: ${row.lateStartDate || row.baselineStartDate || '-'} | LF: ${row.lateFinishDate || row.baselineEndDate || '-'}`}
                                            >
                                              {isCrit ? (
                                                <span className="px-2 py-0.5 bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-800 rounded-md text-[10px] font-black">
                                                  بحرانی (TF: 0)
                                                </span>
                                              ) : (
                                                <span className="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 rounded-md text-[10px] font-mono font-bold">
                                                  شناوری: {tf} روز
                                                </span>
                                              )}
                                            </div>
                                          </td>

                                          <td className="p-2 text-center">
                                            <div className="flex items-center justify-center gap-1">
                                              <button
                                                type="button"
                                                onClick={() => handleAddChildWbsRow(idx)}
                                                className="p-1.5 text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 rounded-lg cursor-pointer"
                                                title={`افزودن بسته کاری زیرمجموعه برای کد ${row.cbsCode}`}
                                              >
                                                <Plus size={14} />
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => handleRemoveWbsRow(idx)}
                                                className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer"
                                                title="حذف بسته کاری"
                                              >
                                                <Trash2 size={14} />
                                              </button>
                                            </div>
                                          </td>
                                        </tr>
                                      );
                                    }) : (
                                      <tr>
                                        <td colSpan={15} className="p-8 text-center text-stone-400 text-xs italic">
                                          هیچ ردیفی با فیلترهای انتخاب‌شده مطابقت ندارد.
                                        </td>
                                      </tr>
                                    )}
                                  </tbody>
                                </table>
                              </div>

                              {/* Fast Pagination Bar (Shown when > 50 rows) */}
                              {totalWbsPages > 1 && (
                                <div className="flex flex-wrap items-center justify-between gap-2 bg-stone-50 dark:bg-stone-800/70 px-4 py-2.5 rounded-2xl border border-stone-200/80 dark:border-stone-700 text-xs font-bold">
                                  <span className="text-stone-600 dark:text-stone-300">
                                    نمایش ردیف‌های {((safeWbsPage - 1) * WBS_PAGE_SIZE + 1).toLocaleString('fa-IR')} تا {Math.min(safeWbsPage * WBS_PAGE_SIZE, filteredRows.length).toLocaleString('fa-IR')} از مجموع {filteredRows.length.toLocaleString('fa-IR')} ردیف
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={safeWbsPage <= 1}
                                      onClick={() => setWbsPage(p => Math.max(1, p - 1))}
                                      className="px-3 py-1 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg disabled:opacity-40 cursor-pointer"
                                    >
                                      صفحه قبل
                                    </button>
                                    <span className="px-3 py-1 font-mono font-black text-amber-700 dark:text-amber-400">
                                      صفحه {safeWbsPage.toLocaleString('fa-IR')} از {totalWbsPages.toLocaleString('fa-IR')}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={safeWbsPage >= totalWbsPages}
                                      onClick={() => setWbsPage(p => Math.min(totalWbsPages, p + 1))}
                                      className="px-3 py-1 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg disabled:opacity-40 cursor-pointer"
                                    >
                                      صفحه بعد
                                    </button>
                                  </div>
                                </div>
                              )}

                              {/* Bottom Visual Summary: CPM Gantt & Critical Path Preview */}
                              <div className="bg-white dark:bg-stone-900 p-4 rounded-2xl border border-stone-200 dark:border-stone-700 shadow-sm space-y-3">
                                <div className="flex justify-between items-center border-b border-stone-100 dark:border-stone-800 pb-2">
                                  <span className="text-xs font-black text-stone-900 dark:text-white flex items-center gap-2">
                                    <Calendar size={16} className="text-amber-600"/>
                                    <span>پیش‌نمایش گانت و مسیر بحرانی (CPM Critical Path) بسته‌های کاری</span>
                                  </span>
                                  <div className="flex items-center gap-3 text-[10px] font-bold">
                                    <span className="flex items-center gap-1 text-rose-600">
                                      <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block"/> مسیر بحرانی (TF=0)
                                    </span>
                                    <span className="flex items-center gap-1 text-amber-600">
                                      <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block"/> غیربحرانی (دارای شناوری)
                                    </span>
                                  </div>
                                </div>
                                <div className="space-y-2 max-h-[220px] overflow-y-auto custom-scrollbar">
                                  {fullList
                                    .slice(0, 35)
                                    .map((item, gIdx) => {
                                      const weight = item.weightPercent || 0;
                                      const isCrit = Boolean(item.isCriticalPath);
                                      return (
                                        <div key={gIdx} className="space-y-1 p-2.5 rounded-xl bg-stone-50/70 dark:bg-stone-800/40 border border-stone-200/60 dark:border-stone-700">
                                          <div className="flex justify-between text-[10px] font-black text-stone-700 dark:text-stone-300 gap-2">
                                            <span className="font-mono text-stone-900 dark:text-amber-400 truncate flex items-center gap-1.5">
                                              <span>{item.cbsCode} - {item.description}</span>
                                              {item.predecessorCodes && (
                                                <span className="px-1.5 py-0.5 rounded bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-300 text-[9px]">
                                                  پیش‌نیاز: {item.predecessorCodes}
                                                </span>
                                              )}
                                            </span>
                                            <span className="text-stone-500 font-mono shrink-0">
                                              {item.baselineStartDate || '1403/01/15'} تا {item.baselineEndDate || '1403/06/30'} · وزن: {weight}% · شناوری: {item.totalFloatDays ?? 0} روز
                                            </span>
                                          </div>
                                          <div className="w-full bg-stone-200 dark:bg-stone-700 rounded-full h-2 overflow-hidden">
                                            <div
                                              className={`${isCrit ? 'bg-rose-500' : 'bg-amber-500'} h-full rounded-full`}
                                              style={{ width: `${Math.min(100, Math.max(8, weight * 2))}%` }}
                                            />
                                          </div>
                                        </div>
                                      );
                                    })}
                                </div>
                              </div>
                            </>
                          )}

                          {/* Guided Wizard Bottom Navigation Footer (Steps 1, 2 & 3 for Breakdown Contracts; Steps 2 & 3 for Unit-Price Contracts) */}
                          {(unitPriceWizardStep === 1 || unitPriceWizardStep === 2 || unitPriceWizardStep === 3) && (
                            <div className="bg-indigo-950 text-white p-4 rounded-2xl flex flex-wrap items-center justify-between gap-3 shadow-md">
                              {unitPriceWizardStep > 1 ? (
                                <button
                                  type="button"
                                  onClick={() => selectWizardStep(unitPriceWizardStep === 3 ? 2 : 1)}
                                  className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold cursor-pointer"
                                >
                                  {unitPriceWizardStep === 2
                                    ? isUnitPriceContract
                                      ? '➡️ بازگشت به گام ۱ (جدول برآورد فهرست‌بها BOQ)'
                                      : '➡️ بازگشت به گام ۱ (تعریف ساختار شکست و مراکز هزینه)'
                                    : isUnitPriceContract
                                      ? '➡️ بازگشت به گام ۲ (ساختار شکست و نگاشت آیتم‌ها)'
                                      : '➡️ بازگشت به گام ۲ (برآورد مبالغ و تراز اوزان)'}
                                </button>
                              ) : (
                                <div className="flex items-center gap-2 text-xs font-black">
                                  <span className="px-2 py-0.5 rounded bg-amber-400 text-stone-950 text-[10px]">
                                    پایان گام ۱
                                  </span>
                                  <span>
                                    {fullList.length.toLocaleString('fa-IR')} ردیف ساختار شکست ({mainCount.toLocaleString('fa-IR')} سطح اصلی · {subCount.toLocaleString('fa-IR')} بسته کاری فرعی)
                                  </span>
                                </div>
                              )}

                              <div className="text-[11px] font-bold text-indigo-200">
                                {unitPriceWizardStep === 1
                                  ? 'پس از تعریف درختواره ساختار شکست و مراکز هزینه، به گام ۲ بروید تا مبالغ و اوزان محاسبه شوند.'
                                  : unitPriceWizardStep === 2
                                    ? isUnitPriceContract
                                      ? `پوشش نگاشت آیتم‌ها: ${mappedBoqItemsCount.toLocaleString('fa-IR')} از ${boqItems.length.toLocaleString('fa-IR')} ردیف برآورد (${boqCoveragePct.toLocaleString('fa-IR')}٪)`
                                      : `جمع مبالغ بسته‌های کاری: ${totalMainBudget.toLocaleString('fa-IR')} ${formData.currency || 'تومان'} | جمع اوزان سطوح اصلی: ${totalW.toLocaleString('fa-IR')}٪`
                                    : `مسیر بحرانی: ${critCount.toLocaleString('fa-IR')} فعالیت بحرانی (Total Float = 0) | جمع اوزان سطوح اصلی: ${totalW.toLocaleString('fa-IR')}٪`}
                              </div>

                              {unitPriceWizardStep === 1 ? (
                                <button
                                  type="button"
                                  onClick={() => selectWizardStep(2)}
                                  className="px-5 py-2.5 bg-amber-400 hover:bg-amber-300 text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
                                >
                                  <span>تأیید ساختار شکست و رفتن به گام ۲ (برآورد مبالغ و تراز اوزان ۱۰۰٪)</span>
                                  <span>⬅️</span>
                                </button>
                              ) : unitPriceWizardStep === 2 ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (fullList.length > 0) {
                                      handleRunCpmCalculation(false);
                                    }
                                    selectWizardStep(3);
                                  }}
                                  className="px-5 py-2.5 bg-amber-400 hover:bg-amber-300 text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
                                >
                                  <span>
                                    {isUnitPriceContract
                                      ? 'تأیید ساختار شکست و رفتن به گام ۳ (زمان‌بندی و محاسبه CPM)'
                                      : 'تأیید مبالغ و اوزان و رفتن به گام ۳ (زمان‌بندی و محاسبه CPM)'}
                                  </span>
                                  <span>⬅️</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (fullList.length > 0) {
                                      handleRunCpmCalculation(true);
                                    }
                                    selectWizardStep(4);
                                  }}
                                  className="px-5 py-2.5 bg-emerald-400 hover:bg-emerald-300 text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
                                >
                                  <span>تأیید شبکه CPM و رفتن به گام ۴ (کنترل نهایی و گانت‌چارت)</span>
                                  <span>⬅️</span>
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}

                      {/* INTERACTIVE VISUAL BOQ-TO-WBS MAPPING MODAL (تخصیص آیتم‌های فهرست‌بها، ستاره‌دار و فاکتوری به فعالیت‌های WBS اجرایی) */}
                      {mappingModalWbsIdx !== null && fullList[mappingModalWbsIdx] && (() => {
                        const targetWbs = fullList[mappingModalWbsIdx];
                        const mappedSet = new Set((targetWbs.mappedBoqCodes || []).map(c => String(c).trim()));
                        const modalBoqCandidates = boqItems.filter(it => {
                          const d: DisciplineKey = (it.discipline as DisciplineKey) || 'CIVIL';
                          if (mappingModalDiscFilter !== 'ALL' && d !== mappingModalDiscFilter) return false;
                          const t = it.itemType || 'NORMAL';
                          if (mappingModalTypeFilter !== 'ALL' && t !== mappingModalTypeFilter) return false;
                          const q = mappingModalSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            String(it.code || '').toLowerCase().includes(q) ||
                            String(it.description || '').toLowerCase().includes(q)
                          );
                        });

                        const mappedItemsSum = boqItems
                          .filter(it => mappedSet.has(String(it.code).trim()))
                          .reduce(
                            (s, it) => s + (Math.round(Number(it.quantity || 0) * Number(it.unitPrice || 0)) || Number(it.total || 0)),
                            0
                          );

                        return (
                          <div className="fixed inset-0 z-[220] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
                            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-3xl shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden text-right" dir="rtl">
                              {/* Modal Header */}
                              <div className="p-4 sm:p-5 bg-indigo-950 text-white flex items-center justify-between gap-3">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <span className="px-2.5 py-0.5 rounded-lg bg-amber-400 text-stone-950 font-mono font-black text-xs">
                                      WBS {targetWbs.cbsCode}
                                    </span>
                                    <h4 className="text-sm font-black">
                                      تخصیص آیتم‌های فهرست‌بها، ستاره‌دار ⭐ و فاکتوری 🧾 به فعالیت: {targetWbs.description}
                                    </h4>
                                  </div>
                                  <p className="text-[11px] text-indigo-200 font-bold mt-1">
                                    آیتم‌های برآورد مرتبط با این فعالیت کارگاهی را تیک بزنید؛ بودجه پایه (BAC) و وزن مالی این بسته کاری به صورت خودکار از جمع ردیف‌های انتخاب‌شده محاسبه می‌شود.
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setMappingModalWbsIdx(null)}
                                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                                >
                                  <X size={18} />
                                </button>
                              </div>

                              {/* Filter Bar */}
                              <div className="p-3.5 bg-stone-50 dark:bg-stone-800/80 border-b border-stone-200 dark:border-stone-700 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {([
                                    { key: 'ALL', label: 'همه رشته‌ها' },
                                    { key: 'CIVIL', label: 'ابنیه و سیویل' },
                                    { key: 'MECHANICAL', label: 'تاسیسات مکانیکی' },
                                    { key: 'ELECTRICAL', label: 'تاسیسات برقی' },
                                    { key: 'ROAD', label: 'راه و محوطه' }
                                  ] as const).map(dTab => (
                                    <button
                                      key={dTab.key}
                                      type="button"
                                      onClick={() => setMappingModalDiscFilter(dTab.key)}
                                      className={`px-2.5 py-1 rounded-xl text-[11px] font-black cursor-pointer ${
                                        mappingModalDiscFilter === dTab.key
                                          ? 'bg-indigo-600 text-white'
                                          : 'bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-700'
                                      }`}
                                    >
                                      {dTab.label}
                                    </button>
                                  ))}
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <select
                                    value={mappingModalTypeFilter}
                                    onChange={e => setMappingModalTypeFilter(e.target.value as any)}
                                    className="px-2.5 py-1.5 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-bold"
                                  >
                                    <option value="ALL">همه انواع (پایه / ستاره‌دار / فاکتوری)</option>
                                    <option value="NORMAL">فهرست‌بهای پایه</option>
                                    <option value="STARRED">ستاره‌دار ⭐</option>
                                    <option value="INVOICE">فاکتوری 🧾</option>
                                  </select>

                                  <div className="relative">
                                    <Search size={14} className="absolute right-2.5 top-2 text-stone-400" />
                                    <input
                                      type="text"
                                      placeholder="جستجوی کد یا شرح آیتم..."
                                      value={mappingModalSearch}
                                      onChange={e => setMappingModalSearch(e.target.value)}
                                      className="pr-8 pl-3 py-1 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-bold w-48 outline-none focus:border-indigo-500"
                                    />
                                  </div>
                                </div>
                              </div>

                              {/* Candidate BOQ Items Table */}
                              <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
                                {boqItems.length === 0 ? (
                                  <div className="p-8 text-center text-stone-500 text-xs font-bold space-y-2">
                                    <p>هنوز ردیفی در جدول برآورد فهرست‌بها (BOQ) ثبت نشده است.</p>
                                    <p className="text-[11px] text-stone-400">
                                      می‌توانید ابتدا در تب «۱. جدول برآورد مقادیر و بهای واحد (BOQ)» ردیف‌های فهرست‌بها، ستاره‌دار یا فاکتوری را وارد کرده و سپس به این فعالیت تخصیص دهید.
                                    </p>
                                  </div>
                                ) : (
                                  <table className="w-full text-right text-xs border border-stone-200 dark:border-stone-700 rounded-2xl overflow-hidden">
                                    <thead className="bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 font-black text-[11px]">
                                      <tr>
                                        <th className="p-2.5 w-12 text-center">انتخاب</th>
                                        <th className="p-2.5 w-24 text-center">دفترچه</th>
                                        <th className="p-2.5 w-24 text-center font-mono">کد آیتم</th>
                                        <th className="p-2.5">شرح ردیف فهرست‌بها / ستاره‌دار / فاکتوری</th>
                                        <th className="p-2.5 w-24 text-center">نوع</th>
                                        <th className="p-2.5 w-24 text-center">مقدار</th>
                                        <th className="p-2.5 w-32 text-center">مبلغ پایه (ریال)</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-100 dark:divide-stone-800 font-bold">
                                      {modalBoqCandidates.map((it, bIdx) => {
                                        const isChecked = mappedSet.has(String(it.code).trim());
                                        const amt =
                                          Math.round(Number(it.quantity || 0) * Number(it.unitPrice || 0)) ||
                                          Number(it.total || 0);
                                        return (
                                          <tr
                                            key={`${it.code}_${bIdx}`}
                                            onClick={() => handleToggleBoqItemInWbsPackage(mappingModalWbsIdx, it.code)}
                                            className={`cursor-pointer transition-colors ${
                                              isChecked
                                                ? 'bg-indigo-50/90 dark:bg-indigo-950/50'
                                                : 'hover:bg-stone-50 dark:hover:bg-stone-800/40'
                                            }`}
                                          >
                                            <td className="p-2.5 text-center">
                                              <input
                                                type="checkbox"
                                                checked={isChecked}
                                                onChange={() => {}}
                                                className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                                              />
                                            </td>
                                            <td className="p-2.5 text-center text-[10px]">
                                              {it.disciplineTitle || 'ابنیه'}
                                            </td>
                                            <td className="p-2.5 text-center font-mono font-black text-indigo-700 dark:text-indigo-300">
                                              {it.code}
                                            </td>
                                            <td className="p-2.5 text-stone-800 dark:text-stone-200">
                                              {it.description}
                                            </td>
                                            <td className="p-2.5 text-center text-[10px]">
                                              {it.itemType === 'STARRED' ? (
                                                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-black">ستاره‌دار ⭐</span>
                                              ) : it.itemType === 'INVOICE' ? (
                                                <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-black">فاکتوری 🧾</span>
                                              ) : (
                                                <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-600">فهرست‌بها</span>
                                              )}
                                            </td>
                                            <td className="p-2.5 text-center font-mono">
                                              {Number(it.quantity || 0).toLocaleString('fa-IR')} {it.unit}
                                            </td>
                                            <td className="p-2.5 text-center font-mono font-black text-stone-900 dark:text-white">
                                              {amt.toLocaleString('fa-IR')}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                )}
                              </div>

                              {/* Modal Footer */}
                              <div className="p-4 bg-stone-100 dark:bg-stone-800 border-t border-stone-200 dark:border-stone-700 flex flex-wrap items-center justify-between gap-3">
                                <div className="flex flex-wrap items-center gap-4 text-xs font-black">
                                  <span className="text-indigo-700 dark:text-indigo-300">
                                    تعداد آیتم‌های متصل به «{targetWbs.description}»: {mappedSet.size.toLocaleString('fa-IR')} ردیف
                                  </span>
                                  <span className="text-emerald-700 dark:text-emerald-400 font-mono">
                                    جمع مبلغ برآورد این بسته کاری: {mappedItemsSum.toLocaleString('fa-IR')} {formData.currency || 'تومان'}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setMappingModalWbsIdx(null)}
                                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black cursor-pointer shadow-sm"
                                >
                                  تأیید و بستن پنجره نگاشت
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}

                {/* TAB 3: WARRANTIES & ENGINEERING INSURANCES */}
                {activeModalTab === 'warranties' && (
                  <div className="space-y-6 animate-fadeIn text-right" dir="rtl">
                    <div className="p-4 bg-[#faf8f4] border border-stone-200/80 rounded-3xl text-right flex flex-wrap justify-between items-center gap-3">
                      <div className="space-y-1">
                        <span className="text-xs font-black text-stone-800 block">🛡️ مدیریت تضامین بانکی و بیمه‌نامه‌های کارگاهی (CAR و مسئولیت مدنی)</span>
                        <p className="text-[10px] text-stone-500 font-bold">
                          ثبت، پایش هوشمند تاریخ انقضا، تمدید و آزادسازی ضمانت‌نامه‌های پیش‌پرداخت، حسن انجام تعهدات، استرداد کسورات و بیمه‌نامه‌های تمام‌خطر پیمانکاران.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsAddWarrantyOpen(!isAddWarrantyOpen)}
                        className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        {isAddWarrantyOpen ? 'بستن فرم ثبت' : '➕ ثبت تضمین یا بیمه‌نامه جدید'}
                      </button>
                    </div>

                    {isAddWarrantyOpen && (
                      <div className="p-5 bg-[#faf8f4] border border-amber-200 rounded-3xl space-y-4 animate-fadeIn">
                        <h4 className="text-xs font-black text-stone-900">📝 فرم ثبت ضمانت‌نامه بانکی یا بیمه‌نامه کارگاهی جدید</h4>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          <div>
                            <label className="text-[10px] font-black text-stone-500 block mb-1">نوع سند تضمین / بیمه‌نامه</label>
                            <select
                              value={warrantyForm.type}
                              onChange={e => setWarrantyForm({...warrantyForm, type: e.target.value as any})}
                              className="w-full p-3 bg-white border border-stone-200 rounded-xl text-xs font-bold"
                            >
                              <option value="PERFORMANCE_BOND">ضمانت‌نامه حسن انجام تعهدات (Performance Bond)</option>
                              <option value="ADVANCE_PAYMENT">ضمانت‌نامه پیش‌پرداخت (Advance Payment)</option>
                              <option value="RETAINAGE">ضمانت‌نامه استرداد کسور وجه‌الضمان (Retention)</option>
                              <option value="BID_BOND">ضمانت‌نامه شرکت در مناقصه (Bid Bond)</option>
                              <option value="INSURANCE_CAR">بیمه‌نامه تمام‌خطر پیمانکاران (CAR Insurance)</option>
                              <option value="THIRD_PARTY_INSURANCE">بیمه مسئولیت مدنی کارفرما و اشخاص ثالث</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] font-black text-stone-500 block mb-1">شماره سپام / شماره بیمه‌نامه (مرجع)</label>
                            <input
                              placeholder="مثال: ض/403/9812"
                              value={warrantyForm.referenceNumber || ''}
                              onChange={e => setWarrantyForm({...warrantyForm, referenceNumber: e.target.value})}
                              className="w-full p-3 bg-white border border-stone-200 rounded-xl text-xs font-mono font-bold text-center"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-black text-stone-500 block mb-1">مبلغ تضمین / سقف تعهد بیمه</label>
                            <div className="relative">
                              <input
                                type="text"
                                placeholder="مبلغ..."
                                value={warrantyForm.amount ? new Intl.NumberFormat('en-US').format(warrantyForm.amount) : ''}
                                onChange={e => {
                                  const clean = e.target.value.replace(/,/g, '');
                                  const val = clean === '' ? 0 : Number(clean);
                                  if (!isNaN(val)) {
                                    setWarrantyForm({...warrantyForm, amount: val});
                                  }
                                }}
                                className="w-full p-3 pl-14 bg-white border border-stone-200 rounded-xl text-xs font-mono font-black text-left ltr"
                              />
                              <span className="absolute left-3.5 top-3.5 text-[9px] font-bold text-stone-400">{formData.currency || 'تومان'}</span>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                          <div className="md:col-span-2">
                            <label className="text-[10px] font-black text-stone-500 block mb-1">بانک صادرکننده / شرکت بیمه‌گر</label>
                            <input
                              placeholder="مثال: بانک ملت شعبه مرکزی / بیمه ایران"
                              value={warrantyForm.issuerBank || ''}
                              onChange={e => setWarrantyForm({...warrantyForm, issuerBank: e.target.value})}
                              className="w-full p-3 bg-white border border-stone-200 rounded-xl text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-black text-stone-500 block mb-1">تاریخ صدور</label>
                            <ShamsiDatePicker
                              placeholder="1403/02/01"
                              value={warrantyForm.issueDate || ''}
                              onChange={val => setWarrantyForm({ ...warrantyForm, issueDate: val })}
                              inputClassName="!p-3 !bg-white !border-stone-200 !rounded-xl !text-xs !font-bold !text-center"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-black text-stone-500 block mb-1">تاریخ سررسید / انقضا</label>
                            <ShamsiDatePicker
                              placeholder="1404/02/01"
                              value={warrantyForm.expiryDate || ''}
                              onChange={val => setWarrantyForm({ ...warrantyForm, expiryDate: val })}
                              inputClassName="!p-3 !bg-white !border-stone-200 !rounded-xl !text-xs !font-bold !text-center"
                            />
                          </div>
                        </div>

                        <div className="flex justify-end gap-2 pt-2">
                          <button
                            type="button"
                            onClick={handleAddWarranty}
                            className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black rounded-xl shadow-md transition-all cursor-pointer"
                          >
                            ✅ ثبت در فهرست تضامین پیمان
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Form for Editing Warranty */}
                    {editingWarranty && (
                      <div className="p-4 bg-amber-50/60 border border-amber-200 rounded-2xl space-y-3 animate-fadeIn">
                        <div className="flex justify-between items-center border-b border-amber-200 pb-2">
                          <span className="text-xs font-black text-amber-900">✏️ ویرایش اطلاعات تضمین / بیمه‌نامه</span>
                          <button type="button" onClick={() => setEditingWarranty(null)} className="text-stone-400 hover:text-stone-700 text-xs font-bold cursor-pointer">✕ انصراف</button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                          <div>
                            <label className="text-[10px] font-bold text-stone-500 block mb-1">نوع سند</label>
                            <select
                              value={editingWarranty.type}
                              onChange={e => setEditingWarranty({...editingWarranty, type: e.target.value as any})}
                              className="w-full p-2.5 bg-white border border-stone-200 rounded-xl text-xs font-bold"
                            >
                              <option value="PERFORMANCE_BOND">حسن انجام تعهدات</option>
                              <option value="ADVANCE_PAYMENT">پیش‌پرداخت</option>
                              <option value="RETAINAGE">استرداد کسور وجه‌الضمان</option>
                              <option value="BID_BOND">شرکت در مناقصه</option>
                              <option value="INSURANCE_CAR">بیمه تمام‌خطر پیمانکاران (CAR)</option>
                              <option value="THIRD_PARTY_INSURANCE">بیمه مسئولیت مدنی و اشخاص ثالث</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-stone-500 block mb-1">شماره مرجع/سند</label>
                            <input
                              value={editingWarranty.referenceNumber}
                              onChange={e => setEditingWarranty({...editingWarranty, referenceNumber: e.target.value})}
                              className="w-full p-2.5 bg-white border border-stone-200 rounded-xl text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-stone-500 block mb-1">بانک / بیمه‌گر</label>
                            <input
                              value={editingWarranty.issuerBank}
                              onChange={e => setEditingWarranty({...editingWarranty, issuerBank: e.target.value})}
                              className="w-full p-2.5 bg-white border border-stone-200 rounded-xl text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-stone-500 block mb-1">وضعیت سند</label>
                            <select
                              value={editingWarranty.status}
                              onChange={e => setEditingWarranty({...editingWarranty, status: e.target.value as any})}
                              className="w-full p-2.5 bg-white border border-stone-200 rounded-xl text-xs font-bold"
                            >
                              <option value="ACTIVE">معتبر و فعال</option>
                              <option value="EXTENDED">تمدید شده</option>
                              <option value="RELEASED">آزاد شده / مسترد به پیمانکار</option>
                              <option value="EXPIRED">منقضی شده</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-stone-500 block mb-1">مبلغ ({formData.currency || 'تومان'})</label>
                            <input
                              type="number"
                              value={editingWarranty.amount}
                              onChange={e => setEditingWarranty({...editingWarranty, amount: Number(e.target.value)})}
                              className="w-full p-2.5 bg-white border border-stone-200 rounded-xl text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-stone-500 block mb-1">تاریخ صدور</label>
                            <ShamsiDatePicker
                              value={editingWarranty.issueDate}
                              onChange={val => setEditingWarranty({ ...editingWarranty, issueDate: val })}
                              inputClassName="!p-2.5 !bg-white !border-stone-200 !rounded-xl !text-xs !font-bold !text-center"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-stone-500 block mb-1">تاریخ انقضا</label>
                            <ShamsiDatePicker
                              value={editingWarranty.expiryDate}
                              onChange={val => setEditingWarranty({ ...editingWarranty, expiryDate: val })}
                              inputClassName="!p-2.5 !bg-white !border-stone-200 !rounded-xl !text-xs !font-bold !text-center"
                            />
                          </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                          <button type="button" onClick={() => setEditingWarranty(null)} className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold rounded-xl cursor-pointer">انصراف</button>
                          <button type="button" onClick={handleSaveEditWarranty as any} className="px-4 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black rounded-xl shadow-sm cursor-pointer">ذخیره تغییرات سند</button>
                        </div>
                      </div>
                    )}

                    <div className="bg-white border border-stone-200/80 rounded-3xl overflow-hidden shadow-sm">
                      <div className="overflow-x-auto">
                        <table className="w-full text-right text-xs min-w-[820px]">
                          <thead className="bg-[#faf8f4] text-stone-500 font-black border-b border-stone-200/70">
                            <tr>
                              <th className="p-3.5">نوع تضمین / بیمه‌نامه</th>
                              <th className="p-3.5">شماره مرجع</th>
                              <th className="p-3.5">بانک / بیمه‌گر</th>
                              <th className="p-3.5">مبلغ</th>
                              <th className="p-3.5 text-center">تاریخ صدور</th>
                              <th className="p-3.5 text-center">تاریخ انقضا</th>
                              <th className="p-3.5 text-center">وضعیت و شمارش معکوس</th>
                              <th className="p-3.5 text-center w-24">عملیات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 font-bold">
                            {(formData.warranties || []).map(w => {
                              const st = getWarrantyStatusInfo(w);
                              return (
                                <tr key={w.id} className="hover:bg-stone-50/50 transition-colors">
                                  <td className="p-3.5 text-stone-900">
                                    {w.type === 'PERFORMANCE_BOND' ? 'حسن انجام تعهدات' :
                                     w.type === 'ADVANCE_PAYMENT' ? 'پیش‌پرداخت' :
                                     w.type === 'INSURANCE_CAR' ? 'بیمه تمام‌خطر پیمانکاران (CAR)' :
                                     w.type === 'THIRD_PARTY_INSURANCE' ? 'بیمه مسئولیت مدنی و ثالث' :
                                     w.type === 'BID_BOND' ? 'شرکت در مناقصه' :
                                     w.type === 'RETAINAGE' ? 'استرداد کسورات وجه‌الضمان' : w.type}
                                  </td>
                                  <td className="p-3.5 font-mono text-stone-600">{w.referenceNumber}</td>
                                  <td className="p-3.5 text-stone-600">{w.issuerBank}</td>
                                  <td className="p-3.5 font-mono text-amber-700 font-black">{(w.amount || 0).toLocaleString('fa-IR')} {formData.currency || 'تومان'}</td>
                                  <td className="p-3.5 text-center font-mono text-stone-500">{w.issueDate}</td>
                                  <td className="p-3.5 text-center font-mono text-stone-500">{w.expiryDate}</td>
                                  <td className="p-3.5 text-center">
                                    <span className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-black ${
                                      st.tone === 'valid' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                                      st.tone === 'warning' ? 'bg-amber-50 text-amber-800 border border-amber-200' :
                                      st.tone === 'expired' ? 'bg-rose-50 text-rose-700 border border-rose-200' :
                                      'bg-stone-100 text-stone-500'
                                    }`}>
                                      {st.label}
                                    </span>
                                  </td>
                                  <td className="p-3.5 text-center">
                                    <div className="flex items-center justify-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => setEditingWarranty(w)}
                                        className="p-1.5 text-stone-600 hover:text-amber-600 hover:bg-stone-100 rounded-lg transition-colors cursor-pointer"
                                        title="ویرایش"
                                      >
                                        <Edit3 size={14} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveWarranty(w.id, w.referenceNumber)}
                                        className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                                        title="حذف"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                            {(formData.warranties || []).length === 0 && (
                              <tr>
                                <td colSpan={8} className="p-8 text-center text-stone-400 italic">هیچ ضمانت‌نامه یا بیمه‌نامه‌ای برای این پیمان ثبت نشده است.</td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 4: REVISIONS, VARIATION ORDERS & LEGAL 25% GAUGE */}
                {activeModalTab === 'revisions' && (
                  <div className="space-y-6 animate-fadeIn text-right" dir="rtl">
                    {/* Live Article 29 (±25%) Legal Monitor Card */}
                    <div className="p-5 bg-[#faf8f4] border border-stone-200/80 rounded-3xl space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <span className="text-xs font-black text-stone-900 flex items-center gap-2">
                            <Scale size={18} className="text-amber-600" />
                            <span>کنترل هوشمند سقف قانونی ۲۵٪ افزایش و کاهش مقادیر (ماده ۲۹ شرایط عمومی پیمان)</span>
                          </span>
                          <p className="text-[10px] font-bold text-stone-500 mt-0.5">
                            طبق ماده ۲۹ شرایط عمومی پیمان، مجموع افزایش یا کاهش مقادیر و کارهای جدید نباید از ۲۵٪ مبلغ اولیه پیمان تجاوز نماید.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsAddRevisionOpen(!isAddRevisionOpen)}
                          className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          {isAddRevisionOpen ? 'بستن فرم ثبت' : '➕ ثبت الحاقیه / دستورکار جدید'}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div className="p-3.5 bg-white rounded-2xl border border-stone-200/70 space-y-1.5">
                          <div className="flex justify-between text-[10px] font-black">
                            <span className="text-stone-500">تغییرات افزایشی (سقف مجاز +۲۵٪)</span>
                            <span className={modalFin.positivePct > 25 ? 'text-rose-600' : 'text-emerald-600'}>{modalFin.positivePct}٪ از ۲۵٪</span>
                          </div>
                          <div className="w-full bg-stone-200 h-2 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${modalFin.positivePct > 25 ? 'bg-rose-500' : modalFin.positivePct >= 20 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                              style={{ width: `${Math.min(100, (modalFin.positivePct / 25) * 100)}%` }}
                            />
                          </div>
                          <span className="text-[10px] font-mono font-bold text-stone-500 block">
                            سقف مجاز (+۲۵٪): {modalFin.maxCeiling25.toLocaleString('fa-IR')} {formData.currency || 'تومان'}
                          </span>
                        </div>

                        <div className="p-3.5 bg-white rounded-2xl border border-stone-200/70 space-y-1.5">
                          <div className="flex justify-between text-[10px] font-black">
                            <span className="text-stone-500">تغییرات کاهشی (کف مجاز -۲۵٪)</span>
                            <span className={modalFin.negativePct > 25 ? 'text-rose-600' : 'text-blue-600'}>{modalFin.negativePct}٪ از ۲۵٪</span>
                          </div>
                          <div className="w-full bg-stone-200 h-2 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${modalFin.negativePct > 25 ? 'bg-rose-500' : 'bg-blue-500'}`}
                              style={{ width: `${Math.min(100, (modalFin.negativePct / 25) * 100)}%` }}
                            />
                          </div>
                          <span className="text-[10px] font-mono font-bold text-stone-500 block">
                            کف مجاز (-۲۵٪): {modalFin.minFloor25.toLocaleString('fa-IR')} {formData.currency || 'تومان'}
                          </span>
                        </div>

                        <div className="p-3.5 bg-white rounded-2xl border border-stone-200/70 flex flex-col justify-between">
                          <span className="text-[10px] font-black text-stone-500">سقف مبلغ جاری پیمان و مجموع تمدیدها</span>
                          <div className="text-sm font-mono font-black text-stone-900">
                            {modalFin.currentCeiling.toLocaleString('fa-IR')} {formData.currency || 'تومان'}
                          </div>
                          <span className="text-[10px] font-bold text-amber-700">
                            مجموع تمدیدهای مصوب: +{modalTm.extensionDays} روز تقویمی
                          </span>
                        </div>
                      </div>
                    </div>

                    {isAddRevisionOpen && (
                      <div className="p-5 bg-[#faf8f4] border border-amber-200 rounded-3xl space-y-4 animate-fadeIn">
                        <h4 className="text-xs font-black text-stone-900">📝 فرم ابلاغ الحاقیه، دستورکار یا تمدید مدت پیمان</h4>
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                          <div>
                            <label className="text-[10px] font-black text-stone-500 block mb-1">نوع ابلاغیه</label>
                            <select
                              value={revisionForm.type}
                              onChange={e => setRevisionForm({...revisionForm, type: e.target.value as any})}
                              className="w-full p-3 bg-white border border-stone-200 rounded-xl text-xs font-bold"
                            >
                              <option value="AMENDMENT">الحاقیه افزایش/کاهش مبلغ (±۲۵٪)</option>
                              <option value="TIME_EXTENSION">تمدید مجاز مدت پیمان (ماده ۳۰)</option>
                              <option value="PRICE_ADJUSTMENT">تعدیل آحاد بها (Price Adjustment)</option>
                              <option value="SCOPE_CHANGE">دستورکار تغییر احجام و مشخصات فنی</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] font-black text-stone-500 block mb-1">عنوان / شماره نسخه الحاقیه *</label>
                            <input
                              placeholder="مثال: الحاقیه شماره ۱"
                              value={revisionForm.version || ''}
                              onChange={e => setRevisionForm({...revisionForm, version: e.target.value})}
                              className="w-full p-3 bg-white border border-stone-200 rounded-xl text-xs font-bold text-center"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-black text-stone-500 block mb-1">شماره نامه ابلاغیه / دستورکار</label>
                            <input
                              placeholder="مثال: 1403/2450/ص"
                              value={revisionForm.orderNumber || ''}
                              onChange={e => setRevisionForm({...revisionForm, orderNumber: e.target.value})}
                              className="w-full p-3 bg-white border border-stone-200 rounded-xl text-xs font-mono font-bold text-center"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-black text-stone-500 block mb-1">ماده قانونی مستند</label>
                            <select
                              value={revisionForm.clauseRef || 'ماده ۲۹ شرایط عمومی پیمان'}
                              onChange={e => setRevisionForm({...revisionForm, clauseRef: e.target.value})}
                              className="w-full p-3 bg-white border border-stone-200 rounded-xl text-xs font-bold"
                            >
                              <option value="ماده ۲۹ شرایط عمومی پیمان">ماده ۲۹ (تغییر مقادیر کار تا ۲۵٪)</option>
                              <option value="ماده ۳۰ شرایط عمومی پیمان">ماده ۳۰ (تغییر مدت و تمدید پیمان)</option>
                              <option value="ماده ۴۹ شرایط عمومی پیمان">ماده ۴۹ (تعلیق پیمان)</option>
                              <option value="ماده ۳۷ و تعدیل">بخشنامه تعدیل آحادبها</option>
                              <option value="توافق‌نامه و متمم خاص">توافق‌نامه و متمم خاص پیمان</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          <div>
                            <label className="text-[10px] font-black text-stone-500 block mb-1">تاریخ ابلاغ کارفرما</label>
                            <ShamsiDatePicker
                              placeholder="1403/05/15"
                              value={revisionForm.date || ''}
                              onChange={val => setRevisionForm({ ...revisionForm, date: val })}
                              inputClassName="!p-3 !bg-white !border-stone-200 !rounded-xl !text-xs !font-bold !text-center"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-black text-stone-500 block mb-1">اثر مالی الحاقیه (مثبت یا منفی)</label>
                            <div className="relative">
                              <input
                                type="number"
                                placeholder="مثال: 5000000000"
                                value={revisionForm.amountDifference || ''}
                                onChange={e => setRevisionForm({...revisionForm, amountDifference: Number(e.target.value)})}
                                className="w-full p-3 pl-14 bg-white border border-stone-200 rounded-xl text-xs font-mono font-black text-left ltr"
                              />
                              <span className="absolute left-3.5 top-3.5 text-[9px] font-bold text-stone-400">{formData.currency || 'تومان'}</span>
                            </div>
                          </div>
                          <div>
                            <label className="text-[10px] font-black text-stone-500 block mb-1">اثر زمانی الحاقیه (روز تقویمی)</label>
                            <div className="relative">
                              <input
                                type="number"
                                placeholder="تعداد روز تمدید..."
                                value={revisionForm.durationDifference || ''}
                                onChange={e => setRevisionForm({...revisionForm, durationDifference: Number(e.target.value)})}
                                className="w-full p-3 pl-10 bg-white border border-stone-200 rounded-xl text-xs font-mono font-bold text-center"
                              />
                              <span className="absolute left-3.5 top-3.5 text-[10px] font-bold text-stone-400">روز</span>
                            </div>
                          </div>
                        </div>

                        <div>
                          <label className="text-[10px] font-black text-stone-500 block mb-1">شرح علت و موضوع ابلاغیه تغییرات *</label>
                          <textarea
                            rows={2}
                            placeholder="علت ابلاغ الحاقیه، دستورکار یا لایحه تاخیرات مجاز را شرح دهید..."
                            value={revisionForm.changesDescription || ''}
                            onChange={e => setRevisionForm({...revisionForm, changesDescription: e.target.value})}
                            className="w-full p-3 bg-white border border-stone-200 rounded-xl text-xs font-bold"
                          />
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={handleAddRevision}
                            className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black rounded-xl shadow-md transition-all cursor-pointer"
                          >
                            ✅ ثبت و اعمال در سقف پیمان
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Form for Editing Revision */}
                    {editingRevision && (
                      <div className="p-4 bg-blue-50/50 border border-blue-200 rounded-2xl space-y-3 animate-fadeIn">
                        <div className="flex justify-between items-center border-b border-blue-200 pb-2">
                          <span className="text-xs font-black text-blue-900">✏️ ویرایش الحاقیه / دستورکار</span>
                          <button type="button" onClick={() => setEditingRevision(null)} className="text-stone-400 hover:text-stone-700 text-xs font-bold cursor-pointer">✕ انصراف</button>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <div>
                            <label className="text-[10px] font-bold text-stone-500 block mb-1">نوع ابلاغیه</label>
                            <select
                              value={editingRevision.type}
                              onChange={e => setEditingRevision({...editingRevision, type: e.target.value as any})}
                              className="w-full p-2.5 bg-white border border-stone-200 rounded-xl text-xs font-bold"
                            >
                              <option value="TIME_EXTENSION">تمدید مدت زمان پیمان</option>
                              <option value="AMENDMENT">الحاقیه تغییر مبلغ (±۲۵٪)</option>
                              <option value="PRICE_ADJUSTMENT">تعدیل آحاد بها</option>
                              <option value="SCOPE_CHANGE">تغییر احجام و مشخصات فنی</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-stone-500 block mb-1">عنوان الحاقیه</label>
                            <input
                              value={editingRevision.version}
                              onChange={e => setEditingRevision({...editingRevision, version: e.target.value})}
                              className="w-full p-2.5 bg-white border border-stone-200 rounded-xl text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-stone-500 block mb-1">شماره ابلاغ / مستند</label>
                            <input
                              value={editingRevision.orderNumber || ''}
                              onChange={e => setEditingRevision({...editingRevision, orderNumber: e.target.value})}
                              className="w-full p-2.5 bg-white border border-stone-200 rounded-xl text-xs font-mono font-bold"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-stone-500 block mb-1">تاریخ ابلاغ</label>
                            <ShamsiDatePicker
                              value={editingRevision.date}
                              onChange={val => setEditingRevision({ ...editingRevision, date: val })}
                              inputClassName="!p-2.5 !bg-white !border-stone-200 !rounded-xl !text-xs !font-bold !text-center"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-stone-500 block mb-1">تغییر مبلغ ({formData.currency || 'تومان'})</label>
                            <input
                              type="number"
                              value={editingRevision.amountDifference}
                              onChange={e => setEditingRevision({...editingRevision, amountDifference: Number(e.target.value)})}
                              className="w-full p-2.5 bg-white border border-stone-200 rounded-xl text-xs font-mono font-bold"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-stone-500 block mb-1">تغییر زمان (روز)</label>
                            <input
                              type="number"
                              value={editingRevision.durationDifference}
                              onChange={e => setEditingRevision({...editingRevision, durationDifference: Number(e.target.value)})}
                              className="w-full p-2.5 bg-white border border-stone-200 rounded-xl text-xs font-mono font-bold text-center"
                            />
                          </div>
                        </div>
                        <div className="flex justify-end gap-2 pt-2">
                          <button type="button" onClick={() => setEditingRevision(null)} className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold rounded-xl cursor-pointer">انصراف</button>
                          <button type="button" onClick={handleSaveEditRevision as any} className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl shadow-sm cursor-pointer">ذخیره تغییرات الحاقیه</button>
                        </div>
                      </div>
                    )}

                    <div className="bg-white border border-stone-200/80 rounded-3xl overflow-hidden shadow-sm">
                      <div className="overflow-x-auto">
                        <table className="w-full text-right text-xs min-w-[820px]">
                          <thead className="bg-[#faf8f4] text-stone-500 font-black border-b border-stone-200/70">
                            <tr>
                              <th className="p-3.5">نوع ابلاغیه</th>
                              <th className="p-3.5">عنوان / نسخه</th>
                              <th className="p-3.5">شماره ابلاغ و ماده مستند</th>
                              <th className="p-3.5 text-center">تاریخ ابلاغ</th>
                              <th className="p-3.5 text-left">اثر مالی پیمان</th>
                              <th className="p-3.5 text-center">اثر زمانی</th>
                              <th className="p-3.5">شرح تغییرات</th>
                              <th className="p-3.5 text-center w-20">عملیات</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-stone-100 font-bold">
                            {(formData.revisions || []).map(r => {
                              const isFromTechOffice =
                                r.sourceOrigin === 'TECHNICAL_OFFICE_VARIATION' || Boolean(r.sourceVariationId);
                              return (
                              <tr key={r.id} className="hover:bg-stone-50/50 transition-colors">
                                <td className="p-3.5 text-stone-900">
                                  <div className="flex flex-col gap-1">
                                    <span>
                                      {r.type === 'TIME_EXTENSION' ? 'تمدید مدت پیمان' :
                                       r.type === 'AMENDMENT' ? 'تغییر مقادیر / اصلاح مبلغ' :
                                       r.type === 'PRICE_ADJUSTMENT' ? 'تعدیل آحاد بها' :
                                       r.type === 'SCOPE_CHANGE' ? 'تغییر مقادیر و بسته‌های کاری' : r.type}
                                    </span>
                                    {isFromTechOffice && (
                                      <span className="inline-flex items-center gap-1 w-fit px-2 py-0.5 rounded-md text-[9px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        <Lock size={10} />
                                        منشأ: دفتر فنی (تغییر مقادیر پیمان)
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="p-3.5 font-mono text-stone-700 font-black">{r.version}</td>
                                <td className="p-3.5 text-[11px] text-stone-600">
                                  <span className="font-mono block">{r.orderNumber || '—'}</span>
                                  <span className="text-[9px] text-amber-700">{r.clauseRef || 'سقف تغییرات پیمان'}</span>
                                </td>
                                <td className="p-3.5 text-center font-mono text-stone-500">{r.date}</td>
                                <td className={`p-3.5 text-left font-mono font-black ${r.amountDifference > 0 ? 'text-emerald-600' : r.amountDifference < 0 ? 'text-rose-600' : 'text-stone-500'}`}>
                                  {r.amountDifference > 0 ? '+' : ''}{(r.amountDifference || 0).toLocaleString('fa-IR')} {formData.currency || 'تومان'}
                                </td>
                                <td className="p-3.5 text-center font-mono text-amber-700 font-black">{r.durationDifference ? `+${r.durationDifference} روز` : '—'}</td>
                                <td className="p-3.5 text-stone-500 text-[10px] max-w-xs truncate" title={r.changesDescription || ''}>{r.changesDescription || 'بدون شرح'}</td>
                                <td className="p-3.5 text-center">
                                  {isFromTechOffice ? (
                                    <span
                                      className="inline-flex items-center justify-center p-1.5 text-stone-400 bg-stone-100 rounded-lg cursor-not-allowed"
                                      title="ثبت‌شده به‌صورت خودکار از بخش تغییر مقادیر پیمان (دفتر فنی) — جهت ویرایش از دفتر فنی اقدام نمایید"
                                    >
                                      <Lock size={13} />
                                    </span>
                                  ) : (
                                    <div className="flex items-center justify-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => setEditingRevision(r)}
                                        className="p-1.5 text-stone-600 hover:text-amber-600 hover:bg-stone-100 rounded-lg transition-colors cursor-pointer"
                                        title="ویرایش"
                                      >
                                        <Edit3 size={14} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveRevision(r.id, r.version)}
                                        className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                                        title="حذف"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                              );
                            })}
                            {(formData.revisions || []).length === 0 && (
                              <tr>
                                <td colSpan={8} className="p-8 text-center text-stone-400 italic">هیچ الحاقیه، دستورکار یا تمدیدی برای این پیمان ثبت نشده است.</td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {activeModalTab === 'pbs' && formData.contractType === 'CBS' && <div className="space-y-6 animate-fadeIn text-right border-b border-slate-200 pb-6 mb-6" dir="rtl">
                  <div className="p-4 bg-[#faf8f4]/50 border border-stone-100 rounded-3xl text-right">
                    <span className="text-xs font-black text-amber-700 block mb-1">🌿 ساختار درختی شکست پروژه مهندسی (PBS - Project Breakdown Structure)</span>
                    <p className="text-[10px] text-stone-500 font-bold leading-relaxed">برای طبقه‌بندی منظم و پیشرفته فضاها، دیسیپلین‌ها و کدهای یونیک در پروژه‌های EPC و صنعتی، سلسله‌مراتب درختی زیر را تعریف کنید. این اقلام جهت ساختاردهی در دفتر فنی و سیستم ریزمتره استفاده خواهند شد.</p>
                  </div>

                  {/* Areas tag manager */}
                  <div className="bg-white p-5 rounded-2xl border border-slate-100 space-y-3 shadow-sm">
                    <label className="text-xs font-black text-stone-700 block">📍 تعریف نواحی پروژه (Areas)</label>
                    <div className="flex gap-2">
                      <input 
                        type="text" 
                        placeholder="مثال: Area 100 - آبگیر خام" 
                        value={newArea} 
                        onChange={e => setNewArea(e.target.value)} 
                        className="flex-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                      />
                      <button 
                        type="button" 
                        onClick={() => handleAddHierarchyItem('areas', newArea, setNewArea)} 
                        className="px-4 py-2.5 bg-amber-600 text-white rounded-xl text-xs font-bold hover:bg-amber-700"
                      >
                        افزودن
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(formData.areas || []).map((item, idx) => (
                        <span key={idx} className="inline-flex items-center gap-1.5 bg-slate-100 text-stone-700 px-3 py-1 rounded-full text-[10px] font-bold border border-slate-200">
                          {item}
                          <button type="button" onClick={() => handleRemoveHierarchyItem('areas', idx, item)} className="text-slate-400 hover:text-red-500 font-bold text-xs">×</button>
                        </span>
                      ))}
                      {(formData.areas || []).length === 0 && <span className="text-[10px] text-slate-400 italic">هیچ ناحیه‌ای تعریف نشده است.</span>}
                    </div>
                  </div>

                  {/* Zones tag manager */}
                  <div className="bg-white p-5 rounded-2xl border border-slate-100 space-y-3 shadow-sm">
                    <label className="text-xs font-black text-stone-700 block">🌐 تعریف زون‌های پروژه (Zones)</label>
                    <div className="flex gap-2">
                      <input 
                        type="text" 
                        placeholder="مثال: Zone A - محدوده غربی" 
                        value={newZone} 
                        onChange={e => setNewZone(e.target.value)} 
                        className="flex-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                      />
                      <button 
                        type="button" 
                        onClick={() => handleAddHierarchyItem('zones', newZone, setNewZone)} 
                        className="px-4 py-2.5 bg-amber-600 text-white rounded-xl text-xs font-bold hover:bg-amber-700"
                      >
                        افزودن
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(formData.zones || []).map((item, idx) => (
                        <span key={idx} className="inline-flex items-center gap-1.5 bg-slate-100 text-stone-700 px-3 py-1 rounded-full text-[10px] font-bold border border-slate-200">
                          {item}
                          <button type="button" onClick={() => handleRemoveHierarchyItem('zones', idx, item)} className="text-slate-400 hover:text-red-500 font-bold text-xs">×</button>
                        </span>
                      ))}
                      {(formData.zones || []).length === 0 && <span className="text-[10px] text-slate-400 italic">هیچ زونی تعریف نشده است.</span>}
                    </div>
                  </div>

                  {/* Facilities tag manager */}
                  <div className="bg-white p-5 rounded-2xl border border-slate-100 space-y-3 shadow-sm">
                    <label className="text-xs font-black text-stone-700 block">🏢 تعریف تسهیلات و واحدها (Facilities / Units)</label>
                    <div className="flex gap-2">
                      <input 
                        type="text" 
                        placeholder="مثال: Facility 201 - ایستگاه پمپاژ ثانویه" 
                        value={newFacility} 
                        onChange={e => setNewFacility(e.target.value)} 
                        className="flex-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                      />
                      <button 
                        type="button" 
                        onClick={() => handleAddHierarchyItem('facilities', newFacility, setNewFacility)} 
                        className="px-4 py-2.5 bg-amber-600 text-white rounded-xl text-xs font-bold hover:bg-amber-700"
                      >
                        افزودن
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(formData.facilities || []).map((item, idx) => (
                        <span key={idx} className="inline-flex items-center gap-1.5 bg-slate-100 text-stone-700 px-3 py-1 rounded-full text-[10px] font-bold border border-slate-200">
                          {item}
                          <button type="button" onClick={() => handleRemoveHierarchyItem('facilities', idx, item)} className="text-slate-400 hover:text-red-500 font-bold text-xs">×</button>
                        </span>
                      ))}
                      {(formData.facilities || []).length === 0 && <span className="text-[10px] text-slate-400 italic">هیچ تسهیلاتی تعریف نشده است.</span>}
                    </div>
                  </div>

                  {/* Disciplines tag manager */}
                  <div className="bg-white p-5 rounded-2xl border border-slate-100 space-y-3 shadow-sm">
                    <label className="text-xs font-black text-stone-700 block">📐 دیسیپلین‌های کاری پروژه (Disciplines)</label>
                    <div className="flex gap-2">
                      <input 
                        type="text" 
                        placeholder="مثال: Civil, Piping, Electrical, Mechanical, Instrumentation" 
                        value={newDiscipline} 
                        onChange={e => setNewDiscipline(e.target.value)} 
                        className="flex-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                      />
                      <button 
                        type="button" 
                        onClick={() => handleAddHierarchyItem('disciplines', newDiscipline, setNewDiscipline)} 
                        className="px-4 py-2.5 bg-amber-600 text-white rounded-xl text-xs font-bold hover:bg-amber-700"
                      >
                        افزودن
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(formData.disciplines || []).map((item, idx) => (
                        <span key={idx} className="inline-flex items-center gap-1.5 bg-slate-100 text-stone-700 px-3 py-1 rounded-full text-[10px] font-bold border border-slate-200">
                          {item}
                          <button type="button" onClick={() => handleRemoveHierarchyItem('disciplines', idx, item)} className="text-slate-400 hover:text-red-500 font-bold text-xs">×</button>
                        </span>
                      ))}
                      {(formData.disciplines || []).length === 0 && <span className="text-[10px] text-slate-400 italic">هیچ دیسیپلینی تعریف نشده است.</span>}
                    </div>
                  </div>

                  {/* Systems & Subsystems tag manager */}
                  <div className="bg-white p-5 rounded-2xl border border-slate-100 space-y-4 shadow-sm">
                    <div>
                      <label className="text-xs font-black text-stone-700 block mb-2">⛓️ سیستم‌ها و زیرسیستم‌ها (Systems & Subsystems)</label>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-2">
                          <span className="text-[10px] text-slate-400 font-bold">افزودن سیستم اصلی:</span>
                          <div className="flex gap-2">
                            <input 
                              type="text" 
                              placeholder="مثال: سیستم توزیع مواد شیمیایی" 
                              value={newSystem} 
                              onChange={e => setNewSystem(e.target.value)} 
                              className="flex-1 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                            />
                            <button 
                              type="button" 
                              onClick={() => handleAddHierarchyItem('systems', newSystem, setNewSystem)} 
                              className="px-3 bg-amber-600 text-white rounded-xl text-[11px] font-bold"
                            >
                              +
                            </button>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <span className="text-[10px] text-slate-400 font-bold">افزودن زیرسیستم:</span>
                          <div className="flex gap-2">
                            <input 
                              type="text" 
                              placeholder="مثال: لوپ کلرزنی دوزینگ" 
                              value={newSubsystem} 
                              onChange={e => setNewSubsystem(e.target.value)} 
                              className="flex-1 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold"
                            />
                            <button 
                              type="button" 
                              onClick={() => handleAddHierarchyItem('subsystems', newSubsystem, setNewSubsystem)} 
                              className="px-3 bg-amber-600 text-white rounded-xl text-[11px] font-bold"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4 border-t pt-3">
                      <div>
                        <span className="text-[10px] font-bold text-stone-500 block mb-1">سیستم‌ها:</span>
                        <div className="flex flex-wrap gap-1">
                          {(formData.systems || []).map((item, idx) => (
                            <span key={idx} className="inline-flex items-center gap-1 bg-slate-50 text-stone-600 px-2.5 py-0.5 rounded-lg text-[9px] font-bold border border-slate-100">
                              {item}
                              <button type="button" onClick={() => handleRemoveHierarchyItem('systems', idx, item)} className="text-slate-400 hover:text-red-500 text-[10px]">×</button>
                            </span>
                          ))}
                          {(formData.systems || []).length === 0 && <span className="text-[9px] text-slate-400 italic">تعریف نشده</span>}
                        </div>
                      </div>

                      <div>
                        <span className="text-[10px] font-bold text-stone-500 block mb-1">زیرسیستم‌ها:</span>
                        <div className="flex flex-wrap gap-1">
                          {(formData.subsystems || []).map((item, idx) => (
                            <span key={idx} className="inline-flex items-center gap-1 bg-slate-50 text-stone-600 px-2.5 py-0.5 rounded-lg text-[9px] font-bold border border-slate-100">
                              {item}
                              <button type="button" onClick={() => handleRemoveHierarchyItem('subsystems', idx, item)} className="text-slate-400 hover:text-red-500 text-[10px]">×</button>
                            </span>
                          ))}
                          {(formData.subsystems || []).length === 0 && <span className="text-[9px] text-slate-400 italic">تعریف نشده</span>}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Cost Centers & Project Codes */}
                  <div className="bg-white p-5 rounded-2xl border border-slate-100 space-y-4 shadow-sm">
                    <label className="text-xs font-black text-stone-700 block mb-1">💼 کدهای سیستم و مراکز هزینه (Cost Centers)</label>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <span className="text-[10px] font-bold text-stone-500">کدهای اختصاصی پروژه (Project Codes):</span>
                        <div className="flex gap-2">
                          <input type="text" placeholder="WBS-ST-02" value={newProjectCode} onChange={e => setNewProjectCode(e.target.value)} className="flex-1 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold" />
                          <button type="button" onClick={() => handleAddHierarchyItem('projectCodes', newProjectCode, setNewProjectCode)} className="px-3 bg-amber-600 text-white rounded-xl text-[11px] font-bold">+</button>
                        </div>
                        <div className="flex flex-wrap gap-1 pt-1">
                          {(formData.projectCodes || []).map((c, idx) => (
                            <span key={idx} className="bg-slate-100 text-stone-600 px-2.5 py-0.5 rounded text-[9px] font-mono font-bold flex items-center gap-1 border border-slate-200">
                              {c}
                              <button type="button" onClick={() => handleRemoveHierarchyItem('projectCodes', idx, c)} className="text-slate-400">×</button>
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <span className="text-[10px] font-bold text-stone-500">مراکز هزینه مالی (Cost Centers):</span>
                        <div className="flex gap-2">
                          <input type="text" placeholder="CC-101-CIVIL" value={newCostCenter} onChange={e => setNewCostCenter(e.target.value)} className="flex-1 p-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold" />
                          <button type="button" onClick={() => handleAddHierarchyItem('costCenters', newCostCenter, setNewCostCenter)} className="px-3 bg-amber-600 text-white rounded-xl text-[11px] font-bold">+</button>
                        </div>
                        <div className="flex flex-wrap gap-1 pt-1">
                          {(formData.costCenters || []).map((cc, idx) => (
                            <span key={idx} className="bg-slate-100 text-stone-600 px-2.5 py-0.5 rounded text-[9px] font-mono font-bold flex items-center gap-1 border border-slate-200">
                              {cc}
                              <button type="button" onClick={() => handleRemoveHierarchyItem('costCenters', idx, cc)} className="text-slate-400">×</button>
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>}

                {/* TAB 6: PRICE LISTS & CBS/WBS COST STRUCTURE WORKBENCH */}
                {activeModalTab === 'structure' && (
                  <div className="space-y-6 animate-fadeIn text-right" dir="rtl">
                    <div className="bg-[#faf8f4] dark:bg-slate-800/80 p-5 md:p-6 rounded-3xl border border-stone-200/80 dark:border-slate-700 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h4 className="text-xs sm:text-sm font-black text-stone-900 dark:text-white flex items-center gap-2">
                            <Layers size={18} className="text-amber-600" />
                            <span>
                              {(formData.contractType === 'CBS' || formData.contractType === 'COST_PLUS')
                                ? `مهندسی و بارگذاری ساختار شکست تفصیلی (${formData.contractType === 'CBS' ? 'CBS - ساختار شکست هزینه' : 'هزینه‌های هدف'})`
                                : 'مدیریت فهارس بهای پایه منضم به پیمان (سازمان برنامه و بودجه / اختصاصی)'}
                            </span>
                          </h4>
                          <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 mt-1">
                            {(formData.contractType === 'CBS' || formData.contractType === 'COST_PLUS')
                              ? 'تعریف سلسله‌مراتبی فصول و فعالیت‌ها، کنترل تراز ۱۰۰٪ اوزان ریشه، تراز مبالغ با سقف قرارداد و همگام‌سازی یک‌کلیکی با برنامه زمان‌بندی (WBS).'
                              : formData.contractType === 'LUMP_SUM'
                                ? 'عنوان و سال فهرست بهای پایه منضم به پیمان سرجمع (جهت مرجع قیمت‌گذاری یا کارهای جدید و تغییرات مقادیر) را وارد نموده و فایل اکسل فهرست بها را بارگذاری نمایید.'
                                : 'عنوان و سال فهرست بهای پایه را وارد نموده و فایل اکسل فهرست بها را بارگذاری نمایید.'}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
                        <div className="md:col-span-2">
                          <label className="text-[10px] font-black text-stone-500 dark:text-slate-400 mb-1 block">
                            {(formData.contractType === 'CBS' || formData.contractType === 'COST_PLUS')
                              ? 'عنوان ساختار شکست پروژه (مثال: ساختار شکست جامع ابنیه و تاسیسات)'
                              : 'عنوان فهرست بهای اختصاصی یا پایه (مثال: فهرست بهای ابنیه)'}
                          </label>
                          <input
                            type="text"
                            placeholder={(formData.contractType === 'CBS' || formData.contractType === 'COST_PLUS') ? 'مثلاً: ساختار شکست هزینه ابنیه و محوطه‌سازی' : 'مثلاً: فهرست بهای پایه رشته ابنیه'}
                            value={plTitleInput}
                            onChange={e => setPlTitleInput(e.target.value)}
                            className="w-full p-3 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-800 dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-black text-stone-500 dark:text-slate-400 mb-1 block">
                            {(formData.contractType === 'CBS' || formData.contractType === 'COST_PLUS') ? 'سال مبنای ساختار شکست' : 'سال فهرست بهای پایه'}
                          </label>
                          <input
                            type="text"
                            placeholder="1403"
                            value={plYearInput}
                            onChange={e => setPlYearInput(e.target.value)}
                            className="w-full p-3 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-mono font-black text-center text-stone-800 dark:text-white"
                          />
                        </div>
                      </div>

                      {/* Upload & Default Generation Actions */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                        {(formData.contractType === 'CBS' || formData.contractType === 'COST_PLUS') && (
                          <>
                            <button
                              type="button"
                              onClick={handleDownloadSampleExcel}
                              className="flex items-center justify-center gap-2 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 p-3 rounded-xl text-xs font-black transition-all cursor-pointer"
                            >
                              <Download size={15} />
                              <span>دانلود قالب اکسل ساختار شکست</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleLoadDefaultCBS}
                              className="flex items-center justify-center gap-2 bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 border border-amber-300 dark:border-slate-700 hover:bg-amber-50 p-3 rounded-xl text-xs font-black transition-all cursor-pointer"
                            >
                              <Sparkles size={15} />
                              <span>ایجاد ساختار شکست استاندارد پیش‌فرض</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={isUploading}
                          className={`flex items-center justify-center gap-2 bg-stone-950 dark:bg-amber-500 text-white dark:text-stone-950 hover:bg-stone-800 p-3 rounded-xl text-xs font-black transition-all cursor-pointer shadow-sm ${
                            (formData.contractType === 'فهرست بهایی' || formData.contractType === 'LUMP_SUM') ? 'sm:col-span-3' : ''
                          }`}
                        >
                          {isUploading ? (
                            <><Loader2 size={16} className="animate-spin"/> در حال پردازش اکسل...</>
                          ) : (
                            <><Upload size={16}/> {(formData.contractType === 'CBS' || formData.contractType === 'COST_PLUS') ? 'بارگذاری فایل اکسل ساختار شکست (CBS / WBS)' : 'بارگذاری فایل اکسل فهرست بها از سیستم'}</>
                          )}
                        </button>
                      </div>
                    </div>

                    <input type="file" ref={fileInputRef} onChange={handlePriceListUpload} className="hidden" accept=".xlsx, .xls"/>

                    {cbsUploadSuccessMsg && (
                      <div className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 p-4 rounded-2xl border border-emerald-200 dark:border-emerald-800/60 flex items-center gap-2 text-xs font-black animate-fadeIn">
                        <CheckCircle size={18} /> {cbsUploadSuccessMsg}
                      </div>
                    )}

                    {/* List of Defined Price Lists / CBS Structures */}
                    <div className="space-y-4">
                      <div className="flex items-center justify-between border-b border-stone-200 dark:border-slate-800 pb-2">
                        <h4 className="text-xs font-black text-stone-700 dark:text-slate-200">
                          {(formData.contractType === 'CBS' || formData.contractType === 'COST_PLUS')
                            ? `ساختار شکست‌های تعریف‌شده برای پیمان (${(formData.priceLists || []).length} ساختار):`
                            : `فهارس بهای منضم به پیمان (${(formData.priceLists || []).length} دفترچه):`}
                        </h4>
                      </div>

                      {formData.priceLists && formData.priceLists.length > 0 ? (
                        formData.priceLists.map(pl => {
                          const isExpanded = expandedPlId === pl.id || (expandedPlId === null && formData.priceLists.length === 1);
                          const items = pl.items || [];
                          const isUnitPrice = formData.contractType === 'فهرست بهایی' || formData.contractType === 'LUMP_SUM';
                          const rootWeightSum = isUnitPrice ? 100 : calculateCbsRootWeightsSum(items);
                          const rootBudgetSum = isUnitPrice ? 0 : calculateCbsRootBudgetSum(items);
                          const isWeightBalanced = Math.abs(rootWeightSum - 100) <= 0.2;

                          const q = structureSearchQuery.trim().toLowerCase();
                          const filteredStructureItems = isExpanded
                            ? items
                                .map((row, i) => ({ row, i }))
                                .filter(({ row }) => {
                                  if (!q) return true;
                                  return String(row.code || '').toLowerCase().includes(q) || String(row.description || '').toLowerCase().includes(q);
                                })
                            : [];
                          const STRUCTURE_PAGE_SIZE = 50;
                          const totalStructurePages = Math.max(1, Math.ceil(filteredStructureItems.length / STRUCTURE_PAGE_SIZE));
                          const safeStructurePage = Math.min(structurePage, totalStructurePages);
                          const paginatedStructureItems = filteredStructureItems.slice(
                            (safeStructurePage - 1) * STRUCTURE_PAGE_SIZE,
                            safeStructurePage * STRUCTURE_PAGE_SIZE
                          );

                          return (
                            <div key={pl.id} className="bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 p-5 rounded-3xl flex flex-col gap-4 shadow-sm">
                              {/* Card Header */}
                              <div className="flex items-center justify-between flex-wrap gap-3">
                                <div className="flex items-center gap-3">
                                  <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
                                    <FileSpreadsheet size={22}/>
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="text-xs sm:text-sm font-black text-stone-900 dark:text-white">{pl.title} (سال {pl.year})</span>
                                      <span className="bg-amber-500/10 text-amber-700 dark:text-amber-300 px-2.5 py-0.5 rounded-lg text-[10px] font-black">
                                        {pl.type === 'CBS' ? 'CBS ساختار شکست هزینه' : pl.type === 'COST_PLUS' ? 'هزینه‌های هدف' : 'فهرست بها'}
                                      </span>
                                    </div>
                                    <span className="text-[10px] text-stone-500 dark:text-slate-400 font-bold block mt-1">
                                      تعداد کل ردیف‌ها: {items.length.toLocaleString('fa-IR')} ردیف | سال پایه: {pl.year || '1403'} | تاریخ ثبت: {pl.uploadDate || '—'}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setStructurePage(1);
                                      setExpandedPlId(isExpanded ? "NONE_COLLAPSED" : pl.id);
                                    }}
                                    className="px-3 py-1.5 bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 text-stone-700 dark:text-slate-200 text-[10px] font-black rounded-xl flex items-center gap-1.5 transition-all cursor-pointer"
                                  >
                                    <Eye size={13} />
                                    <span>{isExpanded ? 'بستن جدول ردیف‌ها' : `مشاهده و ویرایش ردیف‌ها (${items.length.toLocaleString('fa-IR')})`}</span>
                                  </button>

                                  {(formData.contractType === 'فهرست بهایی' || formData.contractType === 'LUMP_SUM') ? (
                                    <button
                                      type="button"
                                      onClick={() => handleTransferPriceListToEstimate(pl)}
                                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-black rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-sm"
                                      title="انتقال ردیف‌های این فهرست بها به میزکار یکپارچه برآورد، WBS/CBS و زمان‌بندی (تب ۵)"
                                    >
                                      <Sparkles size={13} />
                                      <span>انتقال به برآورد و زمان‌بندی یکپارچه (تب ۵)</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={handleGenerateScheduleFromCbs}
                                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-black rounded-xl flex items-center gap-1.5 transition-all cursor-pointer shadow-sm"
                                      title="انتقال و همگام‌سازی مستقیم با جدول زمان‌بندی WBS (تب ۵)"
                                    >
                                      <Sparkles size={13} />
                                      <span>انتقال به زمان‌بندی WBS (تب ۵)</span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => handleExportStructureExcel(pl)}
                                    className="px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-black rounded-xl flex items-center gap-1 cursor-pointer"
                                  >
                                    <Download size={13} /> اکسل
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeletePriceList(pl.id)}
                                    className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl cursor-pointer"
                                    title="حذف دفترچه / ساختار"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </div>
                              </div>

                              {/* Expanded Interactive Table for ALL Contract Types (Paginated for instant speed) */}
                              {isExpanded && (
                                <div className="border-t border-stone-100 dark:border-slate-800 pt-4 mt-1 space-y-3 animate-fadeIn">
                                  {/* Structure Toolbar */}
                                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#faf8f4] dark:bg-slate-800/70 p-3 rounded-2xl border border-stone-200/70 dark:border-slate-700">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <div className="relative">
                                        <Search size={14} className="absolute right-2.5 top-2.5 text-stone-400" />
                                        <input
                                          type="text"
                                          placeholder="جستجوی سریع کد یا شرح ردیف..."
                                          value={structureSearchQuery}
                                          onChange={e => {
                                            setStructureSearchQuery(e.target.value);
                                            setStructurePage(1);
                                          }}
                                          className="pr-8 pl-3 py-1.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold outline-none focus:border-amber-500 w-64"
                                        />
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => handleAddStructureItemRow(pl.id)}
                                        className="px-3 py-1.5 bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 rounded-xl text-[10px] font-black flex items-center gap-1 cursor-pointer"
                                      >
                                        <Plus size={13} /> افزودن ردیف جدید
                                      </button>
                                      <span className="text-[10px] font-bold text-stone-500 dark:text-slate-400 mr-1">
                                        نمایش {paginatedStructureItems.length.toLocaleString('fa-IR')} از {filteredStructureItems.length.toLocaleString('fa-IR')} ردیف
                                      </span>
                                    </div>

                                    {!isUnitPrice && (
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <button
                                          type="button"
                                          onClick={() => handleNormalizeCbsStructureWeights(pl.id)}
                                          className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[10px] font-black flex items-center gap-1 cursor-pointer"
                                        >
                                          <RefreshCw size={12} /> نرمال‌سازی اوزان به ۱۰۰٪
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleScaleCbsStructureToBudget(pl.id)}
                                          className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-[10px] font-black flex items-center gap-1 cursor-pointer"
                                        >
                                          <Scale size={12} /> تراز مبالغ با سقف پیمان
                                        </button>
                                      </div>
                                    )}
                                  </div>

                                  {/* Interactive Table */}
                                  <div className="border border-stone-200/80 dark:border-slate-700 rounded-2xl overflow-hidden max-h-[400px] overflow-y-auto custom-scrollbar">
                                    <table className="w-full text-right text-xs min-w-[820px]">
                                      <thead className="bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 font-black sticky top-0 border-b border-stone-200 dark:border-slate-700 z-10 text-[11px]">
                                        <tr>
                                          <th className="p-2.5 w-10 text-center">#</th>
                                          <th className="p-2.5 w-28 font-mono text-center">کد ردیف / CBS</th>
                                          <th className="p-2.5">شرح ردیف / بسته کاری</th>
                                          {isUnitPrice && (
                                            <>
                                              <th className="p-2.5 text-center w-24">واحد</th>
                                              <th className="p-2.5 text-center w-20">مقدار</th>
                                            </>
                                          )}
                                          {!isUnitPrice && (
                                            <th className="p-2.5 text-center w-28">ضریب وزنی (٪)</th>
                                          )}
                                          <th className="p-2.5 text-left w-40">
                                            {isUnitPrice ? 'بهای واحد پایه (ریال)' : `مبلغ مصوب ردیف BAC (${formData.currency || 'تومان'})`}
                                          </th>
                                          <th className="p-2.5 text-center w-12">حذف</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-stone-100 dark:divide-slate-800 text-stone-700 dark:text-slate-200 font-bold">
                                        {paginatedStructureItems.map(({ row, i }) => {
                                          const lvl = String(row.code || '').includes('.') ? String(row.code).split('.').length : 1;
                                          return (
                                            <tr key={i} className="hover:bg-amber-50/20 dark:hover:bg-slate-800/50 transition-colors">
                                              <td className="p-2 text-center text-stone-400 font-mono text-[10px]">{i + 1}</td>
                                              <td className="p-2">
                                                <div className="flex items-center gap-1">
                                                  <input
                                                    type="text"
                                                    value={row.code || ''}
                                                    onChange={e => handleUpdateStructureItemRow(pl.id, i, 'code', e.target.value)}
                                                    className="w-full px-2 py-1 bg-amber-50/50 dark:bg-slate-800 border border-amber-200/70 dark:border-slate-700 rounded-lg font-mono font-black text-center text-xs"
                                                  />
                                                  {!isUnitPrice && (
                                                    <span className="text-[8px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-slate-700 text-stone-500 shrink-0">L{lvl}</span>
                                                  )}
                                                </div>
                                              </td>
                                              <td className="p-2">
                                                <input
                                                  type="text"
                                                  value={row.description || ''}
                                                  onChange={e => handleUpdateStructureItemRow(pl.id, i, 'description', e.target.value)}
                                                  className="w-full px-2.5 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                                />
                                              </td>
                                              {isUnitPrice && (
                                                <>
                                                  <td className="p-2">
                                                    <input
                                                      type="text"
                                                      value={row.unit || ''}
                                                      onChange={e => handleUpdateStructureItemRow(pl.id, i, 'unit', e.target.value)}
                                                      className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-center text-xs"
                                                    />
                                                  </td>
                                                  <td className="p-2">
                                                    <input
                                                      type="number"
                                                      step="any"
                                                      value={row.quantity !== undefined ? row.quantity : 1}
                                                      onChange={e => handleUpdateStructureItemRow(pl.id, i, 'quantity', Number(e.target.value))}
                                                      className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg font-mono text-center text-xs"
                                                    />
                                                  </td>
                                                </>
                                              )}
                                              {!isUnitPrice && (
                                                <td className="p-2">
                                                  <input
                                                    type="number"
                                                    step="0.01"
                                                    value={row.weightPercent !== undefined ? row.weightPercent : 0}
                                                    onChange={e => handleUpdateStructureItemRow(pl.id, i, 'weightPercent', Number(e.target.value))}
                                                    className="w-full px-2 py-1 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg font-mono font-black text-emerald-700 dark:text-emerald-300 text-center text-xs"
                                                  />
                                                </td>
                                              )}
                                              <td className="p-2">
                                                <input
                                                  type="number"
                                                  step="any"
                                                  value={row.price !== undefined ? row.price : 0}
                                                  onChange={e => handleUpdateStructureItemRow(pl.id, i, 'price', Number(e.target.value))}
                                                  className="w-full px-2.5 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg font-mono font-black text-left text-xs"
                                                />
                                              </td>
                                              <td className="p-2 text-center">
                                                <button
                                                  type="button"
                                                  onClick={() => handleRemoveStructureItemRow(pl.id, i)}
                                                  className="p-1 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                                                >
                                                  <Trash2 size={14} />
                                                </button>
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>

                                  {/* Pagination Bar for Large Price Lists */}
                                  {totalStructurePages > 1 && (
                                    <div className="flex items-center justify-between flex-wrap gap-2 bg-[#faf8f4] dark:bg-slate-800/60 px-4 py-2.5 rounded-xl border border-stone-200/70 dark:border-slate-700 text-xs font-bold">
                                      <span className="text-[11px] text-stone-500 dark:text-slate-400">
                                        صفحه {safeStructurePage.toLocaleString('fa-IR')} از {totalStructurePages.toLocaleString('fa-IR')} (ردیف‌های {((safeStructurePage - 1) * STRUCTURE_PAGE_SIZE + 1).toLocaleString('fa-IR')} تا {Math.min(safeStructurePage * STRUCTURE_PAGE_SIZE, filteredStructureItems.length).toLocaleString('fa-IR')} از مجموع {filteredStructureItems.length.toLocaleString('fa-IR')} ردیف)
                                      </span>
                                      <div className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          disabled={safeStructurePage <= 1}
                                          onClick={() => setStructurePage(1)}
                                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer text-[11px] font-black"
                                        >
                                          اولین
                                        </button>
                                        <button
                                          type="button"
                                          disabled={safeStructurePage <= 1}
                                          onClick={() => setStructurePage(p => Math.max(1, p - 1))}
                                          className="px-3 py-1 rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer text-[11px] font-black"
                                        >
                                          صفحه قبل
                                        </button>
                                        <button
                                          type="button"
                                          disabled={safeStructurePage >= totalStructurePages}
                                          onClick={() => setStructurePage(p => Math.min(totalStructurePages, p + 1))}
                                          className="px-3 py-1 rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer text-[11px] font-black"
                                        >
                                          صفحه بعد
                                        </button>
                                        <button
                                          type="button"
                                          disabled={safeStructurePage >= totalStructurePages}
                                          onClick={() => setStructurePage(totalStructurePages)}
                                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer text-[11px] font-black"
                                        >
                                          آخرین
                                        </button>
                                      </div>
                                    </div>
                                  )}

                                  {/* Summary Bar for CBS / Breakdown Contracts */}
                                  {!isUnitPrice && (
                                    <div className="flex flex-col md:flex-row gap-2 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 border border-emerald-200/70 dark:border-emerald-800/50 rounded-2xl text-[11px] font-black text-emerald-900 dark:text-emerald-300 justify-between items-center">
                                      <div className="flex gap-4 flex-wrap items-center">
                                        <span>مجموع درصد وزنی فعالیت‌های ریشه: {rootWeightSum}٪ ({isWeightBalanced ? 'تراز ۱۰۰٪' : 'نیازمند نرمال‌سازی'})</span>
                                        <span>|</span>
                                        <span>جمع کل برآورد هزینه مبنا (ریشه): {rootBudgetSum.toLocaleString('fa-IR')} {formData.currency || 'تومان'}</span>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setFormData(prev => ({ ...prev, initialBudget: rootBudgetSum, baseBudget: rootBudgetSum }));
                                          setCbsUploadSuccessMsg(`مبلغ ${rootBudgetSum.toLocaleString('fa-IR')} به عنوان بودجه اولیه پیمان ثبت گردید.`);
                                        }}
                                        className="px-3 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-[10px] font-black cursor-pointer"
                                      >
                                        ثبت جمع CBS به عنوان مبلغ اولیه قرارداد
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })
                      ) : (
                        <div className="text-xs text-stone-400 italic text-center py-8 bg-[#faf8f4] dark:bg-slate-800/40 rounded-3xl border border-dashed border-stone-200 dark:border-slate-700">
                          {formData.contractType === 'CBS'
                            ? 'هیچ ساختار شکست هزینه‌ای (CBS) برای این پیمان تعریف نشده است. از دکمه‌های بالا برای ایجاد پیش‌فرض یا بارگذاری اکسل استفاده کنید.'
                            : formData.contractType === 'COST_PLUS'
                              ? 'هیچ ساختار شکستی برای این پیمان بارگذاری نشده است.'
                              : 'هیچ فهرست بهایی بارگذاری نشده است. عنوان و سال فهرست بها را در بالا وارد کرده و فایل اکسل فهرست بها را بارگذاری نمایید.'}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 7: INTERACTIVE BOQ ESTIMATE WORKBENCH (متره و برآورد منضم به پیمان) */}
                {activeModalTab === 'estimate_upload' && (() => {
                  const totalBaseEstimate = uploadedEstimateItems.reduce((acc, item) => acc + Number(item.total || 0), 0);
                  const compoundMult = getCompoundContractCoefficient(formData);
                  const totalWithCoeff = Math.round(totalBaseEstimate * compoundMult);
                  const normalItems = uploadedEstimateItems.filter(i => !i.itemType || i.itemType === 'NORMAL');
                  const starredItems = uploadedEstimateItems.filter(i => i.itemType === 'STARRED');
                  const invoiceItems = uploadedEstimateItems.filter(i => i.itemType === 'INVOICE');
                  const starredSum = starredItems.reduce((s, i) => s + Number(i.total || 0), 0);
                  const invoiceSum = invoiceItems.reduce((s, i) => s + Number(i.total || 0), 0);
                  const starredPct = totalBaseEstimate > 0 ? Number(((starredSum / totalBaseEstimate) * 100).toFixed(1)) : 0;
                  const invoicePct = totalBaseEstimate > 0 ? Number(((invoiceSum / totalBaseEstimate) * 100).toFixed(1)) : 0;

                  const filteredEstimates = uploadedEstimateItems
                    .map((row, idx) => ({ row, idx }))
                    .filter(({ row }) => {
                      const matchType =
                        estimateTypeFilter === 'ALL' ? true :
                        estimateTypeFilter === 'STARRED' ? row.itemType === 'STARRED' :
                        estimateTypeFilter === 'INVOICE' ? row.itemType === 'INVOICE' :
                        (!row.itemType || row.itemType === 'NORMAL');
                      const q = estimateSearchQuery.trim().toLowerCase();
                      const matchQ = !q || String(row.code || '').toLowerCase().includes(q) || String(row.description || '').toLowerCase().includes(q);
                      return matchType && matchQ;
                    });

                  return (
                    <div className="space-y-6 animate-fadeIn text-right" dir="rtl">
                      {/* Header & Upload Box */}
                      <div className="bg-[#faf8f4] dark:bg-slate-800/80 p-5 md:p-6 rounded-3xl border border-stone-200/80 dark:border-slate-700 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
                              <FileSpreadsheet size={19} />
                              <h4 className="text-xs sm:text-sm font-black text-stone-900 dark:text-white">
                                میزکار مهندسی متره و برآورد منضم به پیمان (BOQ & Estimate Workbench)
                              </h4>
                            </div>
                            <p className="text-[11px] text-stone-500 dark:text-slate-400 font-bold mt-1 leading-relaxed">
                              بارگذاری اکسل برآورد، تفکیک هوشمند اقلام پایه، ستاره‌دار و فاکتوری، اعمال ضریب ترکیبی پیمان و همگام‌سازی خودکار با دفتر فنی و برنامه زمان‌بندی.
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={handleAddManualEstimateItem}
                              className="px-3.5 py-2 bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
                            >
                              <Plus size={15} /> افزودن دستی ردیف برآورد
                            </button>
                            {uploadedEstimateItems.length > 0 && (
                              <button
                                type="button"
                                onClick={handleExportEstimateExcel}
                                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
                              >
                                <FileSpreadsheet size={15} /> خروجی اکسل برآورد
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className="text-[10px] font-black text-stone-500 dark:text-slate-400 mb-1 block">عنوان دفترچه برآورد (مثال: برآورد اولیه ابنیه و محوطه)</label>
                            <input
                              type="text"
                              placeholder="مثلاً: برآورد اولیه منضم به پیمان"
                              value={estimateTitleInput}
                              onChange={e => setEstimateTitleInput(e.target.value)}
                              className="w-full p-3 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-800 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-black text-stone-500 dark:text-slate-400 mb-1 block">سال فهرست بهای مبنای برآورد</label>
                            <input
                              type="text"
                              placeholder="1403"
                              value={estimateYearInput}
                              onChange={e => setEstimateYearInput(e.target.value)}
                              className="w-full p-3 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-mono font-black text-stone-800 dark:text-white text-center"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                          <button
                            type="button"
                            onClick={handleDownloadEstimateTemplate}
                            className="flex items-center justify-center gap-2 bg-amber-50 dark:bg-slate-900 hover:bg-amber-100 text-amber-800 dark:text-amber-300 p-3 rounded-xl text-xs font-black transition-all cursor-pointer border border-amber-200/70 dark:border-slate-700"
                          >
                            <Download size={15}/> <span>دانلود قالب اکسل استاندارد برآورد</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => estimateFileInputRef.current?.click()}
                            disabled={isUploadingEstimate}
                            className="flex items-center justify-center gap-2 bg-stone-950 dark:bg-amber-500 hover:bg-black text-white dark:text-stone-950 p-3 rounded-xl text-xs font-black transition-all cursor-pointer shadow-sm"
                          >
                            {isUploadingEstimate ? (
                              <><Loader2 size={15} className="animate-spin"/> در حال پردازش اکسل...</>
                            ) : (
                              <><Upload size={15}/> <span>بارگذاری فایل اکسل برآورد پیمان</span></>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              handleGenerateScheduleFromEstimates();
                              setActiveModalTab('wbs_schedule');
                            }}
                            className="flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white p-3 rounded-xl text-xs font-black transition-all cursor-pointer shadow-sm"
                          >
                            <Sparkles size={15}/> <span>تولید خودکار زمان‌بندی WBS از برآورد</span>
                          </button>
                        </div>
                      </div>

                      <input type="file" ref={estimateFileInputRef} onChange={handleEstimateUpload} className="hidden" accept=".xlsx, .xls"/>

                      {estimateUploadSuccessMsg && (
                        <div className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 p-4 rounded-2xl border border-emerald-200 dark:border-emerald-800 flex items-center gap-2 text-xs font-black animate-fadeIn">
                          <CheckCircle size={18} /> {estimateUploadSuccessMsg}
                        </div>
                      )}

                      {/* 4-Card BOQ Financial & Composition Strip */}
                      {uploadedEstimateItems.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                            <span className="text-[10px] font-black text-stone-500 block">جمع برآورد پایه ({uploadedEstimateItems.length.toLocaleString('fa-IR')} ردیف)</span>
                            <span className="text-sm font-mono font-black text-stone-900 dark:text-white my-1">
                              {totalBaseEstimate.toLocaleString('fa-IR')} ریال
                            </span>
                            <button
                              type="button"
                              onClick={() => handleApplyEstimateToInitialBudget(false)}
                              className="text-[10px] font-black text-amber-700 dark:text-amber-400 hover:underline text-right cursor-pointer"
                            >
                              ← ثبت به عنوان مبلغ پایه قرارداد
                            </button>
                          </div>

                          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-black text-stone-500">برآورد با ضریب پیمان</span>
                              <span className="px-2 py-0.5 bg-amber-500/10 text-amber-700 dark:text-amber-300 rounded text-[9px] font-mono font-black">ضریب: {compoundMult}</span>
                            </div>
                            <span className="text-sm font-mono font-black text-emerald-700 dark:text-emerald-400 my-1">
                              {totalWithCoeff.toLocaleString('fa-IR')} ریال
                            </span>
                            <button
                              type="button"
                              onClick={() => handleApplyEstimateToInitialBudget(true)}
                              className="text-[10px] font-black text-emerald-700 dark:text-emerald-400 hover:underline text-right cursor-pointer"
                            >
                              ← ثبت به عنوان مبلغ اولیه پیمان
                            </button>
                          </div>

                          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-black text-stone-500">سهم اقلام ستاره‌دار (⭐)</span>
                              <span className={`px-2 py-0.5 rounded text-[9px] font-mono font-black ${starredPct > 15 ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}`}>
                                {starredPct}٪ از کل
                              </span>
                            </div>
                            <span className="text-xs font-mono font-black text-stone-800 dark:text-slate-100 my-1">
                              {starredItems.length.toLocaleString('fa-IR')} ردیف | {starredSum.toLocaleString('fa-IR')} ریال
                            </span>
                            <span className="text-[9px] font-bold text-stone-400">
                              پایه فهرست‌بها: {normalItems.length.toLocaleString('fa-IR')} ردیف
                            </span>
                          </div>

                          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-sm flex flex-col justify-between">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-black text-stone-500">سهم اقلام فاکتوری (🧾)</span>
                              <span className="px-2 py-0.5 bg-blue-100 text-blue-800 rounded text-[9px] font-mono font-black">
                                {invoicePct}٪ از کل
                              </span>
                            </div>
                            <span className="text-xs font-mono font-black text-stone-800 dark:text-slate-100 my-1">
                              {invoiceItems.length.toLocaleString('fa-IR')} ردیف | {invoiceSum.toLocaleString('fa-IR')} ریال
                            </span>
                            <span className="text-[9px] font-bold text-stone-400">
                              تشخیص هوشمند از کد و شرح ردیف
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Interactive BOQ Table Section */}
                      <div className="bg-white dark:bg-slate-900 border border-stone-200/80 dark:border-slate-800 p-5 rounded-3xl space-y-4 shadow-sm">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            {[
                              { id: 'ALL', label: `همه ردیف‌ها (${uploadedEstimateItems.length.toLocaleString('fa-IR')})` },
                              { id: 'NORMAL', label: `پایه فهرست بها (${normalItems.length.toLocaleString('fa-IR')})` },
                              { id: 'STARRED', label: `ستاره‌دار ⭐ (${starredItems.length.toLocaleString('fa-IR')})` },
                              { id: 'INVOICE', label: `فاکتوری 🧾 (${invoiceItems.length.toLocaleString('fa-IR')})` },
                            ].map(tab => (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setEstimateTypeFilter(tab.id as any)}
                                className={`px-3 py-1.5 rounded-xl text-[10px] font-black transition-all cursor-pointer ${
                                  estimateTypeFilter === tab.id
                                    ? 'bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950'
                                    : 'bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 hover:bg-stone-200'
                                }`}
                              >
                                {tab.label}
                              </button>
                            ))}
                          </div>

                          <div className="flex items-center gap-2">
                            <div className="relative">
                              <Search size={14} className="absolute right-2.5 top-2.5 text-stone-400" />
                              <input
                                type="text"
                                placeholder="جستجوی کد یا شرح آیتم برآورد..."
                                value={estimateSearchQuery}
                                onChange={e => setEstimateSearchQuery(e.target.value)}
                                className="pr-8 pl-3 py-1.5 bg-[#faf8f4] dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-bold outline-none focus:border-amber-500 w-56"
                              />
                            </div>
                            {uploadedEstimateItems.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setUploadedEstimateItems([]);
                                  setEstimateUploadSuccessMsg(null);
                                }}
                                className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl cursor-pointer"
                                title="پاکسازی کل برآورد"
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </div>

                        {uploadedEstimateItems.length > 0 ? (
                          <div className="border border-stone-200/80 dark:border-slate-700 rounded-2xl overflow-hidden max-h-[380px] overflow-y-auto custom-scrollbar">
                            <table className="w-full text-right text-xs min-w-[900px]">
                              <thead className="bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 font-black sticky top-0 border-b border-stone-200 dark:border-slate-700 z-10 text-[11px]">
                                <tr>
                                  <th className="p-2.5 w-10 text-center">#</th>
                                  <th className="p-2.5 w-28 font-mono text-center">کد آیتم</th>
                                  <th className="p-2.5 w-28 text-center">نوع ردیف</th>
                                  <th className="p-2.5">شرح ردیف متره و برآورد</th>
                                  <th className="p-2.5 text-center w-20">واحد</th>
                                  <th className="p-2.5 text-center w-24">مقدار</th>
                                  <th className="p-2.5 text-left w-32">بهای واحد (ریال)</th>
                                  <th className="p-2.5 text-left w-36">بهای کل (ریال)</th>
                                  <th className="p-2.5 text-center w-12">حذف</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-stone-100 dark:divide-slate-800 text-stone-700 dark:text-slate-200 font-bold">
                                {filteredEstimates.slice(0, 150).map(({ row, idx }) => (
                                  <tr key={row.id || idx} className="hover:bg-amber-50/20 dark:hover:bg-slate-800/40 transition-colors">
                                    <td className="p-2 text-center text-stone-400 font-mono text-[10px]">{idx + 1}</td>
                                    <td className="p-2">
                                      <input
                                        type="text"
                                        value={row.code || ''}
                                        onChange={e => handleUpdateEstimateItem(idx, 'code', e.target.value)}
                                        className="w-full px-2 py-1 bg-amber-50/50 dark:bg-slate-800 border border-amber-200/70 dark:border-slate-700 rounded-lg font-mono font-black text-center text-xs"
                                      />
                                    </td>
                                    <td className="p-2">
                                      <select
                                        value={row.itemType || 'NORMAL'}
                                        onChange={e => handleUpdateEstimateItem(idx, 'itemType', e.target.value)}
                                        className={`w-full px-2 py-1 rounded-lg text-[10px] font-black border ${
                                          row.itemType === 'STARRED'
                                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                                            : row.itemType === 'INVOICE'
                                              ? 'bg-blue-100 text-blue-900 border-blue-300'
                                              : 'bg-stone-50 dark:bg-slate-800 text-stone-700 dark:text-slate-200 border-stone-200 dark:border-slate-700'
                                        }`}
                                      >
                                        <option value="NORMAL">پایه فهرست‌بها</option>
                                        <option value="STARRED">ستاره‌دار ⭐</option>
                                        <option value="INVOICE">فاکتوری 🧾</option>
                                      </select>
                                    </td>
                                    <td className="p-2">
                                      <input
                                        type="text"
                                        value={row.description || ''}
                                        onChange={e => handleUpdateEstimateItem(idx, 'description', e.target.value)}
                                        className="w-full px-2.5 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                      />
                                    </td>
                                    <td className="p-2">
                                      <input
                                        type="text"
                                        value={row.unit || ''}
                                        onChange={e => handleUpdateEstimateItem(idx, 'unit', e.target.value)}
                                        className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-center text-xs"
                                      />
                                    </td>
                                    <td className="p-2">
                                      <input
                                        type="number"
                                        step="any"
                                        value={row.quantity !== undefined ? row.quantity : 1}
                                        onChange={e => handleUpdateEstimateItem(idx, 'quantity', Number(e.target.value))}
                                        className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg font-mono text-center text-xs"
                                      />
                                    </td>
                                    <td className="p-2">
                                      <input
                                        type="number"
                                        step="any"
                                        value={row.unitPrice !== undefined ? row.unitPrice : 0}
                                        onChange={e => handleUpdateEstimateItem(idx, 'unitPrice', Number(e.target.value))}
                                        className="w-full px-2 py-1 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg font-mono text-left text-xs"
                                      />
                                    </td>
                                    <td className="p-2 text-left font-mono font-black text-stone-900 dark:text-white">
                                      {Number(row.total || 0).toLocaleString('fa-IR')}
                                    </td>
                                    <td className="p-2 text-center">
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveEstimateItem(idx)}
                                        className="p-1 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                                      >
                                        <Trash2 size={14} />
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <p className="text-xs text-stone-400 italic text-center py-8 bg-[#faf8f4] dark:bg-slate-800/40 rounded-2xl border border-dashed border-stone-200 dark:border-slate-700">
                            هیچ ردیف برآوردی ثبت نشده است. فایل اکسل برآورد را بارگذاری نمایید، یا از تب ۶ (فهارس بها) منتقل کنید، یا دکمه «افزودن دستی ردیف برآورد» را بزنید.
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {activeModalTab === 'settings' && <div className="space-y-6 animate-fadeIn text-right" dir="rtl">
                  <div className="p-4 bg-slate-50 rounded-3xl border border-slate-200 text-right">
                    <span className="text-xs font-black text-stone-700 block mb-1">⚙️ تنظیمات و تقویم پروژه</span>
                    <p className="text-[10px] text-slate-400 font-bold">تنظیم پارامترهای پایه‌ای تقویم کاری و زمان کارگاه برای دفتر فنی</p>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs font-black text-stone-600 block mb-1">تقویم کاری استاندارد پروژه (Working Calendar)</label>
                      <select 
                        value={formData.calendar || 'تقویم کارگاهی (۶ روزه - ۴۴ ساعت در هفته)'} 
                        onChange={e => setFormData({...formData, calendar: e.target.value})}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-stone-700"
                      >
                        <option value="تقویم کارگاهی (۶ روزه - ۴۴ ساعت در هفته)">تقویم کارگاهی استاندارد (شنبه تا پنجشنبه - ۸ ساعت روزانه)</option>
                        <option value="تقویم کارگاهی فشرده (۶ روزه - ۶۰ ساعت در هفته)">تقویم فشرده کارگاه صنعتی (شنبه تا پنجشنبه - ۱۰ ساعت روزانه)</option>
                        <option value="تقویم رسمی کشور">تقویم اداری رسمی کل کشور (پنج روز کاری در هفته)</option>
                        <option value="تقویم نوبتی (شیفت شب و روز)">تقویم نوبتی ۲۴ ساعته (۷ روز هفته - شیفت‌های چرخشی)</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-black text-stone-600 block mb-1">ساعات کاری استاندار روزانه (ساعت مفید)</label>
                      <input 
                        type="number" 
                        placeholder="8" 
                        value={(formData.defaultSettings as any)?.dailyHours || 8} 
                        onChange={e => setFormData({
                          ...formData, 
                          defaultSettings: { ...formData.defaultSettings, dailyHours: Number(e.target.value) } as any
                        })}
                        className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-stone-700 text-center" 
                      />
                    </div>
                  </div>
                </div>}

                {activeModalTab === 'notes_attach' && <div className="space-y-6 animate-fadeIn text-right" dir="rtl">
                  <div className="p-4 bg-[#faf8f4] dark:bg-slate-800/80 rounded-3xl border border-stone-200/70 dark:border-slate-700 text-right">
                    <span className="text-xs font-black text-stone-800 dark:text-slate-100 block mb-1">📝 آرشیو اسناد رسمی، مکاتبات و لاگ حسابرسی پیمان (Document Archive & Audit Trail)</span>
                    <p className="text-[10px] text-stone-500 dark:text-slate-400 font-bold">ثبت ابلاغیه‌ها، طبقه‌بندی پیوست‌های قراردادی و مشاهده سوابق حسابرسی تغییرات پیمان با قابلیت چاپ رسمی</p>
                  </div>

                  {/* Notes Section */}
                  <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200/80 dark:border-slate-800 space-y-3 shadow-sm">
                    <label className="text-xs font-black text-stone-800 dark:text-slate-100 block">💬 ثبت یادداشت، دستور کار یا ابلاغیه جدید</label>
                    <div className="flex gap-2">
                      <textarea 
                        rows={2}
                        placeholder="متن یادداشت، مصوبه جلسه یا دستور کار قراردادی را وارد کنید..." 
                        value={newNote} 
                        onChange={e => setNewNote(e.target.value)} 
                        className="flex-1 p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold resize-none"
                      />
                    </div>
                    <div className="flex justify-end">
                      <button 
                        type="button" 
                        onClick={handleAddNote} 
                        className="px-5 py-2 bg-amber-600 text-white rounded-xl text-xs font-black hover:bg-amber-700 transition-all cursor-pointer"
                      >
                        ثبت و ذخیره یادداشت
                      </button>
                    </div>

                    <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2 max-h-48 overflow-y-auto">
                      <span className="text-[10px] font-black text-slate-400 block">یادداشت‌ها و مصوبات ثبت شده پیشین:</span>
                      {(formData.notesList || []).map((n) => (
                        <div key={n.id} className="bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-100 dark:border-slate-700 text-right relative">
                          <div className="flex justify-between items-center mb-1.5">
                            <span className="text-[10px] font-black text-amber-700 dark:text-amber-400">{n.author}</span>
                            <span className="text-[9px] text-slate-400 font-mono font-bold">{n.date}</span>
                          </div>
                          <p className="text-xs font-bold text-stone-700 dark:text-slate-200 leading-relaxed">{n.text}</p>
                          <button 
                            type="button" 
                            onClick={() => setFormData(prev => ({ ...prev, notesList: (prev.notesList || []).filter(item => item.id !== n.id) }))}
                            className="absolute left-2.5 top-2.5 text-slate-300 hover:text-red-500 text-xs font-bold cursor-pointer"
                          >
                            حذف
                          </button>
                        </div>
                      ))}
                      {(formData.notesList || []).length === 0 && <p className="text-[10px] text-slate-400 italic text-center py-2">هیچ یادداشتی ثبت نشده است.</p>}
                    </div>
                  </div>

                  {/* Categorized File Upload Section */}
                  <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200/80 dark:border-slate-800 space-y-3 shadow-sm">
                    <label className="text-xs font-black text-stone-800 dark:text-slate-100 block flex items-center gap-1.5">📎 آرشیو طبقه‌بندی‌شده مستندات و پیوست‌های فنی قرارداد (Attachments)</label>

                    <div className="bg-slate-50 dark:bg-slate-800/70 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-[10px] font-black text-stone-600 dark:text-slate-300 block mb-1">طبقه‌بندی سند قراردادی</label>
                          <select
                            value={attachmentCategory}
                            onChange={e => setAttachmentCategory(e.target.value as any)}
                            className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          >
                            <option value="AGREEMENT">موافقت‌نامه، شرایط عمومی و خصوصی پیمان</option>
                            <option value="BOQ_ESTIMATE">دفترچه فهرست بها، متره و برآورد منضم به پیمان</option>
                            <option value="WARRANTIES">تصویر تضامین بانکی و بیمه‌نامه‌های پروژه</option>
                            <option value="DRAWINGS">نقشه‌های ابلاغی، اجرایی و مشخصات فنی</option>
                            <option value="CORRESPONDENCE">ابلاغیه‌ها، دستورکارها و صورت‌جلسات</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] font-black text-stone-600 dark:text-slate-300 block mb-1">شرح و بابت فایل</label>
                          <input
                            type="text"
                            placeholder="مثال: اسکن موافقت‌نامه امضا شده، صورتجلسه تحویل زمین..."
                            value={attachmentPurpose}
                            onChange={e => setAttachmentPurpose(e.target.value)}
                            className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                          />
                        </div>
                      </div>
                      <input
                        type="file"
                        ref={attachmentFileInputRef}
                        onChange={handleRealFileUpload}
                        multiple
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => attachmentFileInputRef.current?.click()}
                        className="w-full p-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-black text-xs flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                      >
                        <Upload size={16}/> انتخاب و بارگذاری سند از کامپیوتر
                      </button>
                    </div>

                    <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
                      <span className="text-[10px] font-black text-slate-400 block">اسناد و پیوست‌های ثبت شده پروژه ({(formData.attachmentsList || []).length} سند):</span>
                      {(formData.attachmentsList || []).map((att: any) => {
                        const catLabel =
                          att.category === 'AGREEMENT' ? 'موافقت‌نامه و شرایط پیمان' :
                          att.category === 'BOQ_ESTIMATE' ? 'دفترچه برآورد و فهرست بها' :
                          att.category === 'WARRANTIES' ? 'تضامین و بیمه‌نامه‌ها' :
                          att.category === 'DRAWINGS' ? 'نقشه‌ها و مشخصات فنی' :
                          att.category === 'CORRESPONDENCE' ? 'ابلاغیه‌ها و صورت‌جلسات' : 'سند فنی پیمان';
                        return (
                          <div key={att.id} className="bg-white dark:bg-slate-800 border border-stone-200/80 dark:border-slate-700 p-3 rounded-xl flex items-center justify-between text-xs hover:shadow-sm transition-all">
                            <div className="flex items-center gap-3">
                              <FileText size={18} className="text-amber-600 shrink-0" />
                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-black text-stone-800 dark:text-slate-100">{att.name}</span>
                                  <span className="px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[9px] font-black">{catLabel}</span>
                                  <span className="text-[9px] text-slate-400 font-bold">({att.size})</span>
                                </div>
                                <p className="text-[10px] text-stone-500 dark:text-slate-400 font-bold mt-0.5">📌 بابت / توضیحات: {att.purpose || 'اسناد فنی پیمان'}</p>
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="text-[9px] text-slate-400 font-mono font-bold">{att.date}</span>
                              {att.url && (
                                <a
                                  href={att.url}
                                  download={att.name}
                                  className="px-2 py-1 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-stone-700 dark:text-slate-200 text-[10px] font-black rounded-lg flex items-center gap-1"
                                >
                                  <Download size={12}/> دانلود
                                </a>
                              )}
                              <button 
                                type="button" 
                                onClick={() => setFormData(p => ({ ...p, attachmentsList: (p.attachmentsList || []).filter((item: any) => item.id !== att.id) }))} 
                                className="text-red-500 hover:text-red-700 font-bold p-1 hover:bg-red-50 rounded cursor-pointer"
                              >
                                حذف
                              </button>
                            </div>
                          </div>
                        );
                      })}
                      {(formData.attachmentsList || []).length === 0 && <p className="text-[10px] text-slate-400 italic text-center py-2">هیچ فایلی ضمیمه نشده است.</p>}
                    </div>
                  </div>

                  {/* Audit Trail Log Section */}
                  <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200/80 dark:border-slate-800 space-y-3 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-black text-stone-800 dark:text-slate-100 flex items-center gap-1.5">
                        <History size={16} className="text-amber-600" />
                        لاگ حسابرسی و تاریخچه تغییرات پیمان (Contract Audit Trail)
                      </label>
                      <div className="flex items-center gap-2">
                        <select
                          value={auditUserFilter}
                          onChange={e => setAuditUserFilter(e.target.value)}
                          className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-[10px] font-bold"
                        >
                          <option value="ALL">همه کاربران</option>
                          {Array.from(new Set((formData.auditLogsList || []).map(l => l.user))).map(u => (
                            <option key={u} value={u}>{u}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleExportAuditPDF(formData.auditLogsList || [], formData.title || 'پروژه', auditUserFilter)}
                          className="px-3 py-1.5 bg-stone-900 dark:bg-amber-500 text-white dark:text-stone-950 rounded-xl text-[10px] font-black flex items-center gap-1.5 cursor-pointer"
                        >
                          <Printer size={13} /> چاپ گزارش حسابرسی
                        </button>
                      </div>
                    </div>

                    <div className="border border-stone-200/80 dark:border-slate-700 rounded-xl overflow-hidden max-h-52 overflow-y-auto">
                      <table className="w-full text-right text-[10px]">
                        <thead className="bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 font-black sticky top-0">
                          <tr>
                            <th className="p-2.5">کاربر اقدام‌کننده</th>
                            <th className="p-2.5">نوع عملیات</th>
                            <th className="p-2.5">شرح دقیق رویداد</th>
                            <th className="p-2.5 text-left">تاریخ و ساعت</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800 font-bold text-stone-600 dark:text-slate-300">
                          {(formData.auditLogsList || [])
                            .filter(l => auditUserFilter === 'ALL' || l.user === auditUserFilter)
                            .map((log) => (
                              <tr key={log.id} className="hover:bg-stone-50 dark:hover:bg-slate-800/50">
                                <td className="p-2.5 font-mono text-stone-800 dark:text-slate-100">{log.user}</td>
                                <td className="p-2.5">
                                  <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[9px] font-mono">
                                    {log.action}
                                  </span>
                                </td>
                                <td className="p-2.5">{log.details}</td>
                                <td className="p-2.5 text-left font-mono text-stone-400">{log.date}</td>
                              </tr>
                            ))}
                          {(formData.auditLogsList || []).length === 0 && (
                            <tr>
                              <td colSpan={4} className="p-4 text-center text-stone-400">هیچ لاگ حسابرسی ثبت نشده است.</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>}

                {activeModalTab === 'technical' && formData.contractType !== 'CBS' && (() => {
                  const isLumpSum = formData.contractType === 'LUMP_SUM';
                  const isCostPlus = formData.contractType === 'COST_PLUS';

                  // 1. LUMP-SUM SPECIALIZED WORKBENCH (ضوابط پرداخت سرجمع، تعدیل و کارهای جدید)
                  if (isLumpSum) {
                    const ls = formData.lumpSumTerms || {};
                    const initBudget = Number(formData.initialBudget || 0);
                    const maxVarPct = ls.maxVariationCeilingPercent !== undefined ? Number(ls.maxVariationCeilingPercent) : 10;
                    const maxVarAmount = Math.round(initBudget * (maxVarPct / 100));
                    const wbsList = (formData.wbsScheduleMapping || []) as CbsMappingItem[];
                    const wbsMainWeight = calculateWbsMainWeightsSum(wbsList);
                    const wbsMainBudget = calculateWbsMainBudgetSum(wbsList);

                    const updateLumpSumField = (field: string, value: any) => {
                      setFormData(prev => ({
                        ...prev,
                        lumpSumTerms: {
                          ...(prev.lumpSumTerms || {}),
                          [field]: value
                        }
                      }));
                    };

                    return (
                      <div className="space-y-5 animate-fadeIn text-right" dir="rtl">
                        {/* Executive Banner for Lump-Sum */}
                        <div className="bg-gradient-to-l from-stone-900 via-stone-800 to-stone-900 text-white p-5 rounded-3xl shadow-sm border border-stone-700 flex flex-wrap items-center justify-between gap-4">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <Scale size={18} className="text-amber-400" />
                              <h4 className="text-sm font-black text-amber-400">
                                ضوابط مالی، مراحل پرداخت و نحوه محاسبه تغییرات در قرارداد سرجمع (Lump-Sum / EPC)
                              </h4>
                            </div>
                            <p className="text-[11px] text-stone-300 font-bold">
                              در پیمان سرجمع، پرداخت‌ها بر اساس پیشرفت وزنی بسته‌های کاری (WBS) و تحقق نقاط عطف (Milestones) از مبلغ مقطوع انجام می‌شود.
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-3">
                            <div className="bg-white/10 px-4 py-2.5 rounded-2xl border border-white/15 text-center">
                              <span className="text-[10px] font-bold text-stone-300 block">مبلغ کل مقطوع پیمان</span>
                              <span className="text-sm font-black font-mono text-amber-400">
                                {initBudget.toLocaleString('fa-IR')} {formData.currency || 'تومان'}
                              </span>
                            </div>
                            <div className="bg-white/10 px-4 py-2.5 rounded-2xl border border-white/15 text-center">
                              <span className="text-[10px] font-bold text-stone-300 block">سقف مجاز کارهای جدید ({maxVarPct}٪)</span>
                              <span className="text-sm font-black font-mono text-emerald-400">
                                {maxVarAmount.toLocaleString('fa-IR')} {formData.currency || 'تومان'}
                              </span>
                            </div>
                            <div className="bg-white/10 px-4 py-2.5 rounded-2xl border border-white/15 text-center">
                              <span className="text-[10px] font-bold text-stone-300 block">تراز اوزان WBS سرجمع</span>
                              <span className={`text-sm font-black font-mono ${Math.abs(wbsMainWeight - 100) <= 0.2 ? 'text-emerald-400' : 'text-amber-300'}`}>
                                {wbsMainWeight.toLocaleString('fa-IR')}٪
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Section 1: Variation & New Work Valuation Rules */}
                        <div className="bg-white dark:bg-stone-900 p-5 rounded-3xl border border-stone-200/80 dark:border-stone-700 shadow-sm space-y-4">
                          <div className="flex items-center justify-between border-b border-stone-100 dark:border-stone-800 pb-3">
                            <h5 className="text-xs font-black text-stone-800 dark:text-white flex items-center gap-2">
                              <FileText size={16} className="text-amber-600" />
                              <span>۱. نحوه قیمت‌گذاری کارهای جدید، اضافات یا حذفیات خارج از شرح خدمات مقطوع</span>
                            </h5>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                              <label className="text-[11px] font-black text-stone-600 dark:text-stone-300 block mb-1.5">
                                مبنای محاسبه مبالغ تغییرات مقادیر (Variation Valuation Basis)
                              </label>
                              <select
                                value={ls.variationValuationBasis || 'CONTRACT_BREAKDOWN'}
                                onChange={e => updateLumpSumField('variationValuationBasis', e.target.value)}
                                className="w-full p-3 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-white"
                              >
                                <option value="CONTRACT_BREAKDOWN">بر اساس جدول تفکیک قیمت مقطوع منضم به پیمان (WBS Breakdown)</option>
                                <option value="BASE_PRICE_LIST">بر اساس فهرست بهای واحد پایه مرجع با ضریب توافقی</option>
                                <option value="AGREED_INVOICE">بر اساس اسناد مثبته، استعلام بها و صورت‌جلسه توافقی</option>
                              </select>
                            </div>

                            <div>
                              <label className="text-[11px] font-black text-stone-600 dark:text-stone-300 block mb-1.5">
                                وضعیت تعدیل آحادبها در قرارداد سرجمع
                              </label>
                              <select
                                value={ls.adjustmentType || 'FIXED_NO_ADJUSTMENT'}
                                onChange={e => {
                                  updateLumpSumField('adjustmentType', e.target.value);
                                  setFormData(prev => ({
                                    ...prev,
                                    adjustmentPeriod:
                                      e.target.value === 'FIXED_NO_ADJUSTMENT'
                                        ? 'فاقد تعدیل (مقطوع)'
                                        : e.target.value === 'INDEX_BASED'
                                          ? 'مشمول تعدیل طبق بخشنامه'
                                          : 'تعدیل توافقی فرمولی'
                                  }));
                                }}
                                className="w-full p-3 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-white"
                              >
                                <option value="FIXED_NO_ADJUSTMENT">قیمت کاملاً مقطوع و فاقد تعدیل تا پایان مدت پیمان</option>
                                <option value="INDEX_BASED">مشمول تعدیل طبق شاخص‌های ابلاغی سازمان برنامه و بودجه</option>
                                <option value="FORMULA_BASED">مشمول تعدیل طبق فرمول اختصاصی شرایط خصوصی پیمان</option>
                              </select>
                            </div>

                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <label className="text-[11px] font-black text-stone-600 dark:text-stone-300 block">
                                  فهرست بهای مرجع جهت قیمت‌گذاری کارهای جدید احتمالی
                                </label>
                                <button
                                  type="button"
                                  onClick={() => setActiveModalTab('structure')}
                                  className="text-[10px] font-black text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                                >
                                  مدیریت فهارس بهای پایه (تب ۶: {(formData.priceLists || []).length.toLocaleString('fa-IR')} دفترچه) ←
                                </button>
                              </div>
                              <input
                                type="text"
                                placeholder="مثال: فهرست بهای واحد پایه رشته ابنیه سال ۱۴۰۳"
                                value={ls.variationReferencePriceList ?? 'فهرست بهای واحد پایه سال ۱۴۰۳'}
                                onChange={e => updateLumpSumField('variationReferencePriceList', e.target.value)}
                                className="w-full p-3 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-white"
                              />
                              {(formData.priceLists || []).length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                  <span className="text-[9px] font-bold text-stone-400">انتخاب سریع از فهارس بارگذاری‌شده در تب ۶:</span>
                                  {(formData.priceLists || []).map(pl => (
                                    <button
                                      key={pl.id}
                                      type="button"
                                      onClick={() => updateLumpSumField('variationReferencePriceList', `${pl.title} (سال ${pl.year})`)}
                                      className="px-2 py-0.5 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-lg text-[9px] font-black cursor-pointer"
                                    >
                                      {pl.title} ({pl.year})
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="text-[11px] font-black text-stone-600 dark:text-stone-300 block mb-1.5">
                                  پلوس/مینوس کارهای جدید (٪)
                                </label>
                                <input
                                  type="number"
                                  step="0.5"
                                  value={ls.variationPlusMinusPercent ?? 0}
                                  onChange={e => updateLumpSumField('variationPlusMinusPercent', Number(e.target.value))}
                                  className="w-full p-3 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-mono font-black text-center text-stone-800 dark:text-white"
                                />
                              </div>
                              <div>
                                <label className="text-[11px] font-black text-stone-600 dark:text-stone-300 block mb-1.5">
                                  سقف مجاز تغییرات مقادیر (٪)
                                </label>
                                <input
                                  type="number"
                                  step="1"
                                  value={ls.maxVariationCeilingPercent ?? 10}
                                  onChange={e => updateLumpSumField('maxVariationCeilingPercent', Number(e.target.value))}
                                  className="w-full p-3 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-mono font-black text-center text-stone-800 dark:text-white"
                                />
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Section 2: Milestone Payment Policy & WBS Alignment */}
                        <div className="bg-white dark:bg-stone-900 p-5 rounded-3xl border border-stone-200/80 dark:border-stone-700 shadow-sm space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 dark:border-stone-800 pb-3">
                            <h5 className="text-xs font-black text-stone-800 dark:text-white flex items-center gap-2">
                              <CheckCircle2 size={16} className="text-emerald-600" />
                              <span>۲. ضوابط آزادسازی مراحل پرداخت (Milestones) و تراز با جدول WBS</span>
                            </h5>
                            <div className="flex items-center gap-2">
                              {initBudget > 0 && wbsList.length > 0 && (
                                <button
                                  type="button"
                                  onClick={handleScaleWbsToContractBudget}
                                  className="px-3 py-1.5 bg-purple-50 dark:bg-purple-950/40 hover:bg-purple-100 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 rounded-xl text-[10px] font-black cursor-pointer"
                                >
                                  توزیع خودکار مبلغ مقطوع پیمان روی ردیف‌های WBS (تب ۵)
                                </button>
                              )}
                            </div>
                          </div>

                          <div>
                            <label className="text-[11px] font-black text-stone-600 dark:text-stone-300 block mb-1.5">
                              دستورالعمل تایید پیشرفت فیزیکی و پرداخت مراحل سرجمع (Milestone Payment Policy)
                            </label>
                            <textarea
                              rows={3}
                              value={ls.milestonePaymentPolicy ?? ''}
                              onChange={e => updateLumpSumField('milestonePaymentPolicy', e.target.value)}
                              placeholder="شرایط تایید هر مرحله کاری، مدارک مورد نیاز برای آزادسازی وجه هر مایلستون و نحوه تایید مهندس مشاور..."
                              className="w-full p-3 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-2xl text-xs font-bold text-stone-800 dark:text-white resize-none leading-relaxed"
                            />
                          </div>

                          <div className="bg-stone-50 dark:bg-stone-800/60 p-3.5 rounded-2xl border border-stone-200/70 dark:border-stone-700 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                            <span className="text-stone-600 dark:text-stone-300">
                              جمع مبالغ بسته‌های کاری تعریف‌شده در تب ۵: <strong className="font-mono text-stone-900 dark:text-white">{wbsMainBudget.toLocaleString('fa-IR')} {formData.currency || 'تومان'}</strong>
                            </span>
                            <button
                              type="button"
                              onClick={() => setActiveModalTab('wbs_schedule')}
                              className="text-amber-700 dark:text-amber-400 font-black hover:underline cursor-pointer"
                            >
                              مشاهده و ویرایش جدول مراحل پرداخت در تب ۵ ←
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  // 2. COST-PLUS / MANAGEMENT CONTRACTING WORKBENCH (حق‌الزحمه مدیریت پیمان و تنخواه‌گردان)
                  if (isCostPlus) {
                    const cp = formData.costPlusTerms || {};
                    const cpSummary = getCostPlusSummary(formData);

                    const updateCostPlusField = (field: string, value: any) => {
                      setFormData(prev => ({
                        ...prev,
                        costPlusTerms: {
                          ...(prev.costPlusTerms || {}),
                          [field]: value
                        }
                      }));
                    };

                    return (
                      <div className="space-y-5 animate-fadeIn text-right" dir="rtl">
                        {/* Live Cost-Plus Executive Calculator Banner */}
                        <div className="bg-gradient-to-l from-stone-900 via-stone-800 to-stone-900 text-white p-5 rounded-3xl shadow-sm border border-stone-700 flex flex-wrap items-center justify-between gap-4">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <Percent size={18} className="text-amber-400" />
                              <h4 className="text-sm font-black text-amber-400">
                                محاسبه‌گر زنده حق‌الزحمه مدیریت پیمان و سقف تعهد کارفرما (Cost-Plus / MC)
                              </h4>
                            </div>
                            <p className="text-[11px] text-stone-300 font-bold">
                              محاسبه خودکار سهم حق‌الزحمه مدیریت پیمانکار بر اساس برآورد هزینه‌های مستقیم اجرایی (Target Cost)
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-3">
                            <div className="bg-white/10 px-4 py-2.5 rounded-2xl border border-white/15 text-center">
                              <span className="text-[10px] font-bold text-stone-300 block">برآورد هزینه مستقیم (Cost)</span>
                              <span className="text-sm font-black font-mono text-white">
                                {cpSummary.directCost.toLocaleString('fa-IR')}
                              </span>
                            </div>
                            <div className="bg-white/10 px-4 py-2.5 rounded-2xl border border-white/15 text-center">
                              <span className="text-[10px] font-bold text-stone-300 block">حق‌الزحمه مدیریت ({cpSummary.effectiveFeePct}٪)</span>
                              <span className="text-sm font-black font-mono text-amber-400">
                                + {cpSummary.totalFeeAmount.toLocaleString('fa-IR')}
                              </span>
                            </div>
                            <div className="bg-emerald-500/20 px-4 py-2.5 rounded-2xl border border-emerald-400/30 text-center">
                              <span className="text-[10px] font-bold text-emerald-200 block">سقف کل تعهد کارفرما (Cost + Fee)</span>
                              <span className="text-sm font-black font-mono text-emerald-300">
                                {cpSummary.totalEmployerCeiling.toLocaleString('fa-IR')} {formData.currency || 'تومان'}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Section 1: Management Fee Structure */}
                        <div className="bg-white dark:bg-stone-900 p-5 rounded-3xl border border-stone-200/80 dark:border-stone-700 shadow-sm space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 dark:border-stone-800 pb-3">
                            <h5 className="text-xs font-black text-stone-800 dark:text-white flex items-center gap-2">
                              <Award size={16} className="text-amber-600" />
                              <span>۱. ساختار و نرخ‌های حق‌الزحمه مدیریت پیمان (Management Fee Model)</span>
                            </h5>
                            {cpSummary.totalEmployerCeiling > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setFormData(prev => ({
                                    ...prev,
                                    baseBudget: cpSummary.directCost,
                                    initialBudget: cpSummary.totalEmployerCeiling
                                  }));
                                  setCbsUploadSuccessMsg(`سقف کل تعهد کارفرما (${cpSummary.totalEmployerCeiling.toLocaleString('fa-IR')}) در مبلغ اولیه پیمان ثبت گردید.`);
                                }}
                                className="px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-xl text-[10px] font-black cursor-pointer"
                              >
                                ثبت سقف کل (هزینه + حق‌الزحمه) در مبلغ اولیه قرارداد
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                              <label className="text-[11px] font-black text-stone-600 dark:text-stone-300 block mb-1.5">
                                روش محاسبه حق‌الزحمه مدیر پیمان
                              </label>
                              <select
                                value={cp.feeModel || 'FLAT_PERCENT'}
                                onChange={e => updateCostPlusField('feeModel', e.target.value)}
                                className="w-full p-3 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-bold text-stone-800 dark:text-white"
                              >
                                <option value="FLAT_PERCENT">نرخ درصدی ثابت روی کل هزینه‌های مستقیم (Flat Percentage Fee)</option>
                                <option value="TIERED_BY_CATEGORY">نرخ درصدی تفکیکی بر اساس ماهیت هزینه (مصالح / دستمزد / ماشین‌آلات)</option>
                                <option value="FIXED_FEE_PLUS_PERCENT">ترکیبی: حق‌الزحمه ثابت ماهیانه + درصد از هزینه‌های اجرایی</option>
                              </select>
                            </div>

                            <div>
                              <label className="text-[11px] font-black text-stone-600 dark:text-stone-300 block mb-1.5">
                                درصد پایه حق‌الزحمه مدیریت پیمان (٪)
                              </label>
                              <input
                                type="number"
                                step="0.5"
                                value={cp.baseManagementFeePercent ?? 12}
                                onChange={e => updateCostPlusField('baseManagementFeePercent', Number(e.target.value))}
                                className="w-full p-3 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-sm font-mono font-black text-center text-stone-900 dark:text-white"
                              />
                            </div>
                          </div>

                          {cp.feeModel === 'TIERED_BY_CATEGORY' && (
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 bg-stone-50/80 dark:bg-stone-800/50 p-4 rounded-2xl border border-stone-200/70 dark:border-stone-700">
                              <div>
                                <label className="text-[10px] font-black text-stone-600 dark:text-stone-300 block mb-1">
                                  حق‌الزحمه خرید مصالح و تجهیزات (٪)
                                </label>
                                <input
                                  type="number"
                                  step="0.5"
                                  value={cp.materialsFeePercent ?? 8}
                                  onChange={e => updateCostPlusField('materialsFeePercent', Number(e.target.value))}
                                  className="w-full p-2.5 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-mono font-black text-center"
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-black text-stone-600 dark:text-stone-300 block mb-1">
                                  حق‌الزحمه دستمزد و پیمانکاران جزء (٪)
                                </label>
                                <input
                                  type="number"
                                  step="0.5"
                                  value={cp.laborSubcontractorFeePercent ?? 15}
                                  onChange={e => updateCostPlusField('laborSubcontractorFeePercent', Number(e.target.value))}
                                  className="w-full p-2.5 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-mono font-black text-center"
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-black text-stone-600 dark:text-stone-300 block mb-1">
                                  حق‌الزحمه ماشین‌آلات و تجهیز کارگاه (٪)
                                </label>
                                <input
                                  type="number"
                                  step="0.5"
                                  value={cp.machineryEquipmentFeePercent ?? 10}
                                  onChange={e => updateCostPlusField('machineryEquipmentFeePercent', Number(e.target.value))}
                                  className="w-full p-2.5 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-mono font-black text-center"
                                />
                              </div>
                            </div>
                          )}

                          {cp.feeModel === 'FIXED_FEE_PLUS_PERCENT' && (
                            <div className="bg-stone-50/80 dark:bg-stone-800/50 p-4 rounded-2xl border border-stone-200/70 dark:border-stone-700 flex flex-wrap items-center justify-between gap-4">
                              <div className="flex-1 min-w-[220px]">
                                <label className="text-[11px] font-black text-stone-600 dark:text-stone-300 block mb-1">
                                  مبلغ ثابت ماهیانه مدیریت کارگاه ({formData.currency || 'تومان'} در ماه)
                                </label>
                                <input
                                  type="number"
                                  step="any"
                                  value={cp.fixedMonthlyFeeAmount ?? 0}
                                  onChange={e => updateCostPlusField('fixedMonthlyFeeAmount', Number(e.target.value))}
                                  className="w-full p-2.5 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-mono font-black text-center"
                                />
                              </div>
                              <div className="text-xs font-bold text-stone-500 dark:text-stone-300">
                                مدت تقریبی پیمان: <strong className="font-mono">{cpSummary.approxMonths} ماه</strong> · جمع حق‌الزحمه ثابت دوره: <strong className="font-mono text-indigo-700 dark:text-indigo-300">{cpSummary.fixedMonthlyFee.toLocaleString('fa-IR')} {formData.currency || 'تومان'}</strong>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Section 2: Revolving Imprest Fund & Reimbursable Costs Policy */}
                        <div className="bg-white dark:bg-stone-900 p-5 rounded-3xl border border-stone-200/80 dark:border-stone-700 shadow-sm space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 dark:border-stone-800 pb-3">
                            <h5 className="text-xs font-black text-stone-800 dark:text-white flex items-center gap-2">
                              <DollarSign size={16} className="text-emerald-600" />
                              <span>۲. تنخواه‌گردان کارگاهی (Revolving Imprest Fund) و تفکیک هزینه‌های قابل قبول</span>
                            </h5>
                            {cpSummary.directCost > 0 && (
                              <button
                                type="button"
                                onClick={() => updateCostPlusField('revolvingFundAmount', Math.round(cpSummary.directCost * 0.1))}
                                className="px-3 py-1 bg-amber-50 dark:bg-stone-800 hover:bg-amber-100 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-stone-700 rounded-xl text-[10px] font-black cursor-pointer"
                              >
                                تنظیم خودکار تنخواه معادل ۱۰٪ برآورد هزینه مستقیم
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                              <label className="text-[11px] font-black text-stone-600 dark:text-stone-300 block mb-1.5">
                                سقف مبلغ تنخواه‌گردان اولیه کارفرما ({formData.currency || 'تومان'})
                              </label>
                              <input
                                type="number"
                                step="any"
                                value={cp.revolvingFundAmount ?? 0}
                                onChange={e => updateCostPlusField('revolvingFundAmount', Number(e.target.value))}
                                className="w-full p-3 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-mono font-black text-center"
                              />
                            </div>
                            <div>
                              <label className="text-[11px] font-black text-stone-600 dark:text-stone-300 block mb-1.5">
                                حد نصاب تسویه اسناد مثبته و شارژ مجدد تنخواه (٪ مصرف)
                              </label>
                              <input
                                type="number"
                                step="5"
                                value={cp.revolvingFundReplenishPercent ?? 70}
                                onChange={e => updateCostPlusField('revolvingFundReplenishPercent', Number(e.target.value))}
                                className="w-full p-3 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-xs font-mono font-black text-center"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                            <div>
                              <label className="text-[11px] font-black text-emerald-700 dark:text-emerald-400 block mb-1.5">
                                ✓ شرح هزینه‌های مستقیم قابل قبول کارفرما (Reimbursable Costs)
                              </label>
                              <textarea
                                rows={3}
                                value={cp.reimbursableCostsPolicy ?? ''}
                                onChange={e => updateCostPlusField('reimbursableCostsPolicy', e.target.value)}
                                className="w-full p-3 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-2xl text-xs font-bold text-stone-800 dark:text-white resize-none leading-relaxed"
                              />
                            </div>
                            <div>
                              <label className="text-[11px] font-black text-rose-700 dark:text-rose-400 block mb-1.5">
                                ✕ شرح هزینه‌های تعهدی پیمانکار / غیرقابل پرداخت از تنخواه (Non-Reimbursable)
                              </label>
                              <textarea
                                rows={3}
                                value={cp.nonReimbursableCostsPolicy ?? ''}
                                onChange={e => updateCostPlusField('nonReimbursableCostsPolicy', e.target.value)}
                                className="w-full p-3 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-2xl text-xs font-bold text-stone-800 dark:text-white resize-none leading-relaxed"
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  // 3. UNIT-PRICE CONTRACT WORKBENCH (ضرایب ۵گانه فهرست بهایی)
                  const compoundMultiplier = getCompoundContractCoefficient(formData);
                  const plusMinusPercent = ((compoundMultiplier - 1) * 100);
                  const baseEstimateSum = (uploadedEstimateItems || []).reduce((s: number, it: any) => s + (Number(it.total) || (Number(it.quantity || 0) * Number(it.unitPrice || 0))), 0);
                  const adjustedEstimateSum = Math.round(baseEstimateSum * compoundMultiplier);

                  return (
                    <div className="space-y-6 animate-fadeIn">
                      {/* Live Compound Coefficient Summary Card */}
                      <div className="bg-gradient-to-l from-stone-900 via-stone-800 to-stone-900 text-white p-5 rounded-2xl shadow-lg border border-stone-700 flex flex-wrap items-center justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <Percent size={18} className="text-amber-400" />
                            <h4 className="text-sm font-black text-amber-400">محاسبه‌گر زنده ضریب ترکیبی پیمان (Compound Contract Multiplier)</h4>
                          </div>
                          <p className="text-[11px] text-stone-300 font-bold">
                            حاصل‌ضرب زنجیره‌ای ضرایب منطقه‌ای، بالاسری، پیمانکار (پلوس/مینوس)، تجهیز کارگاه و ضرایب کلی پیمان
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-4">
                          <div className="bg-white/10 backdrop-blur px-4 py-2.5 rounded-xl border border-white/15 text-center">
                            <span className="text-[10px] font-bold text-stone-300 block">ضریب ترکیبی نهایی</span>
                            <span className="text-xl font-black font-mono text-amber-400" dir="ltr">{compoundMultiplier.toFixed(4)}</span>
                          </div>
                          <div className="bg-white/10 backdrop-blur px-4 py-2.5 rounded-xl border border-white/15 text-center">
                            <span className="text-[10px] font-bold text-stone-300 block">پلوس / مینوس کل پیمان</span>
                            <span className={`text-base font-black font-mono ${plusMinusPercent >= 0 ? 'text-emerald-400' : 'text-rose-400'}`} dir="ltr">
                              {plusMinusPercent >= 0 ? `+${plusMinusPercent.toFixed(2)}%` : `${plusMinusPercent.toFixed(2)}%`}
                            </span>
                          </div>
                          {baseEstimateSum > 0 && (
                            <div className="bg-emerald-500/15 px-4 py-2.5 rounded-xl border border-emerald-400/30 text-center">
                              <span className="text-[10px] font-bold text-emerald-200 block">برآورد پایه × ضریب ترکیبی</span>
                              <span className="text-sm font-black font-mono text-emerald-300">{adjustedEstimateSum.toLocaleString()} {formData.currency || 'تومان'}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Fixed 5 Standard Coefficients */}
                      <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-sm space-y-4">
                        <div className="flex items-center justify-between">
                          <h4 className="font-black text-xs text-stone-800 dark:text-slate-100 flex items-center gap-2">
                            <Percent size={15} className="text-amber-600" />
                            ضرایب ۵گانه استاندارد پیمان (ضرایب شناسنامه فهرست‌بهایی)
                          </h4>
                          <button
                            type="button"
                            onClick={() => setFormData({
                              ...formData,
                              coefficients: {
                                ...(formData.coefficients || { generalCoefficients: [], chapterCoefficients: [] }),
                                regional: 1,
                                overhead: 1.3,
                                contractor: 1,
                                equipment: 1.04,
                                others: 1,
                              }
                            })}
                            className="px-3 py-1 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-lg text-[10px] font-black cursor-pointer"
                          >
                            اعمال پیش‌فرض استاندارد سازمان برنامه (بالاسری 1.30 / تجهیز 1.04)
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                          {FIXED_COEFFICIENT_DESCRIPTORS.map(d => (
                            <div key={d.key} className="bg-stone-50 dark:bg-slate-800/80 p-3.5 rounded-xl border border-stone-200/70 dark:border-slate-700">
                              <label className="text-[11px] font-black text-stone-600 dark:text-slate-300 block mb-1.5">{d.label}</label>
                              <input
                                type="number"
                                step="0.001"
                                value={(formData.coefficients as any)?.[d.key] ?? 1}
                                onChange={e => setFormData({
                                  ...formData,
                                  coefficients: {
                                    ...formData.coefficients!,
                                    [d.key]: Number(e.target.value)
                                  }
                                })}
                                className="w-full bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 p-2 rounded-lg text-center font-black font-mono text-sm text-stone-800 dark:text-white focus:border-amber-500 outline-none"
                              />
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* General & Chapter Coefficients */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-sm space-y-3">
                          <div className="flex items-center justify-between">
                            <h4 className="font-black text-xs text-stone-800 dark:text-slate-100">ضرایب کلی سفارشی (صعوبت، ارتفاع، طبقات و...)</h4>
                            <button
                              type="button"
                              onClick={() => addCoeff('general')}
                              className="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 rounded-lg text-[10px] font-black cursor-pointer"
                            >
                              + افزودن ضریب کلی
                            </button>
                          </div>
                          {(formData.coefficients?.generalCoefficients || []).length === 0 ? (
                            <p className="text-[11px] text-stone-400 font-bold text-center py-4">ضریب کلی اضافه‌ای ثبت نشده است.</p>
                          ) : (
                            (formData.coefficients?.generalCoefficients || []).map((gc, i) => (
                              <div key={gc.id} className="flex items-center gap-2">
                                <input
                                  placeholder="عنوان ضریب (مثلاً ضریب طبقات)"
                                  value={gc.name}
                                  onChange={e => handleCoeffChange('general', i, 'name', e.target.value)}
                                  className="w-full p-2 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                />
                                <input
                                  type="number"
                                  step="0.001"
                                  value={gc.value}
                                  onChange={e => handleCoeffChange('general', i, 'value', Number(e.target.value))}
                                  className="w-28 p-2 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-center font-mono font-black text-xs"
                                />
                                <button type="button" onClick={() => removeCoeff('general', gc.id)} className="p-2 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer">
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            ))
                          )}
                        </div>

                        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-sm space-y-3">
                          <div className="flex items-center justify-between">
                            <h4 className="font-black text-xs text-stone-800 dark:text-slate-100">ضرایب اختصاصی فصول فهرست بها</h4>
                            <button
                              type="button"
                              onClick={() => addCoeff('chapter')}
                              className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 rounded-lg text-[10px] font-black cursor-pointer"
                            >
                              + افزودن ضریب فصلی
                            </button>
                          </div>
                          {(formData.coefficients?.chapterCoefficients || []).length === 0 ? (
                            <p className="text-[11px] text-stone-400 font-bold text-center py-4">ضریب فصلی ثبت نشده است.</p>
                          ) : (
                            (formData.coefficients?.chapterCoefficients || []).map((cc, i) => (
                              <div key={cc.id} className="flex items-center gap-2">
                                <input
                                  placeholder="کد یا عنوان فصل (مثلاً فصل ۰۲ بتن‌ریزی)"
                                  value={cc.chapterCode}
                                  onChange={e => handleCoeffChange('chapter', i, 'chapterCode', e.target.value)}
                                  className="w-full p-2 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-xs font-bold"
                                />
                                <input
                                  type="number"
                                  step="0.001"
                                  value={cc.multiplier}
                                  onChange={e => handleCoeffChange('chapter', i, 'multiplier', Number(e.target.value))}
                                  className="w-28 p-2 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-lg text-center font-mono font-black text-xs"
                                />
                                <button type="button" onClick={() => removeCoeff('chapter', cc.id)} className="p-2 text-red-500 hover:bg-red-50 rounded-lg cursor-pointer">
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}

              </form>
            </div>

            <div className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 border-t border-stone-200 dark:border-slate-800 bg-[#faf8f4] dark:bg-slate-800/60 rounded-b-[2.5rem]">
              <div className="flex items-center gap-2">
                {editingProject && (
                  <button
                    type="button"
                    onClick={() => handlePrintProjectContractSummary(formData)}
                    className="px-4 py-2.5 bg-white dark:bg-slate-800 hover:bg-stone-100 text-stone-700 dark:text-slate-200 border border-stone-200 dark:border-slate-700 font-black text-xs rounded-xl flex items-center gap-2 transition-all cursor-pointer"
                  >
                    <Printer size={15} />
                    <span>چاپ شناسنامه رسمی پیمان (A4)</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-6 py-3 text-stone-600 dark:text-slate-300 font-bold text-xs rounded-xl hover:bg-stone-200/70 dark:hover:bg-slate-700 transition-all cursor-pointer">انصراف</button>
                <button type="submit" onClick={handleSubmit} className="px-8 py-3 bg-gradient-to-l from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-stone-950 font-black text-xs rounded-xl shadow-lg shadow-amber-500/20 active:scale-95 transition-all cursor-pointer">
                  <div className="flex items-center gap-2">
                    <Save size={17}/> {editingProject ? 'ذخیره تغییرات و همگام‌سازی' : 'ثبت نهایی قرارداد جدید'}
                  </div>
                </button>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {isDeleteModalOpen && (
         <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-stone-950/60 backdrop-blur-md animate-fadeIn">
            <div className="bg-white rounded-3xl shadow-2xl p-8 max-w-sm text-center">
               <div className="w-16 h-16 bg-red-50 text-red-500 rounded-full mx-auto flex items-center justify-center mb-4"><AlertTriangle size={32}/></div>
               <h3 className="text-lg font-black text-stone-900">حذف پروژه</h3>
               <p className="text-sm text-stone-500 mt-2">آیا از حذف این پروژه اطمینان دارید؟</p>
               <div className="flex gap-4 mt-6">
                  <button onClick={() => setIsDeleteModalOpen(false)} className="flex-1 py-3 rounded-xl bg-slate-100 text-stone-700 font-bold">انصراف</button>
                  <button onClick={handleDelete} className="flex-1 py-3 rounded-xl bg-red-600 text-white font-bold">تایید و حذف</button>
               </div>
            </div>
         </div>
      )}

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

      {/* A4 Official Contract Datasheet Preview & Direct Print / Export Modal */}
      {datasheetPreviewProject && (() => {
        const p = datasheetPreviewProject;
        const parts = buildContractDatasheetReportParts(p, 'portrait');

        return (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-2 sm:p-6 bg-stone-950/75 backdrop-blur-md animate-fadeIn datasheet-print-modal-backdrop" dir="rtl">
            <div className="bg-stone-100 dark:bg-slate-900 w-full max-w-5xl max-h-[95vh] rounded-3xl shadow-2xl border border-stone-300 dark:border-slate-700 flex flex-col overflow-hidden">
              {/* Top Action Toolbar with Prominent Automatic Print Button */}
              <div className="bg-stone-900 text-white px-5 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-stone-700 no-print-datasheet">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500 text-stone-950 flex items-center justify-center font-black shadow">
                    <Printer size={20} />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                      شناسنامه رسمی و خلاصه مدیریتی پیمان (فرمت استاندارد A4)
                    </h3>
                    <p className="text-[11px] text-stone-300 font-bold">
                      {p.title || 'پروژه'} — شماره پیمان: {p.contractNumber || `PRJ-${p.id}`}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <OfficialPdfDownloadButton
                    payload={parts}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs sm:text-sm font-black shadow-lg shadow-emerald-600/25 cursor-pointer transition-all active:scale-95 disabled:opacity-40"
                  />
                  <button
                    type="button"
                    onClick={() => handleExecuteDirectPrint(p)}
                    className="px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-stone-950 rounded-xl text-xs sm:text-sm font-black flex items-center gap-2 shadow-lg shadow-amber-500/25 cursor-pointer transition-all active:scale-95"
                  >
                    <Printer size={17} />
                    <span>چاپ رسمی (A4)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDatasheetPreviewProject(null)}
                    className="p-2 bg-stone-800 hover:bg-red-600 text-stone-300 hover:text-white rounded-xl transition-colors cursor-pointer"
                    title="بستن پیش‌نمایش"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Scrollable A4 Sheet Container */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-8 flex justify-center bg-stone-200/80 dark:bg-slate-950">
                <div className="bg-white text-stone-900 w-full max-w-[210mm] rounded-xl shadow-xl border border-stone-300 overflow-hidden">
                  <iframe
                    title="پیش‌نمایش شناسنامه رسمی پیمان"
                    srcDoc={parts.standaloneHtml}
                    style={{
                      width: '100%',
                      height: 1120,
                      border: 0,
                      display: 'block',
                      backgroundColor: '#ffffff',
                    }}
                    onLoad={(e) => {
                      const iframe = e.currentTarget;
                      const doc = iframe.contentDocument;
                      if (doc && doc.body) {
                        iframe.style.height = `${Math.max(1120, doc.documentElement.scrollHeight + 24)}px`;
                      }
                    }}
                  />
                </div>
              </div>
            </div>
            <OfficialPrintPortal portalCss={parts.portalCss} bodyHtml={parts.bodyHtml} />
          </div>
        );
      })()}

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
    </div>
  );
}
