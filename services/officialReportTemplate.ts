import {
  Project,
  EstimateItem,
  ItemType,
  WorkflowStatus,
  WorkflowEvent,
  PriceListItem,
} from '../types';
import { HRService } from './hrService';
import { SystemAdminService } from './systemAdminService';
import { WorkflowService } from './workflowService';
import { OrganizationType } from '../systemAdminTypes';
import { resolveFullUserIdentity, formatSignatureDate } from '../src/utils/userFormatter';
import {
  downloadOfficialReportPdf,
  triggerIsolatedIframePrint,
} from './officialPdfExportService';
import {
  getContractBudgetComparisonTarget,
  isEstimateEmployerFinalApproved,
  isSummaryParentEstimate,
} from './contractEstimateService';

export { downloadOfficialReportPdf, triggerIsolatedIframePrint };

export type OfficialPrintOrientation = 'landscape' | 'portrait';
export type EstimateReportMode = 'FULL' | 'SUMMARY';
export type EstimateReportScope = 'ACTIVE_FILTERS' | 'ALL_PROJECT';
export type EstimateWorkflowFilter = 'ALL' | 'APPROVED_ONLY';

export interface EstimateReportConfig {
  mode: EstimateReportMode;
  orientation: OfficialPrintOrientation;
  scopeMode: EstimateReportScope;
  workflowFilter: EstimateWorkflowFilter;
  includeWorkflowColumn: boolean;
  includeCoefficientsTable: boolean;
  includeDigitalSignatures: boolean;
  activeFiltersSummary?: string;
}

export interface OfficialSignatoryBox {
  roleKey: string;
  roleHeader: string;
  orgTier: 'CONTRACTOR' | 'CONSULTANT' | 'EMPLOYER';
  name: string;
  title: string;
  orgName?: string;
  signature?: string;
  date?: string;
}

export interface EstimateReportRow {
  item: EstimateItem;
  code: string;
  chapterCode: string;
  priceListId: string;
  priceListTitle: string;
  resolvedType: ItemType;
  resolvedTypeLabel: string;
  quantity: number;
  unitPrice: number;
  effectiveMultiplier: number;
  rawAmount: number;
  coeffAmount: number;
  workflowLabel: string;
}

export interface EstimateChapterGroup {
  chapterCode: string;
  chapterTitle: string;
  chapterCoeff: number;
  rows: EstimateReportRow[];
  rawTotal: number;
  coeffTotal: number;
}

export interface EstimatePriceListGroup {
  priceListId: string;
  priceListTitle: string;
  chapters: EstimateChapterGroup[];
  rowCount: number;
  rawTotal: number;
  coeffTotal: number;
}

export interface EstimateChapterSummaryRow {
  priceListId: string;
  priceListTitle: string;
  chapterCode: string;
  chapterTitle: string;
  chapterCoeff: number;
  rowCount: number;
  rawTotal: number;
  coeffTotal: number;
  sharePercent: number;
}

export interface EstimateReportComputedData {
  rows: EstimateReportRow[];
  priceLists: EstimatePriceListGroup[];
  chapterSummary: EstimateChapterSummaryRow[];
  totalRowCount: number;
  totalRaw: number;
  totalWithCoeff: number;
  avgMultiplier: number;
  contractInitialBudget: number;
  contractCurrentCeiling: number;
  hasApprovedContractRevisions: boolean;
  budgetDiff: number;
  budgetMatchPercent: number;
  byType: {
    NORMAL: { count: number; raw: number; coeff: number; sharePercent: number };
    STARRED: { count: number; raw: number; coeff: number; sharePercent: number };
    INVOICE: { count: number; raw: number; coeff: number; sharePercent: number };
  };
  coefficientsBreakdown: {
    regional: number;
    overhead: number;
    contractor: number;
    equipment: number;
    others: number;
    generalCoefficients: { name: string; value: number }[];
    baseTotal: number;
    chapterCoefficients: { chapterCode: string; multiplier: number }[];
  };
  signatories: OfficialSignatoryBox[];
}

export const SYSTEM_REPORT_VERSION = 'v0.0.1';

export const escapeHtml = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const SAFE_REPORT_TAGS = new Set([
  'div',
  'span',
  'p',
  'br',
  'hr',
  'section',
  'article',
  'header',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'small',
  'sub',
  'sup',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'colgroup',
  'col',
  'caption',
  'img',
  'a',
]);

const FORBIDDEN_REPORT_TAGS = new Set([
  'script',
  'iframe',
  'object',
  'embed',
  'applet',
  'base',
  'link',
  'meta',
  'form',
  'input',
  'textarea',
  'select',
  'button',
  'style',
  'svg',
  'math',
  'template',
]);

const SAFE_REPORT_ATTRS = new Set([
  'class',
  'style',
  'dir',
  'colspan',
  'rowspan',
  'align',
  'valign',
  'title',
  'alt',
  'width',
  'height',
  'src',
  'href',
]);

/**
 * Sanitizes HTML fragments (especially legacy print templates or cloned DOM sections)
 * using an allowlist-based DOM walk before injecting into printable report documents.
 */
export const sanitizeReportHtml = (rawHtml: string): string => {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  if (typeof DOMParser === 'undefined') {
    return escapeHtml(rawHtml);
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${rawHtml}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';

  const walk = (node: Node) => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.COMMENT_NODE) {
        node.removeChild(child);
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      const tag = el.tagName.toLowerCase();

      if (FORBIDDEN_REPORT_TAGS.has(tag)) {
        node.removeChild(el);
        continue;
      }

      if (!SAFE_REPORT_TAGS.has(tag)) {
        // Unwrap unknown tags while keeping safe descendant text/elements
        walk(el);
        while (el.firstChild) {
          node.insertBefore(el.firstChild, el);
        }
        node.removeChild(el);
        continue;
      }

      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value || '';

        if (name.startsWith('on') || !SAFE_REPORT_ATTRS.has(name)) {
          el.removeAttribute(attr.name);
          continue;
        }

        if (name === 'style') {
          if (
            /expression\s*\(|javascript:|vbscript:|behavior\s*:|@import|url\s*\(/i.test(val)
          ) {
            el.removeAttribute(attr.name);
          }
          continue;
        }

        if (name === 'src') {
          const trimmed = val.trim();
          const isSafeImgSrc =
            tag === 'img' &&
            (/^https?:\/\//i.test(trimmed) ||
              trimmed.startsWith('/') ||
              /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(trimmed));
          if (!isSafeImgSrc) {
            el.removeAttribute(attr.name);
          }
          continue;
        }

        if (name === 'href') {
          const trimmed = val.trim();
          const isSafeHref =
            tag === 'a' &&
            (/^(https?:\/\/|mailto:|#|\/)/i.test(trimmed) &&
              !/^(javascript|vbscript|data):/i.test(trimmed));
          if (!isSafeHref) {
            el.removeAttribute(attr.name);
          }
        }
      }

      walk(el);
    }
  };

  walk(root);
  return root.innerHTML;
};

export const formatFaNumber = (num: number, decimals?: number): string => {
  const safe = Number.isFinite(num) ? num : 0;
  if (typeof decimals === 'number') {
    return safe.toLocaleString('fa-IR', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  return safe.toLocaleString('fa-IR');
};

export const formatFaCurrency = (num: number): string => {
  return Math.round(Number.isFinite(num) ? num : 0).toLocaleString('fa-IR');
};

export const resolveEstimateItemType = (
  item: Pick<EstimateItem, 'code' | 'itemCode' | 'itemType' | 'description' | 'independentCoefficient' | 'priceListId'>,
  findPriceListItem?: (code: string, priceListId?: string) => (Partial<PriceListItem> & { isStarred?: boolean; isInvoice?: boolean; type?: string; itemType?: string }) | null,
): ItemType => {
  const code = String(item.itemCode || item.code || '').trim();
  const expUpper = String(item.itemType || '').toUpperCase();
  if (expUpper === 'STARRED') return 'STARRED';
  if (expUpper === 'INVOICE' || expUpper === 'NEW') return 'INVOICE';

  if (code && (code.includes('*') || code.startsWith('*') || code.endsWith('*'))) {
    return 'STARRED';
  }

  const d = String(item.description || '').toLowerCase();
  if (
    d.includes('ستاره') ||
    d.includes('starred') ||
    d.includes('ستاره‌دار') ||
    d.includes('ستاره دار') ||
    d.includes('قیمت توافقی')
  ) {
    return 'STARRED';
  }
  if (
    d.includes('فاکتور') ||
    d.includes('invoice') ||
    d.includes('فاکتوری') ||
    d.includes('قیمت جدید') ||
    d.includes('خرید مستقیم')
  ) {
    return 'INVOICE';
  }

  if (item.independentCoefficient && item.independentCoefficient !== 1 && item.independentCoefficient > 0) {
    return 'STARRED';
  }

  if (findPriceListItem && code) {
    const plItem = findPriceListItem(code, item.priceListId);
    if (plItem) {
      if (plItem.isStarred || plItem.type === 'STARRED' || plItem.itemType === 'STARRED') return 'STARRED';
      if (plItem.isInvoice || plItem.type === 'INVOICE' || plItem.itemType === 'INVOICE') return 'INVOICE';
    }
  }

  return 'NORMAL';
};

export const getItemTypeFormalLabel = (itemType: ItemType): string => {
  if (itemType === 'STARRED') return 'ستاره‌دار (توافقی)';
  if (itemType === 'INVOICE') return 'فاکتوری / قیمت جدید';
  return 'عادی (پایه فهرست)';
};

export const isBreakdownContractProject = (project?: Project | null): boolean => {
  if (!project) return false;
  return (
    project.contractType === 'CBS' ||
    project.contractType === 'LUMP_SUM' ||
    project.contractType === 'COST_PLUS'
  );
};

export const getBreakdownContractTypeLabel = (project?: Project | null): string => {
  if (project?.contractType === 'LUMP_SUM') return 'قرارداد سرجمع (مقطوع)';
  if (project?.contractType === 'COST_PLUS') return 'قرارداد مدیریت پیمان';
  return 'قرارداد ساختار شکست (CBS)';
};

export interface BreakdownHierarchyInfo {
  rootId: string;
  rootCode: string;
  rootTitle: string;
  rootWeight: number;
  rootBudget: number;
  headingId: string;
  headingCode: string;
  headingTitle: string;
  headingWeight: number;
  headingBudget: number;
  nodeId?: string;
  nodeTitle?: string;
  nodeUnit?: string;
  nodeWeight: number;
  nodeBudget: number;
  nodeTargetQty: number;
  nodeUnitPrice: number;
  isNodePercentBased: boolean;
}

export interface BreakdownHierarchyResolver {
  hasCbsNodes: boolean;
  leafNodes: any[];
  resolveItem: (
    itemCode?: string,
    fallbackDesc?: string,
    wbsTitle?: string,
    cbsNodeId?: string,
  ) => BreakdownHierarchyInfo;
  isRowPercentBasis: (
    row: { cbsEntryBasis?: string; unit?: string; itemCode?: string },
    info?: BreakdownHierarchyInfo,
  ) => boolean;
  formatValue: (val: number, isPercent: boolean, unit?: string, withUnit?: boolean) => string;
}

const normalizeCbsLookupCode = (code?: string): string =>
  String(code || '')
    .trim()
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\s+/g, '')
    .toUpperCase();

export const buildBreakdownHierarchyResolver = (
  project: Project | undefined,
  selectedProjectId: string,
  cbsNodesProp?: any[],
): BreakdownHierarchyResolver => {
  let sourceNodes: any[] = Array.isArray(cbsNodesProp) ? cbsNodesProp : [];
  if (sourceNodes.length === 0 && typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem('hamyar_cbs_nodes');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) sourceNodes = parsed;
      }
    } catch {
      // ignore storage errors
    }
  }

  const projNodes = sourceNodes.filter(
    (n: any) =>
      n &&
      !n.isArchived &&
      (!selectedProjectId || !n.projectId || String(n.projectId) === String(selectedProjectId)),
  );

  const contractBudget = Number(project?.initialBudget || 0);
  const byId = new Map<string, any>();
  const byCode = new Map<string, any>();
  const parentIds = new Set<string>();

  projNodes.forEach((n: any) => {
    if (n.id) byId.set(String(n.id), n);
    const norm = normalizeCbsLookupCode(n.code);
    if (norm) byCode.set(norm, n);
    if (n.parentId) parentIds.add(String(n.parentId));
  });

  const leafNodes = projNodes.filter((n: any) => !parentIds.has(String(n.id)));

  const computeNodeBudget = (n: any): number => {
    if (!n) return 0;
    const explicit = Number(n.budget ?? n.totalPrice ?? 0);
    if (explicit > 0) return explicit;
    const q = Number(n.quantity ?? 0);
    const up = Number(n.unitPrice ?? 0);
    if (q > 0 && up > 0) return q * up;
    const w = Number(n.weightPercent ?? 0);
    if (w > 0 && contractBudget > 0) return (w / 100) * contractBudget;
    return 0;
  };

  const computeNodeWeight = (n: any, budgetVal?: number): number => {
    if (!n) return 0;
    const w = Number(n.weightPercent ?? 0);
    if (w > 0) return w;
    const b = budgetVal ?? computeNodeBudget(n);
    if (b > 0 && contractBudget > 0) return Number(((b / contractBudget) * 100).toFixed(4));
    return 0;
  };

  const isNodePercentUnit = (n: any): boolean => {
    if (!n) return true;
    const rawUnit = String(n.unit || '').trim();
    const rawQty = Number(n.quantity ?? 0);
    return (
      !rawUnit ||
      rawUnit === '---' ||
      rawUnit === 'درصد' ||
      rawUnit === '%' ||
      rawUnit === '٪' ||
      ((rawUnit === 'پروژه' ||
        rawUnit === 'مرحله' ||
        rawUnit === 'مقطوع' ||
        rawUnit === 'کلی' ||
        rawUnit === 'بسته' ||
        rawUnit === 'بسته کاری' ||
        rawUnit === 'مجموعه' ||
        rawUnit === 'پکیج' ||
        rawUnit === 'لوت') &&
        rawQty <= 1)
    );
  };

  const getChain = (node: any): any[] => {
    const chain: any[] = [];
    const seen = new Set<string>();
    let cur = node;
    while (cur && !seen.has(String(cur.id))) {
      seen.add(String(cur.id));
      chain.unshift(cur);
      cur = cur.parentId ? byId.get(String(cur.parentId)) : undefined;
    }
    return chain;
  };

  // Precompute rolled-up budgets & weights for ancestor nodes (roots & headings)
  const rolledBudget = new Map<string, number>();
  const rolledWeight = new Map<string, number>();
  leafNodes.forEach((leaf: any) => {
    const b = computeNodeBudget(leaf);
    const w = computeNodeWeight(leaf, b);
    const chain = getChain(leaf);
    chain.forEach((anc: any) => {
      const id = String(anc.id);
      rolledBudget.set(id, (rolledBudget.get(id) || 0) + b);
      rolledWeight.set(id, (rolledWeight.get(id) || 0) + w);
    });
  });

  const getAncestorBudget = (anc: any): number => {
    if (!anc) return 0;
    const rolled = rolledBudget.get(String(anc.id)) || 0;
    if (rolled > 0) return rolled;
    return computeNodeBudget(anc);
  };

  const getAncestorWeight = (anc: any): number => {
    if (!anc) return 0;
    const rolled = rolledWeight.get(String(anc.id)) || 0;
    if (rolled > 0) return Number(rolled.toFixed(4));
    return computeNodeWeight(anc, getAncestorBudget(anc));
  };

  const findNodeByCode = (itemCode?: string): any | undefined => {
    const norm = normalizeCbsLookupCode(itemCode);
    if (!norm) return undefined;
    if (byCode.has(norm)) return byCode.get(norm);
    if (byId.has(String(itemCode || '').trim())) return byId.get(String(itemCode || '').trim());
    // Prefix match for parent codes (e.g. "1.2.3" -> "1.2" -> "1")
    const parts = norm.split(/[.-/]+/).filter(Boolean);
    for (let len = parts.length - 1; len >= 1; len--) {
      const candidateDot = parts.slice(0, len).join('.');
      const candidateDash = parts.slice(0, len).join('-');
      if (byCode.has(candidateDot)) return byCode.get(candidateDot);
      if (byCode.has(candidateDash)) return byCode.get(candidateDash);
    }
    return undefined;
  };

  const resolveItem = (
    itemCode?: string,
    fallbackDesc?: string,
    wbsTitle?: string,
    cbsNodeId?: string,
  ): BreakdownHierarchyInfo => {
    const rawCode = String(itemCode || '').trim();
    const matched =
      (cbsNodeId && byId.get(String(cbsNodeId).trim())) ||
      findNodeByCode(rawCode);

    if (matched) {
      const chain = getChain(matched);
      const rootNode = chain[0] || matched;
      // Level-2 heading if tree has 3+ levels; direct parent (root) if 2 levels; self if 1 level
      const headingNode =
        chain.length >= 3
          ? chain[chain.length - 2]
          : chain.length === 2
            ? chain[0]
            : matched;

      const nodeBudget = computeNodeBudget(matched);
      const nodeWeight = computeNodeWeight(matched, nodeBudget);
      const pctBased = isNodePercentUnit(matched);
      const rawQty = Number(matched.quantity ?? 0);
      const nodeTargetQty = pctBased ? 100 : rawQty > 0 ? rawQty : 100;
      const nodeUnitPrice =
        Number(matched.unitPrice ?? 0) > 0 && !pctBased
          ? Number(matched.unitPrice)
          : nodeTargetQty > 0 && nodeBudget > 0
            ? nodeBudget / nodeTargetQty
            : 0;

      const rootCode = String(rootNode.code || '01').trim();
      const rootTitle = String(rootNode.title || `بخش کلان ${rootCode}`).trim();
      const headingCode = String(headingNode.code || rootCode).trim();
      const headingTitle = String(headingNode.title || `سرفصل ${headingCode}`).trim();

      return {
        rootId: `cbs_root_${String(rootNode.id || rootCode)}`,
        rootCode,
        rootTitle,
        rootWeight: getAncestorWeight(rootNode),
        rootBudget: getAncestorBudget(rootNode),
        headingId: `cbs_head_${String(headingNode.id || headingCode)}`,
        headingCode,
        headingTitle,
        headingWeight: getAncestorWeight(headingNode),
        headingBudget: getAncestorBudget(headingNode),
        nodeId: String(matched.id || ''),
        nodeTitle: String(matched.title || fallbackDesc || rawCode).trim(),
        nodeUnit: String(matched.unit || '').trim() || (pctBased ? 'درصد' : 'واحد'),
        nodeWeight,
        nodeBudget,
        nodeTargetQty,
        nodeUnitPrice,
        isNodePercentBased: pctBased,
      };
    }

    // Graceful fallback when CBS node isn't found in cbsNodes
    const segs = rawCode.split(/[.-/]+/).filter(Boolean);
    const rootCode = segs[0] || '01';
    const headingCode = segs.length >= 2 ? `${segs[0]}.${segs[1]}` : rootCode;
    const cleanWbs = String(wbsTitle || '').trim();
    const rootTitle = cleanWbs || `بخش کلان ${rootCode}`;
    const headingTitle = cleanWbs || `سرفصل ${headingCode}`;

    return {
      rootId: `cbs_root_${rootCode}`,
      rootCode,
      rootTitle,
      rootWeight: 0,
      rootBudget: 0,
      headingId: `cbs_head_${headingCode}`,
      headingCode,
      headingTitle,
      headingWeight: 0,
      headingBudget: 0,
      nodeTitle: String(fallbackDesc || rawCode || 'بسته کاری').trim(),
      nodeUnit: 'درصد',
      nodeWeight: 0,
      nodeBudget: 0,
      nodeTargetQty: 100,
      nodeUnitPrice: 0,
      isNodePercentBased: true,
    };
  };

  const isRowPercentBasis = (
    row: { cbsEntryBasis?: string; unit?: string; itemCode?: string },
    info?: BreakdownHierarchyInfo,
  ): boolean => {
    if (row.cbsEntryBasis === 'PERCENT') return true;
    if (row.cbsEntryBasis === 'QUANTITY') return false;
    const u = String(row.unit || '').trim();
    if (u === 'درصد' || u === '%' || u === '٪' || u === 'درصد پیشرفت') return true;
    if (u && u !== '---' && u !== 'مقطوع' && u !== 'پروژه' && u !== 'مرحله' && u !== 'بسته کاری') {
      return false;
    }
    if (info) return info.isNodePercentBased;
    return true;
  };

  const formatValue = (
    val: number,
    isPercent: boolean,
    unit?: string,
    withUnit = false,
  ): string => {
    const safe = Number.isFinite(val) ? val : 0;
    if (isPercent) {
      const decimals = Number.isInteger(Number(safe.toFixed(2))) ? 0 : 2;
      return `${formatFaNumber(safe, decimals)}٪`;
    }
    const base = formatFaNumber(Number(safe.toFixed(3)));
    if (withUnit && unit && unit !== '---') {
      return `${base} ${unit}`;
    }
    return base;
  };

  return {
    hasCbsNodes: projNodes.length > 0,
    leafNodes,
    resolveItem,
    isRowPercentBasis,
    formatValue,
  };
};

export const getPriceListDisplayTitle = (project: Project | undefined, plId?: string): string => {
  if (isBreakdownContractProject(project)) {
    return getBreakdownContractTypeLabel(project);
  }
  if (plId && plId !== 'default') {
    const found = project?.priceLists?.find((pl) => pl.id === plId || pl.title === plId);
    if (found) {
      return `${found.title}${found.year ? ` (${found.year})` : ''}`;
    }
  }
  if (project?.priceLists && project.priceLists.length > 0 && (!plId || plId === 'default')) {
    if (project.priceLists.length === 1) {
      const first = project.priceLists[0];
      return `${first.title}${first.year ? ` (${first.year})` : ''}`;
    }
    return 'فهرست‌بهای پیش‌فرض پروژه';
  }
  return 'فهرست‌بهای عمومی / پایه پیمان';
};

const SIGNATURE_ROLE_SLOTS: {
  roleKey: string;
  roleHeader: string;
  orgTier: 'CONTRACTOR' | 'CONSULTANT' | 'EMPLOYER';
  fallbackTitle: string;
}[] = [
  { roleKey: 'contractor_tech', roleHeader: 'کارشناس / تنظیم‌کننده', orgTier: 'CONTRACTOR', fallbackTitle: 'دفتر فنی پیمانکار' },
  { roleKey: 'contractor_head', roleHeader: 'سرپرست دفتر فنی', orgTier: 'CONTRACTOR', fallbackTitle: 'واحد فنی پیمانکار' },
  { roleKey: 'contractor_site', roleHeader: 'سرپرست کارگاه / مدیر پروژه', orgTier: 'CONTRACTOR', fallbackTitle: 'مدیریت پیمانکار' },
  { roleKey: 'consultant_tech', roleHeader: 'کارشناس / ناظر مقیم', orgTier: 'CONSULTANT', fallbackTitle: 'کارشناسی نظارت' },
  { roleKey: 'consultant_head', roleHeader: 'سرپرست واحد نظارت', orgTier: 'CONSULTANT', fallbackTitle: 'واحد نظارت مشاور' },
  { roleKey: 'consultant', roleHeader: 'مدیر طرح / سرپرست نظارت', orgTier: 'CONSULTANT', fallbackTitle: 'دستگاه نظارت و مشاور' },
  { roleKey: 'employer_tech', roleHeader: 'کارشناس رسیدگی', orgTier: 'EMPLOYER', fallbackTitle: 'کارشناسی کارفرما' },
  { roleKey: 'employer_head', roleHeader: 'رئیس واحد فنی / اجرایی', orgTier: 'EMPLOYER', fallbackTitle: 'سرپرستی کارفرما' },
  { roleKey: 'employer', roleHeader: 'نماینده مجاز / مدیر طرح', orgTier: 'EMPLOYER', fallbackTitle: 'دستگاه اجرایی و کارفرما' },
];

const buildFallbackSignatureSvg = (name?: string): string => {
  const safeName = (name || 'امضاء').trim();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 70" width="180" height="70">
    <path d="M 20,45 Q 50,15 80,40 T 130,35 Q 155,25 165,48 Q 135,58 95,54 Q 50,58 20,45 Z" fill="none" stroke="#1e3a8a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M 35,30 Q 65,10 95,28 Q 125,46 150,22" fill="none" stroke="#2563eb" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M 45,50 C 75,62 115,62 145,46" fill="none" stroke="#1d4ed8" stroke-width="1.8" stroke-linecap="round"/>
    <text x="90" y="65" font-family="Tahoma, Arial, sans-serif" font-size="11" font-weight="bold" fill="#1e3a8a" text-anchor="middle">${safeName}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};

const SENDING_WORKFLOW_ACTIONS = new Set<string>([
  'SUBMIT',
  'RESUBMIT',
  'REASSIGN',
  'APPROVE',
  'SEND_TO_CONSULTANT',
  'SEND_TO_EMPLOYER',
  'SEND_TO_CONTRACTOR',
  'RETURN_TO_CONTRACTOR',
  'RETURN_TO_CONSULTANT',
  'FINAL_APPROVE',
  'SIGN',
  'REPORT_SIGNATURE',
]);

const HANDOVER_WORKFLOW_ACTIONS = new Set<string>([
  ...Array.from(SENDING_WORKFLOW_ACTIONS),
  'REJECT',
]);

const normalizeActorNameForMatch = (s?: string): string =>
  String(s || '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim();

const isUserInIdList = (
  candidateIds?: string,
  user?: { id?: string; username?: string } | null,
): boolean => {
  if (!candidateIds || !user) return false;
  const list = String(candidateIds)
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  return (
    (Boolean(user.id) && list.includes(String(user.id))) ||
    (Boolean(user.username) && list.includes(String(user.username)))
  );
};

const isWorkflowEventByUser = (
  ev: Partial<WorkflowEvent>,
  user: { id?: string; username?: string; fullName?: string; orgId?: string },
): boolean => {
  if (
    ev.actorUserId &&
    (ev.actorUserId === user.id || (Boolean(user.username) && ev.actorUserId === user.username))
  ) {
    return true;
  }
  if (!ev.actorUserId && ev.actorName && user.fullName) {
    const evFirst = normalizeActorNameForMatch(String(ev.actorName).split('-')[0]);
    const uName = normalizeActorNameForMatch(user.fullName);
    if (evFirst && uName && evFirst === uName) {
      if (!ev.actorOrgId || !user.orgId || ev.actorOrgId === user.orgId) {
        return true;
      }
    }
  }
  return false;
};

/**
 * قانون قفل امضای فرستنده پس از ارسال به گیرنده:
 * وقتی سندی در هر یک از بخش‌های دفتر فنی به هر نحوی از سمت فرستنده به گیرنده ارسال شد،
 * امضای فرستنده قفل می‌شود (true) و فرستنده نمی‌تواند چک‌باکس امضای خود را غیرفعال کند،
 * مگر آنکه همان سند مجدداً از طرف یک کاربر دیگر به عنوان گیرنده برای او ارسال شود.
 */
export const isUserLockedAsSenderForDoc = (
  doc: any,
  user?: any,
  project?: Project,
): boolean => {
  const activeUser = user || SystemAdminService.getCurrentUser();
  if (!activeUser || !doc || typeof doc !== 'object') return false;

  const rawHistory: WorkflowEvent[] = Array.isArray(doc.workflowHistory)
    ? [...doc.workflowHistory]
    : [];

  // Also include any workflow notifications recorded in hamyar_notifications for this document ID
  const docId = String(doc.id || '');
  if (docId) {
    try {
      const rawNotifs = localStorage.getItem('hamyar_notifications');
      if (rawNotifs) {
        const parsedNotifs = JSON.parse(rawNotifs);
        if (Array.isArray(parsedNotifs)) {
          parsedNotifs.forEach((n: any) => {
            if (
              n &&
              n.type === 'WORKFLOW' &&
              String(n.recordId || '') === docId &&
              n.action &&
              HANDOVER_WORKFLOW_ACTIONS.has(String(n.action))
            ) {
              const nTs = Number(n.createdAt) || 0;
              const alreadyInHistory = rawHistory.some(
                (ev) =>
                  ev &&
                  String(ev.action || '') === String(n.action) &&
                  String(ev.actorUserId || '') === String(n.fromUserId || '') &&
                  Math.abs((Number(ev.timestamp) || 0) - nTs) < 60000,
              );
              if (!alreadyInHistory) {
                rawHistory.push({
                  id: n.id || `notif-${nTs}`,
                  timestamp: nTs,
                  action: n.action,
                  toStatus: doc.workflowStatus || doc.status || WorkflowStatus.IN_REVIEW,
                  actorUserId: n.fromUserId,
                  actorName: n.fromUserName || '',
                  assigneeUserId: n.toUserId,
                } as WorkflowEvent);
              }
            }
          });
        }
      }
    } catch {}
  }

  if (rawHistory.length === 0) return false;

  const sortedHistory = [...rawHistory].sort(
    (a, b) => (Number(a?.timestamp) || 0) - (Number(b?.timestamp) || 0),
  );

  const handoverEvents = sortedHistory.filter(
    (ev) => ev && HANDOVER_WORKFLOW_ACTIONS.has(String(ev.action || '')),
  );
  if (handoverEvents.length === 0) return false;

  // Find the last index where activeUser sent/forwarded the document to a receiver
  let lastUserSendIdx = -1;
  for (let i = 0; i < handoverEvents.length; i++) {
    const ev = handoverEvents[i];
    if (
      isWorkflowEventByUser(ev, activeUser) &&
      SENDING_WORKFLOW_ACTIONS.has(String(ev.action || ''))
    ) {
      // Ignore if the user exclusively assigned the document to themselves
      if (
        ev.assigneeUserId &&
        isUserInIdList(ev.assigneeUserId, activeUser) &&
        !String(ev.assigneeUserId).includes(',')
      ) {
        continue;
      }
      lastUserSendIdx = i;
    }
  }

  // User has never sent this document
  if (lastUserSendIdx === -1) return false;

  // If the user is the very last sender in handoverEvents, no other user has sent it back to them
  if (lastUserSendIdx === handoverEvents.length - 1) {
    return true;
  }

  // Otherwise, at least one other user performed a handover action AFTER activeUser sent it.
  // Check whether the document is currently sent back to activeUser as the receiver (گیرنده) by another user.
  const latestEv = handoverEvents[handoverEvents.length - 1];
  if (isWorkflowEventByUser(latestEv, activeUser)) {
    return true;
  }

  const latestAction = String(latestEv.action || '');
  if (latestAction === 'FINAL_APPROVE' || doc.isFinalFrozen) {
    return true;
  }

  // 1. Check explicit receiver assignment on latest event or document
  const targetAssignee = String(doc.assigneeId || latestEv.assigneeUserId || '').trim();
  if (targetAssignee) {
    if (isUserInIdList(targetAssignee, activeUser)) {
      // Sent back to activeUser as receiver by another user -> UNLOCKED
      return false;
    }
    // Sent to someone else -> still LOCKED for activeUser
    return true;
  }

  // 2. When no explicit individual assigneeId was set, check organization/role return routing
  const userProfile = HRService.getUserHRProfile(activeUser, project);
  const docTargetOrgId = String(doc.currentOrgId || doc.ownerOrgId || '');

  if (latestAction === 'RETURN_TO_CONTRACTOR' || latestAction === 'REJECT') {
    if (
      isUserInIdList(doc.createdById, activeUser) ||
      (activeUser.orgId === docTargetOrgId && userProfile.roleKey === 'contractor_tech')
    ) {
      return false;
    }
    return true;
  }

  if (latestAction === 'RETURN_TO_CONSULTANT' || latestAction === 'SEND_TO_CONSULTANT') {
    if (activeUser.orgId === docTargetOrgId && userProfile.orgType === OrganizationType.CONSULTANT) {
      return false;
    }
    return true;
  }

  if (latestAction === 'SEND_TO_EMPLOYER') {
    if (activeUser.orgId === docTargetOrgId && userProfile.orgType === OrganizationType.EMPLOYER) {
      return false;
    }
    return true;
  }

  if (latestAction === 'SEND_TO_CONTRACTOR') {
    if (activeUser.orgId === docTargetOrgId && userProfile.orgType === OrganizationType.CONTRACTOR) {
      return false;
    }
    return true;
  }

  if (latestAction === 'SUBMIT' || latestAction === 'RESUBMIT') {
    if (
      activeUser.orgId === docTargetOrgId &&
      (userProfile.roleKey === 'contractor_head' || userProfile.roleKey === 'contractor_site')
    ) {
      return false;
    }
    return true;
  }

  return true;
};

export const areDocsLockedForSender = (
  records: any[] | null | undefined,
  project?: Project,
  user?: any,
): boolean => {
  if (!Array.isArray(records) || records.length === 0) return false;
  const activeUser = user || SystemAdminService.getCurrentUser();
  if (!activeUser) return false;
  return records.some((doc) => isUserLockedAsSenderForDoc(doc, activeUser, project));
};

export const resolveAggregatedSignatories = (
  records: { workflowHistory?: WorkflowEvent[] }[],
  project?: Project,
  includeDigitalSignatures: boolean = true,
): OfficialSignatoryBox[] => {
  const currentUser = SystemAdminService.getCurrentUser();
  const effectiveInclude = Boolean(includeDigitalSignatures);

  // Gather all workflow events across records chronologically so committed sender signatures
  // remain preserved when the receiver (or any subsequent role) opens/prints a report.
  const allEvents: WorkflowEvent[] = [];
  if (Array.isArray(records)) {
    records.forEach((rec) => {
      if (rec && Array.isArray(rec.workflowHistory)) {
        rec.workflowHistory.forEach((ev) => {
          if (ev) allEvents.push(ev);
        });
      }
    });
  }
  allEvents.sort((a, b) => (Number(a?.timestamp) || 0) - (Number(b?.timestamp) || 0));

  const currentUserProfile = currentUser
    ? HRService.getUserHRProfile(currentUser, project)
    : null;
  const currentUserIdentity = currentUser ? resolveFullUserIdentity(currentUser) : null;
  const currentUserName =
    currentUserIdentity?.fullName ||
    currentUserProfile?.fullName ||
    currentUser?.fullName ||
    currentUser?.username ||
    '';
  const currentUserTitle =
    currentUserIdentity?.jobTitle ||
    currentUserProfile?.jobTitle ||
    currentUserProfile?.jobLevel ||
    currentUser?.jobTitle ||
    currentUser?.jobLevel ||
    '';
  const currentUserOrgName =
    currentUserIdentity?.orgName ||
    currentUserProfile?.organization?.name ||
    '';
  const currentUserSig =
    currentUserProfile?.signature ||
    (currentUser ? HRService.getUserSignature(currentUser) : undefined) ||
    (currentUserName ? buildFallbackSignatureSvg(currentUserName) : undefined);
  const nowPersianDate = formatSignatureDate();

  return SIGNATURE_ROLE_SLOTS.map((slot) => {
    // 1. Committed signature recorded in document workflowHistory (always preserved for senders/signers)
    let matchedEv: WorkflowEvent | undefined;
    for (let i = allEvents.length - 1; i >= 0; i--) {
      const ev = allEvents[i];
      if (!ev || !ev.signature) continue;
      if (HRService.matchWorkflowEventToRole(ev, slot.roleKey, project)) {
        matchedEv = ev;
        break;
      }
    }

    if (matchedEv && matchedEv.signature) {
      const evProfile = HRService.getUserHRProfile(
        {
          id: matchedEv.actorUserId,
          username: matchedEv.actorName,
          fullName: matchedEv.actorName,
          actorName: matchedEv.actorName,
          actorTitle: matchedEv.actorTitle,
          actorOrgId: matchedEv.actorOrgId,
          actorOrgType: matchedEv.actorOrgType,
          roleKey: matchedEv.roleKey,
        },
        project,
      );
      const evIdentity = resolveFullUserIdentity(matchedEv.actorUserId || undefined, {
        name: evProfile.fullName || matchedEv.actorName,
        title: evProfile.jobTitle || matchedEv.actorTitle || evProfile.jobLevel,
        orgId: evProfile.orgId || matchedEv.actorOrgId,
        orgName: evProfile.organization?.name || matchedEv.actorOrgName,
        orgType: evProfile.orgType || matchedEv.actorOrgType,
      });
      return {
        roleKey: slot.roleKey,
        roleHeader: slot.roleHeader,
        orgTier: slot.orgTier,
        name: evIdentity.fullName || evProfile.fullName || matchedEv.actorName || slot.fallbackTitle,
        title:
          evIdentity.jobTitle ||
          evProfile.jobTitle ||
          matchedEv.actorTitle ||
          evProfile.jobLevel ||
          slot.fallbackTitle,
        orgName: evIdentity.orgName || evProfile.organization?.name || matchedEv.actorOrgName || '',
        signature: matchedEv.signature,
        date: formatSignatureDate(matchedEv.signatureDate || matchedEv.timestamp),
      };
    }

    // 2. Logged-in user's preview/auto signature in their exact Organization + Role box
    if (effectiveInclude && currentUserProfile && currentUserProfile.roleKey === slot.roleKey) {
      return {
        roleKey: slot.roleKey,
        roleHeader: slot.roleHeader,
        orgTier: slot.orgTier,
        name: currentUserName,
        title: currentUserTitle || slot.fallbackTitle,
        orgName: currentUserOrgName,
        signature: currentUserSig,
        date: nowPersianDate,
      };
    }

    return {
      roleKey: slot.roleKey,
      roleHeader: slot.roleHeader,
      orgTier: slot.orgTier,
      name: '',
      title: slot.fallbackTitle,
      orgName: '',
    };
  });
};

export interface ComputeEstimateReportParams {
  estimates: EstimateItem[];
  project: Project | undefined;
  selectedProjectId: string;
  config: EstimateReportConfig;
  checkItemVisibility: (item: any, type: 'minute' | 'statement' | 'metre' | 'estimate') => boolean;
  getMultipliers: (
    itemCode: string,
    itemType?: ItemType,
    independentCoef?: number,
  ) => {
    total: number;
    base?: number;
    chapterCoeff?: number;
    chapterCode?: string;
    regional?: number;
    overhead?: number;
    contractor?: number;
    equipment?: number;
    others?: number;
  };
  extractChapterFromRowCode: (itemCode?: string) => string;
  findPriceListItem?: (code: string, priceListId?: string) => any;
  activeFilters?: {
    discipline?: string;
    chapter?: string;
    itemType?: string;
    workflowStatus?: string;
    searchTerm?: string;
  };
}

export const isEstimateApprovedFinal = (item: EstimateItem): boolean => {
  return isEstimateEmployerFinalApproved(item);
};

export const computeEstimateReportData = ({
  estimates,
  project,
  selectedProjectId,
  config,
  checkItemVisibility,
  getMultipliers,
  extractChapterFromRowCode,
  findPriceListItem,
  activeFilters,
}: ComputeEstimateReportParams): EstimateReportComputedData => {
  const allProjectEstimates = estimates.filter(
    (item) => item.projectId === selectedProjectId && !(item as any).isArchived,
  );

  const filteredItems = allProjectEstimates.filter((item) => {
    if (isSummaryParentEstimate(item, allProjectEstimates)) return false;
    if (!checkItemVisibility(item, 'estimate')) return false;

    if (config.workflowFilter === 'APPROVED_ONLY' && !isEstimateApprovedFinal(item)) {
      return false;
    }

    if (config.scopeMode === 'ACTIVE_FILTERS' && activeFilters) {
      if (activeFilters.discipline && activeFilters.discipline !== 'ALL') {
        const itemDisc =
          item.discipline ||
          (item.description?.includes('مکانیک') || item.priceListId?.includes('mech')
            ? 'MECHANICAL'
            : item.description?.includes('برق') || item.priceListId?.includes('elec')
              ? 'ELECTRICAL'
              : item.description?.includes('راه') || item.priceListId?.includes('road')
                ? 'ROAD'
                : 'CIVIL');
        if (itemDisc !== activeFilters.discipline) return false;
      }

      if (activeFilters.chapter && activeFilters.chapter !== 'ALL') {
        const ch = extractChapterFromRowCode(item.itemCode || item.code) || '00';
        if (ch !== activeFilters.chapter) return false;
      }

      if (activeFilters.itemType && activeFilters.itemType !== 'ALL') {
        const rType = resolveEstimateItemType(item, findPriceListItem);
        if (rType !== activeFilters.itemType) return false;
      }

      if (activeFilters.workflowStatus && activeFilters.workflowStatus !== 'ALL') {
        const isFinalApproved = isEstimateApprovedFinal(item);
        const wfStatus = WorkflowService.getStatus(item as any);
        const isDraftOrRej =
          !isFinalApproved &&
          (wfStatus === WorkflowStatus.DRAFT || wfStatus === WorkflowStatus.REJECTED);
        if (activeFilters.workflowStatus === 'APPROVED' && !isFinalApproved) return false;
        if (activeFilters.workflowStatus === 'DRAFT' && !isDraftOrRej) return false;
        if (activeFilters.workflowStatus === 'IN_REVIEW' && (isFinalApproved || isDraftOrRej))
          return false;
      }

      if (activeFilters.searchTerm && activeFilters.searchTerm.trim() !== '') {
        const term = activeFilters.searchTerm.trim().toLowerCase();
        if (!JSON.stringify(item).toLowerCase().includes(term)) return false;
      }
    }

    return true;
  });

  const sortedItems = [...filteredItems].sort((a, b) => {
    const plA = String(a.priceListId || 'default');
    const plB = String(b.priceListId || 'default');
    if (plA !== plB) return plA.localeCompare(plB);
    const codeA = String(a.itemCode || a.code || '');
    const codeB = String(b.itemCode || b.code || '');
    return codeA.localeCompare(codeB, undefined, { numeric: true });
  });

  let totalRaw = 0;
  let totalWithCoeff = 0;

  const byTypeCounts = {
    NORMAL: { count: 0, raw: 0, coeff: 0 },
    STARRED: { count: 0, raw: 0, coeff: 0 },
    INVOICE: { count: 0, raw: 0, coeff: 0 },
  };

  const plMap = new Map<
    string,
    {
      priceListId: string;
      priceListTitle: string;
      chaptersMap: Map<string, EstimateChapterGroup>;
      rowCount: number;
      rawTotal: number;
      coeffTotal: number;
    }
  >();

  const rows: EstimateReportRow[] = [];

  sortedItems.forEach((item) => {
    const code = String(item.itemCode || item.code || '---').trim();
    const resolvedType = resolveEstimateItemType(item, findPriceListItem);
    const multObj = getMultipliers(code, resolvedType, item.independentCoefficient);
    const qty = Number(item.quantity) || 0;
    const unitPrice = Number(item.unitPrice) || 0;
    const rawAmount = qty * unitPrice;
    const coeffAmount = rawAmount * multObj.total;
    const chapterCode = extractChapterFromRowCode(code) || '00';
    const plId = item.priceListId || 'default';
    const plTitle = getPriceListDisplayTitle(project, plId);

    totalRaw += rawAmount;
    totalWithCoeff += coeffAmount;

    byTypeCounts[resolvedType].count += 1;
    byTypeCounts[resolvedType].raw += rawAmount;
    byTypeCounts[resolvedType].coeff += coeffAmount;

    const row: EstimateReportRow = {
      item,
      code,
      chapterCode,
      priceListId: plId,
      priceListTitle: plTitle,
      resolvedType,
      resolvedTypeLabel: getItemTypeFormalLabel(resolvedType),
      quantity: qty,
      unitPrice,
      effectiveMultiplier: multObj.total,
      rawAmount,
      coeffAmount,
      workflowLabel: WorkflowService.getStatusLabel(item as any) || 'ثبت‌شده',
    };
    rows.push(row);

    if (!plMap.has(plId)) {
      plMap.set(plId, {
        priceListId: plId,
        priceListTitle: plTitle,
        chaptersMap: new Map(),
        rowCount: 0,
        rawTotal: 0,
        coeffTotal: 0,
      });
    }
    const plEntry = plMap.get(plId)!;
    plEntry.rowCount += 1;
    plEntry.rawTotal += rawAmount;
    plEntry.coeffTotal += coeffAmount;

    if (!plEntry.chaptersMap.has(chapterCode)) {
      plEntry.chaptersMap.set(chapterCode, {
        chapterCode,
        chapterTitle: chapterCode === '00' ? 'اقلام عمومی / بدون فصل' : `فصل ${chapterCode}`,
        chapterCoeff: multObj.chapterCoeff || 1,
        rows: [],
        rawTotal: 0,
        coeffTotal: 0,
      });
    }
    const chEntry = plEntry.chaptersMap.get(chapterCode)!;
    chEntry.rows.push(row);
    chEntry.rawTotal += rawAmount;
    chEntry.coeffTotal += coeffAmount;
  });

  const priceLists: EstimatePriceListGroup[] = Array.from(plMap.values()).map((pl) => ({
    priceListId: pl.priceListId,
    priceListTitle: pl.priceListTitle,
    rowCount: pl.rowCount,
    rawTotal: pl.rawTotal,
    coeffTotal: pl.coeffTotal,
    chapters: Array.from(pl.chaptersMap.values()).sort((a, b) =>
      a.chapterCode.localeCompare(b.chapterCode, undefined, { numeric: true }),
    ),
  }));

  const denomForShare = totalWithCoeff > 0 ? totalWithCoeff : 1;
  const chapterSummary: EstimateChapterSummaryRow[] = [];
  priceLists.forEach((pl) => {
    pl.chapters.forEach((ch) => {
      chapterSummary.push({
        priceListId: pl.priceListId,
        priceListTitle: pl.priceListTitle,
        chapterCode: ch.chapterCode,
        chapterTitle: ch.chapterTitle,
        chapterCoeff: ch.chapterCoeff,
        rowCount: ch.rows.length,
        rawTotal: ch.rawTotal,
        coeffTotal: ch.coeffTotal,
        sharePercent: (ch.coeffTotal / denomForShare) * 100,
      });
    });
  });

  const budgetTarget = getContractBudgetComparisonTarget(project);
  const contractInitialBudget = budgetTarget.initialBudget;
  const contractCurrentCeiling = budgetTarget.currentCeiling;
  const hasApprovedContractRevisions = budgetTarget.hasApprovedRevisions;
  const comparisonBudget = contractCurrentCeiling > 0 ? contractCurrentCeiling : contractInitialBudget;
  const budgetDiff = totalWithCoeff - comparisonBudget;
  const budgetMatchPercent = comparisonBudget > 0 ? (totalWithCoeff / comparisonBudget) * 100 : 100;
  const avgMultiplier = totalRaw > 0 ? totalWithCoeff / totalRaw : 1;

  const c = project?.coefficients;
  const regional = Number(c?.regional || 1);
  const overhead = Number(c?.overhead || 1);
  const contractor = Number(c?.contractor || 1);
  const equipment = Number(c?.equipment || 1);
  const others = Number(c?.others || 1);
  const generalCoefficients = (c?.generalCoefficients || []).map((gc) => ({
    name: gc.name,
    value: Number(gc.value || 1),
  }));
  let baseTotal = regional * overhead * contractor * equipment * others;
  generalCoefficients.forEach((gc) => {
    baseTotal *= gc.value || 1;
  });
  const chapterCoefficients = (c?.chapterCoefficients || []).map((cc) => ({
    chapterCode: cc.chapterCode,
    multiplier: Number(cc.multiplier || 1),
  }));

  const signatories = resolveAggregatedSignatories(
    filteredItems,
    project,
    config.includeDigitalSignatures,
  );

  return {
    rows,
    priceLists,
    chapterSummary,
    totalRowCount: rows.length,
    totalRaw,
    totalWithCoeff,
    avgMultiplier,
    contractInitialBudget,
    contractCurrentCeiling,
    hasApprovedContractRevisions,
    budgetDiff,
    budgetMatchPercent,
    byType: {
      NORMAL: {
        ...byTypeCounts.NORMAL,
        sharePercent: (byTypeCounts.NORMAL.coeff / denomForShare) * 100,
      },
      STARRED: {
        ...byTypeCounts.STARRED,
        sharePercent: (byTypeCounts.STARRED.coeff / denomForShare) * 100,
      },
      INVOICE: {
        ...byTypeCounts.INVOICE,
        sharePercent: (byTypeCounts.INVOICE.coeff / denomForShare) * 100,
      },
    },
    coefficientsBreakdown: {
      regional,
      overhead,
      contractor,
      equipment,
      others,
      generalCoefficients,
      baseTotal,
      chapterCoefficients,
    },
    signatories,
  };
};

const sanitizeSafeImageSrc = (raw?: string): string => {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^data:image\/(?:png|jpeg|jpg|gif|webp|bmp|x-icon);base64,[A-Za-z0-9+/=]+$/i.test(s)) {
    return s;
  }
  if (/^(\/(?!\/)|https?:\/\/)/i.test(s) && !/["'<>`\\\s]/.test(s)) {
    return escapeHtml(s);
  }
  return '';
};

const sanitizeCssString = (raw?: string): string =>
  String(raw || '').replace(/["\\;\n\r{}<>]/g, '').trim();

export const renderFormalSignaturesMatrix = (
  signatories: OfficialSignatoryBox[],
  project?: Project,
): string => {
  const effectiveSignatories =
    Array.isArray(signatories) && signatories.length > 0
      ? signatories
      : resolveAggregatedSignatories([], project, true);

  const ensureTierSlots = (tier: 'CONTRACTOR' | 'CONSULTANT' | 'EMPLOYER'): OfficialSignatoryBox[] => {
    const tierSlots = SIGNATURE_ROLE_SLOTS.filter((s) => s.orgTier === tier);
    return tierSlots.map((slot) => {
      const found = effectiveSignatories.find((s) => s.roleKey === slot.roleKey);
      if (found) return found;
      return {
        roleKey: slot.roleKey,
        roleHeader: slot.roleHeader,
        orgTier: slot.orgTier,
        name: '',
        title: slot.fallbackTitle,
        orgName: '',
      };
    });
  };

  const contractorSigs = ensureTierSlots('CONTRACTOR');
  const consultantSigs = ensureTierSlots('CONSULTANT');
  const employerSigs = ensureTierSlots('EMPLOYER');

  const currentUser = SystemAdminService.getCurrentUser();
  const currentUserProfile = currentUser
    ? HRService.getUserHRProfile(currentUser, project)
    : null;
  const orgs = SystemAdminService.getOrganizations();

  const contractorOrgName =
    (currentUserProfile?.orgType === 'CONTRACTOR' && currentUserProfile.organization?.name) ||
    project?.contractorName ||
    orgs.find((o) => o.type === 'CONTRACTOR')?.name ||
    'سازمان پیمانکار';
  const consultantOrgName =
    (currentUserProfile?.orgType === 'CONSULTANT' && currentUserProfile.organization?.name) ||
    project?.consultantName ||
    orgs.find((o) => o.type === 'CONSULTANT')?.name ||
    'دستگاه نظارت';
  const employerOrgName =
    (currentUserProfile?.orgType === 'EMPLOYER' && currentUserProfile.organization?.name) ||
    project?.employerName ||
    orgs.find((o) => o.type === 'EMPLOYER')?.name ||
    'دستگاه اجرایی';

  const renderTierColumn = (
    tierTitle: string,
    orgName: string,
    items: OfficialSignatoryBox[],
  ) => `
    <div class="sig-tier-card">
      <div class="sig-tier-head">
        <span>${escapeHtml(tierTitle)}: ${escapeHtml(orgName)}</span>
      </div>
      <div class="sig-boxes-row">
        ${items
          .map(
            (sig) => {
              const resolvedCompany = (sig.orgName || orgName || '').trim();
              const showSeparateOrg =
                Boolean(sig.name && resolvedCompany) &&
                resolvedCompany !== (orgName || '').trim();
              return `
          <div class="sig-cell ${sig.signature ? 'sig-cell-signed' : ''}">
            <div class="sig-role" title="${escapeHtml(sig.roleHeader)}">${escapeHtml(sig.roleHeader)}</div>
            ${sig.name ? `<div class="sig-person" title="${escapeHtml(sig.name)}">${escapeHtml(sig.name)}</div>` : ''}
            ${sig.name && sig.title ? `<div class="sig-title" title="${escapeHtml(sig.title)}">${escapeHtml(sig.title)}</div>` : ''}
            ${showSeparateOrg ? `<div class="sig-org" title="${escapeHtml(resolvedCompany)}">${escapeHtml(resolvedCompany)}</div>` : ''}
            <div class="sig-stamp-area">
              ${
                sanitizeSafeImageSrc(sig.signature)
                  ? `<img src="${sanitizeSafeImageSrc(sig.signature)}" alt="امضای الکترونیکی" class="sig-img" />`
                  : `<span class="sig-placeholder">محل مهر و امضاء</span>`
              }
            </div>
            <div class="sig-meta">
              ${sig.signature ? `تاریخ: ${escapeHtml(sig.date || formatSignatureDate())}` : 'نام / سمت / امضاء / تاریخ'}
            </div>
          </div>
        `;
            },
          )
          .join('')}
      </div>
    </div>
  `;

  return `
    <section class="keep-together sig-section">
      <div class="section-bar">کادر تایید، رسیدگی و امضاهای رسمی طرفین پیمان</div>
      <div class="sig-grid">
        ${renderTierColumn('پیمانکار', contractorOrgName, contractorSigs)}
        ${renderTierColumn('مشاور / دستگاه نظارت', consultantOrgName, consultantSigs)}
        ${renderTierColumn('کارفرما / دستگاه اجرایی', employerOrgName, employerSigs)}
      </div>
    </section>
  `;
};

export interface OfficialEstimateReportParts {
  title: string;
  docCode: string;
  standaloneHtml: string;
  printableHtml: string;
  portalCss: string;
  bodyHtml: string;
}

export const buildOfficialReportCssRules = (
  orientation: OfficialPrintOrientation,
  docCode: string,
  prefix: string,
): string => {
  const isPortrait = orientation === 'portrait';
  return `
  @page {
    size: A4 ${orientation};
    margin: 10mm 10mm 12mm 10mm;
    @bottom-left {
      content: "صفحه " counter(page) " از " counter(pages);
      font-family: 'Vazirmatn', Tahoma, sans-serif;
      font-size: 7.5pt;
      color: #334155;
    }
    @bottom-right {
      content: "سامانه جامع مدیریت و کنترل پروژه همیار | نسخه ${SYSTEM_REPORT_VERSION} | کد مدرک: ${sanitizeCssString(docCode)}";
      font-family: 'Vazirmatn', Tahoma, sans-serif;
      font-size: 7.2pt;
      color: #475569;
    }
  }

  ${prefix ? `${prefix}, ${prefix} *` : '*'} {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }

  ${prefix || 'html, body'} {
    margin: 0;
    padding: 0;
    background: #ffffff;
    color: #0f172a;
    font-family: 'Vazirmatn', Tahoma, sans-serif;
    font-size: ${isPortrait ? '8.4pt' : '8.8pt'};
    line-height: 1.32;
    direction: rtl;
  }

  ${prefix} .sheet-container {
    width: 100%;
    max-width: 100%;
    padding: 10px 14px;
    margin: 0 auto;
    box-sizing: border-box;
  }

  @media print {
    ${prefix} .sheet-container {
      padding: 4mm 6mm !important;
      width: 100% !important;
      max-width: 100% !important;
      margin: 0 auto !important;
      box-sizing: border-box !important;
    }
    ${prefix} .official-page-thead > tr > .official-page-shell-cell {
      padding-top: 2.5mm !important;
    }
    ${prefix} .official-page-tfoot > tr > .official-page-shell-cell {
      padding-bottom: 2.5mm !important;
    }
  }

  ${prefix} .report-body-flow {
    display: block;
    width: 100%;
    max-width: 100%;
  }

  ${prefix} .official-page-shell-table {
    width: 100%;
    max-width: 100%;
    border-collapse: collapse;
    border: none !important;
    margin: 0;
    padding: 0;
    table-layout: fixed;
  }

  ${prefix} .official-page-thead {
    display: table-header-group;
  }

  ${prefix} .official-page-tbody {
    display: table-row-group;
  }

  ${prefix} .official-page-tfoot {
    display: table-footer-group;
  }

  ${prefix} .official-page-shell-cell {
    border: none !important;
    padding: 0 !important;
    vertical-align: top;
    background: transparent !important;
  }

  ${prefix} .official-page-thead > tr > .official-page-shell-cell {
    padding-bottom: 2px !important;
  }

  ${prefix} .official-page-tfoot > tr > .official-page-shell-cell {
    padding-top: 2px !important;
  }

  ${prefix} .running-header {
    display: none !important;
  }

  ${prefix} .doc-header-table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    border: 1.5px solid #0f172a;
    margin-bottom: 2px;
  }

  ${prefix} .doc-header-table td {
    border: 1px solid #0f172a;
    padding: 3px 6px;
    text-align: center;
    vertical-align: middle !important;
    overflow-wrap: break-word;
  }

  ${prefix} .brand-cell {
    width: 27%;
    text-align: center;
    background: #f8fafc;
  }

  ${prefix} .logos-row {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    margin-bottom: 2px;
  }

  ${prefix} .org-logo {
    height: 24px;
    max-width: 60px;
    object-fit: contain;
  }

  ${prefix} .system-name {
    font-size: 7.8pt;
    font-weight: 800;
    color: #0f172a;
    line-height: 1.2;
  }

  ${prefix} .title-cell {
    width: 45%;
    text-align: center;
  }

  ${prefix} .doc-main-title {
    font-family: 'Vazirmatn', Tahoma, sans-serif !important;
    font-size: ${isPortrait ? '10pt' : '10.8pt'} !important;
    font-weight: 800 !important;
    color: #0f172a !important;
    margin: 0 0 1px 0 !important;
    line-height: 1.25 !important;
    text-align: center !important;
  }

  ${prefix} .doc-sub-title {
    font-size: 7.6pt;
    color: #334155;
    font-weight: 600;
    line-height: 1.22;
    text-align: center !important;
  }

  ${prefix} .meta-cell {
    width: 28%;
    padding: 0 !important;
  }

  ${prefix} .meta-inner-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 7pt;
  }

  ${prefix} .meta-inner-table td {
    border: none;
    border-bottom: 1px solid #cbd5e1;
    padding: 2px 5px;
    line-height: 1.2;
    text-align: center !important;
    vertical-align: middle !important;
  }

  ${prefix} .meta-inner-table tr:last-child td {
    border-bottom: none;
  }

  ${prefix} .meta-lbl {
    color: #475569;
    font-weight: 600;
    width: 42%;
    background: #f8fafc;
    border-left: 1px solid #cbd5e1 !important;
    text-align: center !important;
    vertical-align: middle !important;
  }

  ${prefix} .meta-val {
    color: #0f172a;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    text-align: center !important;
    vertical-align: middle !important;
  }

  ${prefix} .project-spec-table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    margin-bottom: 2px;
    font-size: ${isPortrait ? '7.3pt' : '7.7pt'};
    border: 1px solid #334155;
  }

  ${prefix} .project-spec-table td {
    border: 1px solid #cbd5e1;
    padding: 2.5px 6px;
    line-height: 1.24;
    text-align: center !important;
    vertical-align: middle !important;
    overflow-wrap: break-word;
  }

  ${prefix} .spec-lbl {
    background: #f1f5f9;
    color: #334155;
    font-weight: 700;
    width: 15%;
    white-space: nowrap;
    text-align: center !important;
    vertical-align: middle !important;
  }

  ${prefix} .spec-val {
    color: #0f172a;
    font-weight: 600;
    width: 35%;
    text-align: center !important;
    vertical-align: middle !important;
  }

  ${prefix} .block-gap {
    margin-top: 2px;
  }

  ${prefix} .section-bar {
    background: #0f172a;
    color: #ffffff;
    font-size: 7.9pt;
    font-weight: 700;
    padding: 3px 7px;
    border: 1px solid #0f172a;
    margin-bottom: 0;
    line-height: 1.25;
  }

  ${prefix} .sub-note-bar {
    background: #f8fafc;
    border: 1px solid #94a3b8;
    border-top: none;
    padding: 2.5px 7px;
    font-size: 7.3pt;
    color: #1e293b;
    line-height: 1.25;
    text-align: center;
  }

  ${prefix} .formal-table,
  ${prefix} .data-table {
    width: 100%;
    max-width: 100%;
    border-collapse: collapse;
    border: 1px solid #334155;
    font-size: ${isPortrait ? '7.2pt' : '7.6pt'};
    margin-bottom: 1.5px;
  }

  ${prefix} .formal-table thead,
  ${prefix} .data-table thead {
    display: table-header-group;
  }

  ${prefix} .formal-table tfoot.subtotal-footer,
  ${prefix} .data-table tfoot.subtotal-footer {
    display: table-row-group;
  }

  ${prefix} .formal-table tr,
  ${prefix} .data-table tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }

  ${prefix} .formal-table th,
  ${prefix} .data-table th {
    background: #e2e8f0 !important;
    background-color: #e2e8f0 !important;
    color: #0f172a !important;
    font-family: 'Vazirmatn', Tahoma, sans-serif !important;
    font-size: ${isPortrait ? '7.2pt' : '7.6pt'} !important;
    font-weight: 800 !important;
    padding: ${isPortrait ? '2.5px 3.5px' : '3px 4px'} !important;
    border: 1px solid #64748b !important;
    text-align: center !important;
    vertical-align: middle !important;
    line-height: 1.22;
    overflow-wrap: break-word;
  }

  ${prefix} .formal-table td,
  ${prefix} .data-table td {
    padding: ${isPortrait ? '2.5px 3.5px' : '3px 4px'} !important;
    border: 1px solid #94a3b8 !important;
    text-align: center !important;
    vertical-align: middle !important;
    color: #0f172a !important;
    font-family: 'Vazirmatn', Tahoma, sans-serif !important;
    font-size: ${isPortrait ? '7.2pt' : '7.6pt'} !important;
    line-height: 1.25;
    overflow-wrap: break-word;
  }

  ${prefix} .compact-table th,
  ${prefix} .compact-table td {
    padding: 2.5px 4px;
  }

  ${prefix} .center-cells td {
    text-align: center !important;
  }

  ${prefix} .num-cell {
    text-align: center !important;
    vertical-align: middle !important;
    font-variant-numeric: tabular-nums;
    direction: ltr;
    white-space: nowrap;
  }

  ${prefix} .num-inline {
    font-variant-numeric: tabular-nums;
    direction: ltr;
    display: inline-block;
  }

  ${prefix} .mono-code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-weight: 700;
    font-size: ${isPortrait ? '7.3pt' : '7.7pt'};
  }

  ${prefix} .center-cell {
    text-align: center !important;
    vertical-align: middle !important;
  }

  ${prefix} .desc-cell {
    text-align: center !important;
    vertical-align: middle !important;
    line-height: 1.28;
    font-weight: 500;
  }

  ${prefix} .row-subnote {
    margin-top: 1px;
    font-size: 6.7pt;
    color: #475569;
    font-weight: 600;
  }

  ${prefix} .strong {
    font-weight: 700;
  }

  ${prefix} .highlight-col {
    background: #f1f5f9 !important;
  }

  ${prefix} .type-tag {
    display: inline-block;
    font-size: 6.8pt;
    font-weight: 700;
    padding: 0.5px 3.5px;
    border: 1px solid #cbd5e1;
    background: #f8fafc;
    color: #0f172a;
    white-space: nowrap;
  }

  ${prefix} .type-starred {
    background: #fefce8;
    border-color: #ca8a04;
    color: #713f12;
  }

  ${prefix} .type-invoice {
    background: #eef2ff;
    border-color: #6366f1;
    color: #312e81;
  }

  ${prefix} .type-deduction {
    background: #fef2f2;
    border-color: #dc2626;
    color: #991b1b;
  }

  ${prefix} .deduction-row td {
    background: #fff8f8;
  }

  ${prefix} .resolution-box {
    border: 1px solid #334155;
    border-top: none;
    background: #ffffff;
    padding: 4px 7px;
    font-size: 7.7pt;
    line-height: 1.38;
    color: #0f172a;
    white-space: pre-line;
  }

  ${prefix} .tinted-special-row {
    background: #fafafa;
  }

  ${prefix} .status-text {
    font-size: 6.8pt;
    color: #334155;
    font-weight: 600;
  }

  ${prefix} .pricelist-block {
    margin-top: 5px;
  }

  ${prefix} .pricelist-banner {
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: #f1f5f9;
    border: 1px solid #334155;
    border-bottom: none;
    padding: 3px 7px;
    font-size: 7.7pt;
    font-weight: 800;
    color: #0f172a;
  }

  ${prefix} .chapter-divider-row td {
    background: #f8fafc;
    border-top: 1.5px solid #334155 !important;
    border-bottom: 1px solid #64748b !important;
    padding: 2.5px 6px !important;
    font-weight: 800;
    font-size: 7.4pt;
    color: #0f172a;
  }

  ${prefix} .chapter-divider-flex {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  ${prefix} .chapter-subtotal-row td {
    background: #f1f5f9;
    font-weight: 800;
    font-size: 7.4pt;
    border-top: 1.2px solid #475569 !important;
    color: #0f172a;
  }

  ${prefix} .grand-row td {
    background: #e2e8f0;
    font-weight: 800;
    font-size: 7.8pt;
    border-top: 1.6px solid #0f172a !important;
    color: #0f172a;
    padding: 3.5px 5px;
  }

  ${prefix} .final-grand-table {
    border: 1.6px solid #0f172a;
  }

  ${prefix} .final-grand-row td {
    background: #f1f5f9;
    padding: 4px 8px;
    font-size: 8.2pt;
    border-color: #0f172a;
  }

  ${prefix} .final-lbl {
    color: #334155;
    font-size: 7.4pt;
    margin-left: 4px;
  }

  ${prefix} .empty-cell,
  ${prefix} .empty-box {
    text-align: center;
    padding: 8px;
    color: #64748b;
    border: 1px solid #94a3b8;
    background: #f8fafc;
    font-size: 7.5pt;
  }

  ${prefix} .keep-together {
    break-inside: auto;
    page-break-inside: auto;
  }

  ${prefix} .sig-section {
    margin-top: 1.5px;
    width: 100%;
    break-inside: avoid !important;
    page-break-inside: avoid !important;
  }

  ${prefix} .sig-section .section-bar {
    padding: 2px 6px;
    font-size: 7.2pt;
    line-height: 1.2;
  }

  ${prefix} .sig-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
    align-items: stretch;
    gap: 4px;
    border: 1px solid #334155;
    border-top: none;
    padding: 3px;
    background: #ffffff;
    width: 100%;
  }

  ${prefix} .sig-tier-card {
    border: 1px solid #64748b;
    background: #ffffff;
    display: flex;
    flex-direction: column;
    min-width: 0 !important;
    width: 100% !important;
    max-width: 100% !important;
    height: 100%;
    break-inside: avoid !important;
    page-break-inside: avoid !important;
  }

  ${prefix} .sig-tier-head {
    background: #f1f5f9;
    border-bottom: 1px solid #64748b;
    padding: 2px 4px;
    min-height: 18px;
    line-height: 1.2;
    font-size: ${isPortrait ? '6.4pt' : '6.9pt'};
    font-weight: 800;
    color: #0f172a;
    text-align: center;
    overflow-wrap: break-word;
    flex-shrink: 0;
  }

  ${prefix} .sig-boxes-row {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
    align-items: stretch;
    flex: 1 1 auto;
    gap: 2.5px;
    padding: 2.5px;
    width: 100%;
  }

  ${prefix} .sig-cell {
    border: 1px dashed #94a3b8;
    padding: ${isPortrait ? '2px 2px 2.5px' : '2.5px 3px'};
    text-align: center;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 1px;
    min-height: ${isPortrait ? '84px' : '88px'};
    height: 100%;
    min-width: 0 !important;
    width: 100% !important;
    box-sizing: border-box !important;
    overflow: hidden;
    background: #ffffff;
  }

  ${prefix} .sig-cell-signed {
    border: 1px solid #1e3a8a;
    background: #f8fafc;
  }

  ${prefix} .sig-role {
    font-size: ${isPortrait ? '5.6pt' : '6.2pt'};
    font-weight: 800;
    color: #0f172a;
    border-bottom: 1px solid #cbd5e1;
    padding: 0 1px 1.5px;
    line-height: 1.15;
    overflow-wrap: break-word;
    flex-shrink: 0;
  }

  ${prefix} .sig-person {
    font-size: ${isPortrait ? '5.9pt' : '6.5pt'};
    font-weight: 800;
    color: #0f172a;
    line-height: 1.15;
    padding: 1px 1px 0;
    overflow-wrap: break-word;
    flex-shrink: 0;
  }

  ${prefix} .sig-title {
    font-size: ${isPortrait ? '5.2pt' : '5.8pt'};
    font-weight: 600;
    color: #334155;
    line-height: 1.12;
    padding: 0 1px;
    overflow-wrap: break-word;
    flex-shrink: 0;
  }

  ${prefix} .sig-org {
    font-size: ${isPortrait ? '5pt' : '5.5pt'};
    font-weight: 600;
    color: #475569;
    line-height: 1.12;
    padding: 0 1px;
    overflow-wrap: break-word;
    flex-shrink: 0;
  }

  ${prefix} .sig-stamp-area {
    flex: 1 1 auto;
    min-height: ${isPortrait ? '24px' : '28px'};
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1px 0;
    margin: 0;
    overflow: hidden;
  }

  ${prefix} .sig-img {
    max-height: ${isPortrait ? '22px' : '26px'} !important;
    max-width: 92% !important;
    width: auto;
    height: auto;
    object-fit: contain;
    display: block;
    margin: 0 auto;
  }

  ${prefix} .sig-placeholder {
    font-size: ${isPortrait ? '5.1pt' : '5.7pt'};
    color: #94a3b8;
    white-space: nowrap;
  }

  ${prefix} .sig-meta {
    flex-shrink: 0;
    width: 100%;
    border-top: 1px dashed #cbd5e1;
    padding: 1.5px 1px 0;
    line-height: 1.15;
    font-size: ${isPortrait ? '5pt' : '5.6pt'};
    color: #334155;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    overflow-wrap: break-word;
  }

  ${prefix} .meta-strip {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    border: 1px solid #334155;
    background: #f8fafc;
    margin-bottom: 2px;
    font-size: 7.4pt;
    break-inside: avoid;
    page-break-inside: avoid;
  }

  ${prefix} .meta-strip-cell {
    padding: 2.5px 6px;
    border-left: 1px solid #cbd5e1;
    border-bottom: 1px solid #cbd5e1;
    color: #0f172a;
    line-height: 1.25;
    text-align: center !important;
  }

  ${prefix} .meta-strip-cell strong {
    color: #334155;
    font-weight: 800;
    margin-left: 3px;
  }

  ${prefix} .kpi-grid-4 {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 4px;
    margin-bottom: 2px;
    break-inside: avoid;
    page-break-inside: avoid;
  }

  ${prefix} .kpi-box {
    border: 1px solid #475569;
    border-radius: 3px;
    padding: 3px 6px;
    background: #f8fafc;
    text-align: center;
  }

  ${prefix} .kpi-lbl {
    font-size: 6.8pt;
    font-weight: 700;
    color: #475569;
    margin-bottom: 1px;
  }

  ${prefix} .kpi-val {
    font-size: 7.9pt;
    font-weight: 800;
    color: #0f172a;
    font-variant-numeric: tabular-nums;
    direction: ltr;
  }

  ${prefix} .sec-title {
    background: #0f172a;
    color: #ffffff;
    font-size: 7.9pt;
    font-weight: 700;
    padding: 3px 7px;
    border: 1px solid #0f172a;
    margin: 2px 0 0 0;
    line-height: 1.25;
  }

  ${prefix} .official-table {
    width: 100%;
    border-collapse: collapse;
    border: 1.3px solid #334155;
    font-size: ${isPortrait ? '7.2pt' : '7.6pt'};
    margin-bottom: 1.5px;
  }

  ${prefix} .official-table thead {
    display: table-header-group;
  }

  ${prefix} .official-table tfoot {
    display: table-row-group;
  }

  ${prefix} .official-table tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }

  ${prefix} .official-table th {
    background: #e2e8f0;
    color: #0f172a;
    font-weight: 800;
    padding: 3px 4px;
    border: 1px solid #64748b;
    text-align: center !important;
    vertical-align: middle !important;
    line-height: 1.22;
  }

  ${prefix} .official-table td {
    padding: 2.5px 4.5px;
    border: 1px solid #94a3b8;
    text-align: center !important;
    vertical-align: middle !important;
    color: #0f172a;
    line-height: 1.25;
  }

  ${prefix} .official-table td.c {
    text-align: center !important;
    vertical-align: middle !important;
  }

  ${prefix} .official-table .mono,
  ${prefix} .official-table td.mono {
    font-variant-numeric: tabular-nums;
    direction: ltr;
    font-weight: 600;
    text-align: center !important;
  }

  ${prefix} .official-table tr.subtotal-row td {
    background: #f1f5f9;
    font-weight: 800;
    border-top: 1.2px solid #475569;
    color: #0f172a;
    text-align: center !important;
  }

  ${prefix} .official-table tr.totals-row td {
    background: #e2e8f0;
    font-weight: 800;
    font-size: 7.7pt;
    border-top: 1.5px solid #0f172a;
    border-bottom: 1.5px solid #0f172a;
    color: #0f172a;
    padding: 3.5px 5px;
    text-align: center !important;
  }
`;
};

export const buildOfficialEstimateReportParts = (
  project: Project | undefined,
  data: EstimateReportComputedData,
  config: EstimateReportConfig,
): OfficialEstimateReportParts => {
  const nowDate = new Date().toLocaleDateString('fa-IR');
  const currency = project?.currency || 'ریال';
  const contractNo = project?.contractNumber || '---';
  const docCode = `PMIS-EST-${(contractNo !== '---' ? contractNo : project?.id || '001').replace(/\s+/g, '-')}`;
  const isFull = config.mode === 'FULL';
  const reportTitle = isFull
    ? 'گزارش جامع و تفصیلی برآورد منضم به پیمان (فهرست‌بهایی)'
    : 'روکش مالی و خلاصه فصول برآورد پیمان (گزارش مدیریتی)';
  const scopeText =
    config.scopeMode === 'ACTIVE_FILTERS' && config.activeFiltersSummary
      ? config.activeFiltersSummary
      : 'کل اقلام مجاز پیمان';
  const workflowText =
    config.workflowFilter === 'APPROVED_ONLY' ? 'فقط اقلام تایید نهایی' : 'تمامی اقلام ثبت‌شده';

  const logos = SystemAdminService.getProjectOrgLogos(project);
  const logoImgs = [
    logos.employerLogo ? `<img src="${logos.employerLogo}" alt="لوگوی کارفرما" class="org-logo" />` : '',
    logos.consultantLogo ? `<img src="${logos.consultantLogo}" alt="لوگوی مشاور" class="org-logo" />` : '',
    logos.contractorLogo ? `<img src="${logos.contractorLogo}" alt="لوگوی پیمانکار" class="org-logo" />` : '',
  ]
    .filter(Boolean)
    .join('');

  const defaultCrestSvg = `
    <svg width="24" height="24" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="1" y="1" width="30" height="30" rx="5" stroke="#0f172a" stroke-width="1.6" fill="#f8fafc"/>
      <path d="M9 9V23M23 9V23M9 16H23" stroke="#0f172a" stroke-width="2.2" stroke-linecap="round"/>
    </svg>
  `;

  const coeff = data.coefficientsBreakdown;
  const coeffSectionHtml = config.includeCoefficientsTable
    ? `
      <section class="keep-together block-gap">
        <div class="section-bar">۱. جدول مشخصات ضرایب پیمان و فصول مبنا</div>
        <table class="formal-table center-cells compact-table">
          <thead>
            <tr>
              <th>ضریب منطقه‌ای</th>
              <th>ضریب بالاسری</th>
              <th>ضریب پیشنهادی پیمانکار (پلاس/مینوس)</th>
              <th>ضریب تجهیز کارگاه</th>
              <th>سایر ضرایب</th>
              ${coeff.generalCoefficients.map((gc) => `<th>${escapeHtml(gc.name)}</th>`).join('')}
              <th class="highlight-col">حاصل‌ضرب ضرایب عمومی پایه</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="num-cell">${formatFaNumber(coeff.regional, 4)}</td>
              <td class="num-cell">${formatFaNumber(coeff.overhead, 4)}</td>
              <td class="num-cell">${formatFaNumber(coeff.contractor, 4)}</td>
              <td class="num-cell">${formatFaNumber(coeff.equipment, 4)}</td>
              <td class="num-cell">${formatFaNumber(coeff.others, 4)}</td>
              ${coeff.generalCoefficients.map((gc) => `<td class="num-cell">${formatFaNumber(gc.value, 4)}</td>`).join('')}
              <td class="num-cell strong highlight-col">${formatFaNumber(coeff.baseTotal, 4)}</td>
            </tr>
          </tbody>
        </table>
        ${
          coeff.chapterCoefficients.length > 0
            ? `
              <div class="sub-note-bar">
                <strong>ضرایب اختصاصی فصول:</strong>
                ${coeff.chapterCoefficients
                  .map(
                    (cc) =>
                      `فصل ${escapeHtml(cc.chapterCode)}: <span class="num-inline">${formatFaNumber(cc.multiplier, 4)}</span>`,
                  )
                  .join(' &nbsp;|&nbsp; ')}
              </div>
            `
            : ''
        }
      </section>
    `
    : '';

  const financialOverviewHtml = `
    <section class="keep-together block-gap">
      <div class="section-bar">${config.includeCoefficientsTable ? '۲.' : '۱.'} تراز مالی کل برآورد، تطابق با مبلغ پیمان و ترکیب اقلام</div>
      <table class="formal-table summary-kpi-table">
        <thead>
          <tr>
            <th>جمع کل برآورد پایه / خام (${escapeHtml(currency)})</th>
            <th>ضریب موثر میانگین</th>
            <th>جمع کل برآورد با ضرایب (${escapeHtml(currency)})</th>
            <th>${data.hasApprovedContractRevisions ? 'سقف فعلی قرارداد با ابلاغیه‌ها' : 'مبلغ اولیه قرارداد'} (${escapeHtml(currency)})</th>
            <th>اختلاف برآورد و پیمان (${escapeHtml(currency)})</th>
            <th>تطابق با پیمان</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="num-cell strong">${formatFaCurrency(data.totalRaw)}</td>
            <td class="num-cell">${formatFaNumber(data.avgMultiplier, 4)}</td>
            <td class="num-cell strong">${formatFaCurrency(data.totalWithCoeff)}</td>
            <td class="num-cell">${
              (data.contractCurrentCeiling || data.contractInitialBudget) > 0
                ? formatFaCurrency(data.contractCurrentCeiling || data.contractInitialBudget)
                : 'ثبت نشده'
            }</td>
            <td class="num-cell strong" dir="ltr">${
              (data.contractCurrentCeiling || data.contractInitialBudget) > 0
                ? `${data.budgetDiff > 0 ? '+' : ''}${formatFaCurrency(data.budgetDiff)}`
                : '---'
            }</td>
            <td class="num-cell strong">${
              (data.contractCurrentCeiling || data.contractInitialBudget) > 0
                ? `${formatFaNumber(data.budgetMatchPercent, 1)}٪`
                : '---'
            }</td>
          </tr>
        </tbody>
      </table>

      <table class="formal-table compact-table" style="margin-top: 4px;">
        <thead>
          <tr>
            <th style="width: 30%; text-align: right;">دسته‌بندی اقلام برآورد پیمان</th>
            <th style="width: 14%;">تعداد ردیف</th>
            <th style="width: 20%;">مبلغ پایه / خام (${escapeHtml(currency)})</th>
            <th style="width: 22%;">مبلغ با ضرایب پیمان (${escapeHtml(currency)})</th>
            <th style="width: 14%;">سهم از کل برآورد</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td style="text-align: right; font-weight: 700;">ردیف‌های عادی پایه فهرست‌بها</td>
            <td class="num-cell">${formatFaNumber(data.byType.NORMAL.count)}</td>
            <td class="num-cell">${formatFaCurrency(data.byType.NORMAL.raw)}</td>
            <td class="num-cell strong">${formatFaCurrency(data.byType.NORMAL.coeff)}</td>
            <td class="num-cell">${formatFaNumber(data.byType.NORMAL.sharePercent, 2)}٪</td>
          </tr>
          <tr>
            <td style="text-align: right; font-weight: 700;">ردیف‌های ستاره‌دار (توافقی)</td>
            <td class="num-cell">${formatFaNumber(data.byType.STARRED.count)}</td>
            <td class="num-cell">${formatFaCurrency(data.byType.STARRED.raw)}</td>
            <td class="num-cell strong">${formatFaCurrency(data.byType.STARRED.coeff)}</td>
            <td class="num-cell">${formatFaNumber(data.byType.STARRED.sharePercent, 2)}٪</td>
          </tr>
          <tr>
            <td style="text-align: right; font-weight: 700;">اقلام فاکتوری و قیمت جدید</td>
            <td class="num-cell">${formatFaNumber(data.byType.INVOICE.count)}</td>
            <td class="num-cell">${formatFaCurrency(data.byType.INVOICE.raw)}</td>
            <td class="num-cell strong">${formatFaCurrency(data.byType.INVOICE.coeff)}</td>
            <td class="num-cell">${formatFaNumber(data.byType.INVOICE.sharePercent, 2)}٪</td>
          </tr>
        </tbody>
        <tfoot class="subtotal-footer">
          <tr class="grand-row">
            <td style="text-align: right;">جمع کل اقلام برآورد پیمان</td>
            <td class="num-cell">${formatFaNumber(data.totalRowCount)}</td>
            <td class="num-cell">${formatFaCurrency(data.totalRaw)}</td>
            <td class="num-cell">${formatFaCurrency(data.totalWithCoeff)}</td>
            <td class="num-cell">۱۰۰٫۰۰٪</td>
          </tr>
        </tfoot>
      </table>
    </section>
  `;

  const chapterSummaryIdx = config.includeCoefficientsTable ? '۳.' : '۲.';
  const chapterSummaryHtml = `
    <section class="block-gap">
      <div class="section-bar">${chapterSummaryIdx} برگه خلاصه برآورد به تفکیک فصول فهرست‌بها</div>
      <table class="formal-table compact-table">
        <thead>
          <tr>
            <th style="width: 5%;">ردیف</th>
            <th style="width: 24%; text-align: right;">عنوان فهرست‌بها</th>
            <th style="width: 11%;">فصل</th>
            <th style="width: 9%;">تعداد ردیف</th>
            <th style="width: 17%;">جمع مبلغ خام (${escapeHtml(currency)})</th>
            <th style="width: 9%;">ضریب فصل</th>
            <th style="width: 17%;">جمع با ضرایب (${escapeHtml(currency)})</th>
            <th style="width: 8%;">سهم وزنی</th>
          </tr>
        </thead>
        <tbody>
          ${
            data.chapterSummary.length > 0
              ? data.chapterSummary
                  .map(
                    (ch, idx) => `
                  <tr>
                    <td class="num-cell">${formatFaNumber(idx + 1)}</td>
                    <td style="text-align: right; font-weight: 600;">${escapeHtml(ch.priceListTitle)}</td>
                    <td class="num-cell strong">${escapeHtml(ch.chapterTitle)}</td>
                    <td class="num-cell">${formatFaNumber(ch.rowCount)}</td>
                    <td class="num-cell">${formatFaCurrency(ch.rawTotal)}</td>
                    <td class="num-cell">${formatFaNumber(ch.chapterCoeff, 3)}</td>
                    <td class="num-cell strong">${formatFaCurrency(ch.coeffTotal)}</td>
                    <td class="num-cell">${formatFaNumber(ch.sharePercent, 2)}٪</td>
                  </tr>
                `,
                  )
                  .join('')
              : `<tr><td colspan="8" class="empty-cell">هیچ ردیف برآوردی با شرایط انتخاب‌شده یافت نشد.</td></tr>`
          }
        </tbody>
        ${
          data.chapterSummary.length > 0
            ? `
              <tfoot class="subtotal-footer">
                <tr class="grand-row">
                  <td colspan="3" style="text-align: left;">جمع کل خلاصه فصول فهرست‌بها:</td>
                  <td class="num-cell">${formatFaNumber(data.totalRowCount)}</td>
                  <td class="num-cell">${formatFaCurrency(data.totalRaw)}</td>
                  <td class="num-cell">${formatFaNumber(data.avgMultiplier, 4)}</td>
                  <td class="num-cell">${formatFaCurrency(data.totalWithCoeff)}</td>
                  <td class="num-cell">۱۰۰٫۰۰٪</td>
                </tr>
              </tfoot>
            `
            : ''
        }
      </table>
    </section>
  `;

  const detailsIdx = config.includeCoefficientsTable ? '۴.' : '۳.';
  const totalCols = config.includeWorkflowColumn ? 11 : 10;

  const detailsSectionHtml = isFull
    ? `
      <section class="block-gap">
        <div class="section-bar">${detailsIdx} ریز اقلام و مقادیر برآورد پیمان (گروه‌بندی فهرست‌بها و فصل)</div>
        ${
          data.priceLists.length > 0
            ? data.priceLists
                .map((pl) => {
                  let globalRowCounter = 0;
                  return `
                    <div class="pricelist-block">
                      <div class="pricelist-banner">
                        <span>فهرست‌بها: ${escapeHtml(pl.priceListTitle)}</span>
                        <span>تعداد کل ردیف‌ها: ${formatFaNumber(pl.rowCount)} | جمع کل این فهرست (با ضرایب): ${formatFaCurrency(pl.coeffTotal)} ${escapeHtml(currency)}</span>
                      </div>
                      <table class="formal-table detail-table">
                        <thead>
                          <tr>
                            <th style="width: 4%;">ردیف</th>
                            <th style="width: 10%;">کد ردیف</th>
                            <th style="width: 11%;">نوع آیتم</th>
                            <th style="text-align: right;">شرح عملیات و مشخصات فنی</th>
                            <th style="width: 6%;">واحد</th>
                            <th style="width: 8%;">مقدار</th>
                            <th style="width: 10%;">بهای واحد (${escapeHtml(currency)})</th>
                            <th style="width: 11%;">مبلغ پایه / خام (${escapeHtml(currency)})</th>
                            <th style="width: 6.5%;">ضریب</th>
                            <th style="width: 12%;">مبلغ با ضرایب (${escapeHtml(currency)})</th>
                            ${config.includeWorkflowColumn ? `<th style="width: 8.5%;">وضعیت</th>` : ''}
                          </tr>
                        </thead>
                        <tbody>
                          ${pl.chapters
                            .map((ch) => {
                              const chapterHeaderRow = `
                                <tr class="chapter-divider-row">
                                  <td colspan="${totalCols}">
                                    <div class="chapter-divider-flex">
                                      <span>${escapeHtml(ch.chapterTitle)} — تعداد اقلام: ${formatFaNumber(ch.rows.length)} ردیف</span>
                                      <span>ضریب فصل: ${formatFaNumber(ch.chapterCoeff, 3)}</span>
                                    </div>
                                  </td>
                                </tr>
                              `;

                              const chapterItemRows = ch.rows
                                .map((row) => {
                                  globalRowCounter += 1;
                                  const typeClass =
                                    row.resolvedType === 'STARRED'
                                      ? 'type-starred'
                                      : row.resolvedType === 'INVOICE'
                                        ? 'type-invoice'
                                        : 'type-normal';
                                  const indepCoefNote =
                                    row.item.independentCoefficient && row.item.independentCoefficient !== 1
                                      ? `<div class="row-subnote">ضریب اختصاصی مستقل: ${formatFaNumber(row.item.independentCoefficient, 4)}</div>`
                                      : '';
                                  const refMetaParts: string[] = [];
                                  if (row.item.priceAnalysisRef) {
                                    refMetaParts.push(`مرجع آنالیز/فاکتور: ${escapeHtml(row.item.priceAnalysisRef)}`);
                                  }
                                  if (row.item.addedViaVariationNumber) {
                                    refMetaParts.push(`تغییر مقادیر #${escapeHtml(row.item.addedViaVariationNumber)}`);
                                  }
                                  const refMetaNote =
                                    refMetaParts.length > 0
                                      ? `<div class="row-subnote">${refMetaParts.join(' | ')}</div>`
                                      : '';
                                  const origQtyVal =
                                    row.item.originalContractQty !== undefined
                                      ? Number(row.item.originalContractQty)
                                      : undefined;
                                  const origQtyNote =
                                    origQtyVal !== undefined && Math.abs(origQtyVal - row.quantity) > 0.0001
                                      ? `<div class="row-subnote">${origQtyVal === 0 ? 'آیتم جدید' : `اولیه: ${formatFaNumber(origQtyVal)}`}</div>`
                                      : '';
                                  return `
                                    <tr class="${row.resolvedType !== 'NORMAL' ? 'tinted-special-row' : ''}">
                                      <td class="num-cell">${formatFaNumber(globalRowCounter)}</td>
                                      <td class="num-cell mono-code" dir="ltr">${escapeHtml(row.code)}</td>
                                      <td class="center-cell"><span class="type-tag ${typeClass}">${escapeHtml(row.resolvedTypeLabel)}</span></td>
                                      <td class="desc-cell">
                                        <div>${escapeHtml(row.item.description)}</div>
                                        ${indepCoefNote}
                                        ${refMetaNote}
                                      </td>
                                      <td class="center-cell">${escapeHtml(row.item.unit || '---')}</td>
                                      <td class="num-cell strong">
                                        <div>${formatFaNumber(row.quantity)}</div>
                                        ${origQtyNote}
                                      </td>
                                      <td class="num-cell">${formatFaCurrency(row.unitPrice)}</td>
                                      <td class="num-cell">${formatFaCurrency(row.rawAmount)}</td>
                                      <td class="num-cell">${formatFaNumber(row.effectiveMultiplier, 3)}</td>
                                      <td class="num-cell strong">${formatFaCurrency(row.coeffAmount)}</td>
                                      ${
                                        config.includeWorkflowColumn
                                          ? `<td class="center-cell status-text">${escapeHtml(row.workflowLabel)}</td>`
                                          : ''
                                      }
                                    </tr>
                                  `;
                                })
                                .join('');

                              const chapterSubtotalRow = `
                                <tr class="chapter-subtotal-row">
                                  <td colspan="7" style="text-align: left;">جمع جزء ${escapeHtml(ch.chapterTitle)}:</td>
                                  <td class="num-cell">${formatFaCurrency(ch.rawTotal)}</td>
                                  <td class="num-cell">---</td>
                                  <td class="num-cell">${formatFaCurrency(ch.coeffTotal)}</td>
                                  ${config.includeWorkflowColumn ? `<td></td>` : ''}
                                </tr>
                              `;

                              return chapterHeaderRow + chapterItemRows + chapterSubtotalRow;
                            })
                            .join('')}
                        </tbody>
                        <tfoot class="subtotal-footer">
                          <tr class="grand-row">
                            <td colspan="7" style="text-align: left;">جمع کل ${escapeHtml(pl.priceListTitle)}:</td>
                            <td class="num-cell">${formatFaCurrency(pl.rawTotal)}</td>
                            <td class="num-cell">${formatFaNumber(pl.rawTotal > 0 ? pl.coeffTotal / pl.rawTotal : 1, 4)}</td>
                            <td class="num-cell">${formatFaCurrency(pl.coeffTotal)}</td>
                            ${config.includeWorkflowColumn ? `<td></td>` : ''}
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  `;
                })
                .join('')
            : `<div class="empty-box">هیچ ردیفی برای چاپ با تنظیمات انتخاب‌شده وجود ندارد.</div>`
        }

        <table class="formal-table final-grand-table" style="margin-top: 4px;">
          <tbody>
            <tr class="final-grand-row">
              <td style="width: 44%; font-weight: 800;">جمع کل نهایی برآورد منضم به پیمان (${formatFaNumber(data.totalRowCount)} ردیف در ${formatFaNumber(data.priceLists.length)} فهرست‌بها):</td>
              <td style="width: 28%; text-align: center;">
                <span class="final-lbl">مبلغ پایه (خام):</span>
                <strong class="num-inline">${formatFaCurrency(data.totalRaw)} ${escapeHtml(currency)}</strong>
              </td>
              <td style="width: 28%; text-align: center;">
                <span class="final-lbl">مبلغ نهایی با ضرایب:</span>
                <strong class="num-inline">${formatFaCurrency(data.totalWithCoeff)} ${escapeHtml(currency)}</strong>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    `
    : '';

  const bodyHtml = `
    <div class="sheet-container">
      <div class="report-body-flow">
        <table class="official-page-shell-table">
          <thead class="official-page-thead">
            <tr>
              <td class="official-page-shell-cell">
                <table class="doc-header-table">
                  <tr>
                    <td class="brand-cell">
                      <div class="logos-row">
                        ${logoImgs || defaultCrestSvg}
                      </div>
                      <div class="system-name">سامانه جامع مدیریت و کنترل پروژه همیار</div>
                    </td>
                    <td class="title-cell">
                      <h1 class="doc-main-title">${escapeHtml(reportTitle)}</h1>
                      <div class="doc-sub-title">
                        قراردادهای فهرست‌بهایی — دفتر فنی و کنترل پیمان
                      </div>
                    </td>
                    <td class="meta-cell">
                      <table class="meta-inner-table">
                        <tr>
                          <td class="meta-lbl">کد مدرک</td>
                          <td class="meta-val" dir="ltr">${escapeHtml(docCode)}</td>
                        </tr>
                        <tr>
                          <td class="meta-lbl">شماره پیمان</td>
                          <td class="meta-val">${escapeHtml(contractNo)}</td>
                        </tr>
                        <tr>
                          <td class="meta-lbl">تاریخ گزارش</td>
                          <td class="meta-val">${nowDate}</td>
                        </tr>
                        <tr>
                          <td class="meta-lbl">دامنه / فیلتر</td>
                          <td class="meta-val">${escapeHtml(scopeText)} · ${escapeHtml(workflowText)}</td>
                        </tr>
                        <tr>
                          <td class="meta-lbl">نسخه سامانه</td>
                          <td class="meta-val" dir="ltr">${SYSTEM_REPORT_VERSION}</td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>

                <table class="project-spec-table">
                  <tr>
                    <td class="spec-lbl">عنوان پروژه</td>
                    <td class="spec-val">${escapeHtml(project?.title || '---')}</td>
                    <td class="spec-lbl">کارفرما</td>
                    <td class="spec-val">${escapeHtml(project?.employerName || '---')}</td>
                  </tr>
                  <tr>
                    <td class="spec-lbl">دستگاه نظارت (مشاور)</td>
                    <td class="spec-val">${escapeHtml(project?.consultantName || '---')}</td>
                    <td class="spec-lbl">پیمانکار اجرایی</td>
                    <td class="spec-val">${escapeHtml(project?.contractorName || '---')}</td>
                  </tr>
                  <tr>
                    <td class="spec-lbl">فهرست‌بهای مبنا</td>
                    <td class="spec-val">${
                      project?.priceLists && project.priceLists.length > 0
                        ? escapeHtml(
                            project.priceLists
                              .map((pl) => `${pl.title}${pl.year ? ` (${pl.year})` : ''}`)
                              .join(' / '),
                          )
                        : 'فهرست‌بهای عمومی'
                    }</td>
                    <td class="spec-lbl">مدت پیمان</td>
                    <td class="spec-val">${escapeHtml(project?.startDate || '---')} الی ${escapeHtml(project?.endDate || '---')}</td>
                  </tr>
                </table>
              </td>
            </tr>
          </thead>
          <tbody class="official-page-tbody">
            <tr>
              <td class="official-page-shell-cell">
                ${coeffSectionHtml}
                ${financialOverviewHtml}
                ${chapterSummaryHtml}
                ${detailsSectionHtml}
              </td>
            </tr>
          </tbody>
          <tfoot class="official-page-tfoot">
            <tr>
              <td class="official-page-shell-cell">
                ${renderFormalSignaturesMatrix(data.signatories, project)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  `;

  const standaloneCss = buildOfficialReportCssRules(config.orientation, docCode, '');
  const portalCss = `
    @media screen {
      #hamyar-official-print-root {
        display: none !important;
      }
    }
    @media print {
      html, html.dark, body, html.dark body, body.dark {
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        overflow: visible !important;
        background: #ffffff !important;
        background-color: #ffffff !important;
        background-image: none !important;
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
    ${buildOfficialReportCssRules(config.orientation, docCode, '#hamyar-official-print-root')}
  `;

  const fullTitle = `${reportTitle} - ${project?.title || ''}`;
  const standaloneHtml = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(fullTitle)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>${standaloneCss}</style>
</head>
<body>${bodyHtml}</body>
</html>`;

  const printableHtml = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(fullTitle)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>
    ${standaloneCss}
    .no-print-toolbar {
      position: sticky;
      top: 0;
      z-index: 9999;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 18px;
      background: #0f172a;
      color: #ffffff;
      border-bottom: 1px solid #334155;
      font-family: 'Vazirmatn', Tahoma, sans-serif;
    }
    .no-print-toolbar-title {
      font-size: 12px;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .no-print-toolbar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .no-print-btn {
      border: 1px solid #475569;
      border-radius: 8px;
      padding: 7px 14px;
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .no-print-btn-primary {
      background: #ffffff;
      color: #0f172a;
      border-color: #ffffff;
    }
    .no-print-btn-secondary {
      background: #1e293b;
      color: #e2e8f0;
    }
    @media print {
      .no-print-toolbar {
        display: none !important;
      }
    }
  </style>
</head>
<body>
  <div class="no-print-toolbar">
    <div class="no-print-toolbar-title">${escapeHtml(fullTitle)}</div>
    <div class="no-print-toolbar-actions">
      <button type="button" class="no-print-btn no-print-btn-primary" onclick="window.focus(); window.print();">چاپ رسمی / ذخیره PDF</button>
      <button type="button" class="no-print-btn no-print-btn-secondary" onclick="window.close();">بستن</button>
    </div>
  </div>
  ${bodyHtml}
  <script>
    (function () {
      var printed = false;
      function runPrint() {
        if (printed) return;
        printed = true;
        try {
          window.focus();
          window.print();
        } catch (e) {}
      }
      window.addEventListener('load', function () {
        setTimeout(runPrint, 250);
      });
      if (document.readyState === 'complete') {
        setTimeout(runPrint, 250);
      } else {
        setTimeout(runPrint, 700);
      }
    })();
  </script>
</body>
</html>`;

  return {
    title: fullTitle,
    docCode,
    standaloneHtml,
    printableHtml,
    portalCss,
    bodyHtml,
  };
};

export const buildOfficialEstimateReportHtml = (
  project: Project | undefined,
  data: EstimateReportComputedData,
  config: EstimateReportConfig,
): string => {
  return buildOfficialEstimateReportParts(project, data, config).standaloneHtml;
};

export interface AssembleOfficialDocumentParams {
  project: Project | undefined;
  reportTitle: string;
  subTitle: string;
  docCode: string;
  scopeText: string;
  orientation: OfficialPrintOrientation;
  innerSectionsHtml: string;
  signatories: OfficialSignatoryBox[];
}

export const assembleOfficialReportParts = ({
  project,
  reportTitle,
  subTitle,
  docCode,
  scopeText,
  orientation,
  innerSectionsHtml,
  signatories,
}: AssembleOfficialDocumentParams): OfficialEstimateReportParts => {
  const nowDate = new Date().toLocaleDateString('fa-IR');
  const contractNo = project?.contractNumber || '---';

  const logos = SystemAdminService.getProjectOrgLogos(project);
  const safeEmployerLogo = sanitizeSafeImageSrc(logos.employerLogo);
  const safeConsultantLogo = sanitizeSafeImageSrc(logos.consultantLogo);
  const safeContractorLogo = sanitizeSafeImageSrc(logos.contractorLogo);
  const logoImgs = [
    safeEmployerLogo ? `<img src="${safeEmployerLogo}" alt="لوگوی کارفرما" class="org-logo" />` : '',
    safeConsultantLogo ? `<img src="${safeConsultantLogo}" alt="لوگوی مشاور" class="org-logo" />` : '',
    safeContractorLogo ? `<img src="${safeContractorLogo}" alt="لوگوی پیمانکار" class="org-logo" />` : '',
  ]
    .filter(Boolean)
    .join('');

  const defaultCrestSvg = `
    <svg width="24" height="24" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="1" y="1" width="30" height="30" rx="5" stroke="#0f172a" stroke-width="1.6" fill="#f8fafc"/>
      <path d="M9 9V23M23 9V23M9 16H23" stroke="#0f172a" stroke-width="2.2" stroke-linecap="round"/>
    </svg>
  `;

  const bodyHtml = `
    <div class="sheet-container">
      <div class="report-body-flow">
        <table class="official-page-shell-table">
          <thead class="official-page-thead">
            <tr>
              <td class="official-page-shell-cell">
                <table class="doc-header-table">
                  <tr>
                    <td class="brand-cell">
                      <div class="logos-row">
                        ${logoImgs || defaultCrestSvg}
                      </div>
                      <div class="system-name">سامانه جامع مدیریت و کنترل پروژه همیار</div>
                    </td>
                    <td class="title-cell">
                      <h1 class="doc-main-title">${escapeHtml(reportTitle)}</h1>
                      <div class="doc-sub-title">${escapeHtml(subTitle)}</div>
                    </td>
                    <td class="meta-cell">
                      <table class="meta-inner-table">
                        <tr>
                          <td class="meta-lbl">کد مدرک</td>
                          <td class="meta-val" dir="ltr">${escapeHtml(docCode)}</td>
                        </tr>
                        <tr>
                          <td class="meta-lbl">شماره پیمان</td>
                          <td class="meta-val">${escapeHtml(contractNo)}</td>
                        </tr>
                        <tr>
                          <td class="meta-lbl">تاریخ گزارش</td>
                          <td class="meta-val">${nowDate}</td>
                        </tr>
                        <tr>
                          <td class="meta-lbl">دامنه گزارش</td>
                          <td class="meta-val">${escapeHtml(scopeText)}</td>
                        </tr>
                        <tr>
                          <td class="meta-lbl">نسخه سامانه</td>
                          <td class="meta-val" dir="ltr">${SYSTEM_REPORT_VERSION}</td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>

                <table class="project-spec-table">
                  <tr>
                    <td class="spec-lbl">عنوان پروژه</td>
                    <td class="spec-val">${escapeHtml(project?.title || '---')}</td>
                    <td class="spec-lbl">کارفرما</td>
                    <td class="spec-val">${escapeHtml(project?.employerName || '---')}</td>
                  </tr>
                  <tr>
                    <td class="spec-lbl">دستگاه نظارت (مشاور)</td>
                    <td class="spec-val">${escapeHtml(project?.consultantName || '---')}</td>
                    <td class="spec-lbl">پیمانکار اجرایی</td>
                    <td class="spec-val">${escapeHtml(project?.contractorName || '---')}</td>
                  </tr>
                  <tr>
                    <td class="spec-lbl">${
                      isBreakdownContractProject(project)
                        ? 'نوع و مبنای قرارداد'
                        : 'فهرست‌بهای مبنا'
                    }</td>
                    <td class="spec-val">${
                      isBreakdownContractProject(project)
                        ? escapeHtml(getBreakdownContractTypeLabel(project))
                        : project?.priceLists && project.priceLists.length > 0
                          ? escapeHtml(
                              project.priceLists
                                .map((pl) => `${pl.title}${pl.year ? ` (${pl.year})` : ''}`)
                                .join(' / '),
                            )
                          : 'فهرست‌بهای عمومی'
                    }</td>
                    <td class="spec-lbl">مدت پیمان</td>
                    <td class="spec-val">${escapeHtml(project?.startDate || '---')} الی ${escapeHtml(project?.endDate || '---')}</td>
                  </tr>
                </table>
              </td>
            </tr>
          </thead>
          <tbody class="official-page-tbody">
            <tr>
              <td class="official-page-shell-cell">
                ${innerSectionsHtml}
              </td>
            </tr>
          </tbody>
          <tfoot class="official-page-tfoot">
            <tr>
              <td class="official-page-shell-cell">
                ${renderFormalSignaturesMatrix(signatories, project)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  `;

  const standaloneCss = buildOfficialReportCssRules(orientation, docCode, '');
  const portalCss = `
    @media screen {
      #hamyar-official-print-root {
        display: none !important;
      }
    }
    @media print {
      html, html.dark, body, html.dark body, body.dark {
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        overflow: visible !important;
        background: #ffffff !important;
        background-color: #ffffff !important;
        background-image: none !important;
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
    ${buildOfficialReportCssRules(orientation, docCode, '#hamyar-official-print-root')}
  `;

  const fullTitle = `${reportTitle} - ${project?.title || ''}`;
  const standaloneHtml = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(fullTitle)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>${standaloneCss}</style>
</head>
<body>${bodyHtml}</body>
</html>`;

  const printableHtml = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(fullTitle)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>
    ${standaloneCss}
    .no-print-toolbar {
      position: sticky;
      top: 0;
      z-index: 9999;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 18px;
      background: #0f172a;
      color: #ffffff;
      border-bottom: 1px solid #334155;
      font-family: 'Vazirmatn', Tahoma, sans-serif;
    }
    .no-print-toolbar-title {
      font-size: 12px;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .no-print-toolbar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .no-print-btn {
      border: 1px solid #475569;
      border-radius: 8px;
      padding: 7px 14px;
      font-family: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .no-print-btn-primary {
      background: #ffffff;
      color: #0f172a;
      border-color: #ffffff;
    }
    .no-print-btn-secondary {
      background: #1e293b;
      color: #e2e8f0;
    }
    @media print {
      .no-print-toolbar {
        display: none !important;
      }
    }
  </style>
</head>
<body>
  <div class="no-print-toolbar">
    <div class="no-print-toolbar-title">${escapeHtml(fullTitle)}</div>
    <div class="no-print-toolbar-actions">
      <button type="button" class="no-print-btn no-print-btn-primary" onclick="window.focus(); window.print();">چاپ رسمی / ذخیره PDF</button>
      <button type="button" class="no-print-btn no-print-btn-secondary" onclick="window.close();">بستن</button>
    </div>
  </div>
  ${bodyHtml}
  <script>
    (function () {
      var printed = false;
      function runPrint() {
        if (printed) return;
        printed = true;
        try {
          window.focus();
          window.print();
        } catch (e) {}
      }
      window.addEventListener('load', function () {
        setTimeout(runPrint, 250);
      });
      if (document.readyState === 'complete') {
        setTimeout(runPrint, 250);
      } else {
        setTimeout(runPrint, 700);
      }
    })();
  </script>
</body>
</html>`;

  return {
    title: fullTitle,
    docCode,
    standaloneHtml,
    printableHtml,
    portalCss,
    bodyHtml,
  };
};

export const exportEstimateReportCsv = (
  project: Project | undefined,
  data: EstimateReportComputedData,
): void => {
  const headers = [
    'ردیف',
    'فهرست بها',
    'فصل',
    'کد ردیف',
    'نوع آیتم',
    'شرح عملیات',
    'واحد',
    'مقدار',
    'بهای واحد (ریال)',
    'مبلغ پایه / خام (ریال)',
    'ضریب موثر',
    'مبلغ با ضرایب (ریال)',
    'وضعیت تایید',
  ];

  const escapeCsvCell = (val: unknown) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [headers.map(escapeCsvCell).join(',')];

  data.rows.forEach((row, index) => {
    lines.push(
      [
        index + 1,
        row.priceListTitle,
        row.chapterCode,
        row.code,
        row.resolvedTypeLabel,
        row.item.description,
        row.item.unit || '-',
        row.quantity,
        Math.round(row.unitPrice),
        Math.round(row.rawAmount),
        row.effectiveMultiplier.toFixed(4),
        Math.round(row.coeffAmount),
        row.workflowLabel,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  });

  lines.push(
    [
      '',
      'جمع کل برآورد پیمان',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      Math.round(data.totalRaw),
      data.avgMultiplier.toFixed(4),
      Math.round(data.totalWithCoeff),
      '',
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = (project?.title || 'estimate').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  link.href = url;
  link.download = `BOQ_Estimate_${safeName}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const triggerSynchronousPortalPrint = (
  portalCss: string,
  bodyHtml: string,
  reportTitle?: string,
  standaloneHtml?: string,
  docCode?: string,
): void => {
  triggerIsolatedIframePrint({
    portalCss,
    bodyHtml,
    title: reportTitle,
    standaloneHtml,
    docCode,
  });
};

export const triggerIframePrintFromHtml = (html: string): void => {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const docTitle = titleMatch ? titleMatch[1] : undefined;
  triggerIsolatedIframePrint({
    standaloneHtml: html,
    title: docTitle,
  });
};

export const triggerOfficialReportPrint = (
  parts: OfficialEstimateReportParts,
): 'popup' | 'portal' => {
  triggerIsolatedIframePrint({
    standaloneHtml: parts.standaloneHtml,
    portalCss: parts.portalCss,
    bodyHtml: parts.bodyHtml,
    title: parts.title,
    docCode: parts.docCode,
  });
  return 'portal';
};
