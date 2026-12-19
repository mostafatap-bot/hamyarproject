import React, { useMemo, useRef } from 'react';
import { 
  Hash, List, PlusCircle, MinusCircle, Link as LinkIcon, MapPin, AlertTriangle, CheckCircle, Plus, Minus, Copy, FileSpreadsheet, Download, Layers, ArrowLeftCircle
} from 'lucide-react';
import { ProjectMinute, MetreRow, PriceListItem, EstimateItem, VariationOrder } from '../../../types';
import { SystemUser, OrganizationType } from '../../../systemAdminTypes';
import { WorkflowService } from '../../../services/workflowService';
import { SystemAdminService } from '../../../services/systemAdminService';
import {
  BreakdownWorkPackage,
  buildBreakdownWorkPackages,
  computeEstimateCapAndConsumption,
  downloadRizMetrehSampleExcel,
  evaluateBreakdownMinuteGovernance,
  findMatchingBreakdownPackage,
  isBreakdownProjectType,
  isBreakdownRowPercentBasis,
  normalizeBoqCode,
  parseRizMetrehExcelFile,
} from '../../../services/minutesMetreService';

export interface MetreVariationRouteGroup {
  code: string;
  description: string;
  unit: string;
  unitPrice: number;
  priceListId?: string;
  itemType?: 'NORMAL' | 'STARRED' | 'INVOICE';
  independentCoefficient?: number;
  cumulativeQty: number;
  isNewUnapprovedItem: boolean;
  over125: boolean;
}

interface MetreEntryFormProps {
  metreMinuteId: string;
  setMetreMinuteId: (id: string) => void;
  metreRowsForm: (Partial<MetreRow> & { isSearching?: boolean, searchResults?: PriceListItem[] })[];
  setMetreRowsForm: React.Dispatch<React.SetStateAction<(Partial<MetreRow> & { isSearching?: boolean, searchResults?: PriceListItem[] })[]>>;
  minutes: ProjectMinute[];
  selectedProjectId: string;
  currentUser: SystemUser | null;
  handleMetreCodeSearch: (rowId: string, q: string, priceListId?: string) => void;
  selectMetreItem: (rowId: string, item: PriceListItem) => void;
  addMetreRow: () => void;
  updateMetreRowField: (id: string, field: keyof MetreRow, value: any) => void;
  currentProject?: any;
  estimates?: EstimateItem[];
  allMetres?: MetreRow[];
  variations?: VariationOrder[];
  cbsNodes?: any[];
  onNavigateToVariations?: () => void;
  onRouteToVariation?: (groups: MetreVariationRouteGroup[]) => void;
  onImportMessage?: (message: string, type?: 'success' | 'info' | 'error') => void;
}

const cleanCodeLocal = normalizeBoqCode;

const MetreEntryForm: React.FC<MetreEntryFormProps> = ({
  metreMinuteId,
  setMetreMinuteId,
  metreRowsForm,
  setMetreRowsForm,
  minutes,
  selectedProjectId,
  currentUser,
  handleMetreCodeSearch,
  selectMetreItem,
  addMetreRow,
  updateMetreRowField,
  currentProject,
  estimates = [],
  allMetres = [],
  variations = [],
  cbsNodes = [],
  onNavigateToVariations,
  onRouteToVariation,
  onImportMessage,
}) => {
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const isCbsContract = isBreakdownProjectType(currentProject);
  const isCostPlusContract = String(currentProject?.contractType || '').toUpperCase() === 'COST_PLUS';

  const projectCbsPackages = useMemo<BreakdownWorkPackage[]>(() => {
    if (!isCbsContract || !selectedProjectId) return [];
    let resolvedNodes = Array.isArray(cbsNodes) ? cbsNodes : [];
    if (resolvedNodes.length === 0 && typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem('hamyar_cbs_nodes');
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) resolvedNodes = parsed;
      } catch {
        // ignore storage error
      }
    }
    return buildBreakdownWorkPackages({
      project: currentProject,
      projectId: selectedProjectId,
      cbsNodes: resolvedNodes,
      estimates,
    });
  }, [isCbsContract, currentProject, selectedProjectId, cbsNodes, estimates]);

  const cbsGovernance = useMemo(() => {
    if (!isCbsContract) return null;
    return evaluateBreakdownMinuteGovernance({
      formRows: metreRowsForm,
      allMetres,
      minutes,
      packages: projectCbsPackages,
      projectId: selectedProjectId,
      editingMinuteId: metreMinuteId || undefined,
    });
  }, [isCbsContract, metreRowsForm, allMetres, minutes, projectCbsPackages, selectedProjectId, metreMinuteId]);

  const cbsPkgSummaryById = useMemo(() => {
    const map = new Map<string, NonNullable<typeof cbsGovernance>['packageSummaries'][number]>();
    cbsGovernance?.packageSummaries.forEach((s) => map.set(s.packageId, s));
    return map;
  }, [cbsGovernance]);

  const switchRowCbsBasis = (row: Partial<MetreRow>, targetBasis: 'PERCENT' | 'QUANTITY') => {
    if (!row.id) return;
    const pkg = findMatchingBreakdownPackage(projectCbsPackages, row.itemCode, (row as any).cbsNodeId);
    const currentIsPct = isBreakdownRowPercentBasis(row, pkg);
    const currentBasis: 'PERCENT' | 'QUANTITY' = currentIsPct ? 'PERCENT' : 'QUANTITY';
    const targetQty = Number(pkg?.targetQty || 100) || 100;
    const convertVal = (v: number | undefined): number | undefined => {
      if (v === undefined || v === null || Number.isNaN(Number(v))) return undefined;
      const num = Number(v);
      if (currentBasis === targetBasis || targetQty <= 0) return num;
      return currentBasis === 'QUANTITY' && targetBasis === 'PERCENT'
        ? Number(((num / targetQty) * 100).toFixed(4))
        : Number(((num / 100) * targetQty).toFixed(4));
    };

    setMetreRowsForm((prev) =>
      prev.map((r) => {
        if (r.id !== row.id) return r;
        const nextPartial = convertVal(Number(r.partialTotal ?? 0)) ?? 0;
        const nextContractor = convertVal(r.contractorTotal);
        const nextConsultant = convertVal(r.consultantTotal);
        const nextEmployer = convertVal(r.employerTotal);
        const nextUnit =
          targetBasis === 'PERCENT'
            ? 'درصد'
            : pkg?.rawUnit && pkg.rawUnit !== '---'
              ? pkg.rawUnit
              : r.unit && r.unit !== 'درصد' && r.unit !== '%' && r.unit !== '٪'
                ? r.unit
                : 'واحد';
        const nextUnitPrice =
          pkg
            ? targetBasis === 'PERCENT'
              ? pkg.pctUnitPrice > 0
                ? pkg.pctUnitPrice
                : r.unitPrice
              : pkg.qtyUnitPrice > 0
                ? pkg.qtyUnitPrice
                : r.unitPrice
            : r.unitPrice;
        return {
          ...r,
          cbsNodeId: pkg?.id || (r as any).cbsNodeId,
          cbsEntryBasis: targetBasis,
          unit: nextUnit,
          unitPrice: nextUnitPrice,
          partialTotal: nextPartial,
          count: nextPartial,
          isManualPartialTotal: true,
          ...(nextContractor !== undefined ? { contractorTotal: nextContractor } : {}),
          ...(nextConsultant !== undefined ? { consultantTotal: nextConsultant } : {}),
          ...(nextEmployer !== undefined ? { employerTotal: nextEmployer } : {}),
        };
      }),
    );
  };

  const duplicateMetreRow = (rowIdx: number) => {
    setMetreRowsForm((prev) => {
      const src = prev[rowIdx];
      if (!src) return prev;
      const cloned: Partial<MetreRow> & { isSearching?: boolean; searchResults?: PriceListItem[] } = {
        ...src,
        id: Math.random().toString(36).substr(2, 9),
        isSearching: false,
        searchResults: [],
        contractorTotal: undefined,
        contractorCount: undefined,
        contractorLength: undefined,
        contractorWidth: undefined,
        contractorHeight: undefined,
        contractorMultiplier: undefined,
        consultantTotal: undefined,
        consultantCount: undefined,
        consultantLength: undefined,
        consultantWidth: undefined,
        consultantHeight: undefined,
        consultantMultiplier: undefined,
        consultantEditedBy: undefined,
        consultantEditedAt: undefined,
        employerTotal: undefined,
        employerCount: undefined,
        employerLength: undefined,
        employerWidth: undefined,
        employerHeight: undefined,
        employerMultiplier: undefined,
        employerEditedBy: undefined,
        employerEditedAt: undefined,
      };
      const next = [...prev];
      next.splice(rowIdx + 1, 0, cloned);
      return next;
    });
  };

  const addSplitRowForSameItem = (rowIdx: number) => {
    const newId = Math.random().toString(36).substr(2, 9);
    setMetreRowsForm((prev) => {
      const src = prev[rowIdx];
      if (!src) return prev;
      const splitRow: Partial<MetreRow> & { isSearching?: boolean; searchResults?: PriceListItem[] } = {
        id: newId,
        projectId: src.projectId || selectedProjectId,
        itemCode: src.itemCode || '',
        description: src.description || '',
        unit: src.unit || '',
        unitPrice: src.unitPrice,
        itemType: src.itemType || 'NORMAL',
        priceListId: src.priceListId,
        independentCoefficient: src.independentCoefficient,
        wbsCode: src.wbsCode,
        wbsTitle: src.wbsTitle,
        locationNote: '',
        count: 1,
        length: 1,
        width: 1,
        height: 1,
        multiplier: 1,
        partialTotal: 1,
        isDeduction: false,
        isManualPartialTotal: false,
        isSearching: false,
        searchResults: [],
      };
      const next = [...prev];
      next.splice(rowIdx + 1, 0, splitRow);
      return next;
    });
    setTimeout(() => {
      const el = document.getElementById(`metre-row-loc-${newId}`) as HTMLInputElement | null;
      if (el) {
        el.focus();
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 45);
  };

  const {
    capByRowId,
    boqPartIndexMap,
    repeatedBoqSummaries,
    uniqueUnapprovedGroups,
    uniqueOver125Groups,
    allGovernanceGroups,
  } = useMemo(() => {
    const formRowIds = new Set(
      metreRowsForm.map((r) => r.id).filter(Boolean) as string[],
    );

    const capMap = new Map<string, ReturnType<typeof computeEstimateCapAndConsumption>>();
    const buckets = new Map<
      string,
      {
        key: string;
        code: string;
        description: string;
        unit: string;
        priceListId?: string;
        itemType?: 'NORMAL' | 'STARRED' | 'INVOICE';
        independentCoefficient?: number;
        unitPrice: number;
        rowIds: string[];
        locations: string[];
        totalFormQty: number;
        firstRowId: string;
      }
    >();

    metreRowsForm.forEach((row) => {
      const rowKey = row.id || '';
      const cap = computeEstimateCapAndConsumption({
        row,
        formRows: metreRowsForm,
        allMetres,
        minutes,
        estimates,
        variations,
        project: currentProject,
        projectId: selectedProjectId,
        editingMinuteId: metreMinuteId || null,
        excludeRowIds: formRowIds,
      });
      if (rowKey) {
        capMap.set(rowKey, cap);
      }

      const normCode = cleanCodeLocal(row.itemCode);
      if (!normCode) return;

      const plKey = String(row.priceListId || 'all').trim();
      const groupKey = `${plKey}::${normCode}`;
      const effectivePrice =
        Number(row.unitPrice || 0) ||
        Number(cap.matchedEstimate?.unitPrice || 0) ||
        Number(cap.matchedBasePriceListUnitPrice || 0);
      const qty = Number(row.partialTotal || 0);
      const loc = (row.locationNote || '').trim();

      const existing = buckets.get(groupKey);
      if (!existing) {
        buckets.set(groupKey, {
          key: groupKey,
          code: (row.itemCode || '').trim(),
          description: (row.description || cap.matchedEstimate?.description || '').trim(),
          unit: (row.unit || cap.matchedEstimate?.unit || '').trim(),
          priceListId: row.priceListId,
          itemType: row.itemType,
          independentCoefficient: row.independentCoefficient,
          unitPrice: effectivePrice,
          rowIds: rowKey ? [rowKey] : [],
          locations: loc ? [loc] : [],
          totalFormQty: qty,
          firstRowId: rowKey,
        });
      } else {
        if (rowKey) existing.rowIds.push(rowKey);
        if (loc && !existing.locations.includes(loc)) existing.locations.push(loc);
        existing.totalFormQty += qty;
        if (!existing.description && row.description) existing.description = row.description.trim();
        if (!existing.unit && row.unit) existing.unit = row.unit.trim();
        if (!existing.unitPrice && effectivePrice > 0) existing.unitPrice = effectivePrice;
      }
    });

    const partMap = new Map<
      string,
      { partIndex: number; partCount: number; groupTotalFormQty: number; groupKey: string }
    >();
    const repeated: Array<{
      key: string;
      code: string;
      description: string;
      unit: string;
      partCount: number;
      locations: string[];
      totalFormQty: number;
      prevExecutedQty: number;
      cumulativeQty: number;
      estQty: number;
      remainingQty: number;
      usagePct: number;
      hasEstimate: boolean;
      over100: boolean;
      over125: boolean;
      isNewUnapprovedItem: boolean;
      isAllowedByBasePriceListClause: boolean;
    }> = [];

    const unapprovedList: MetreVariationRouteGroup[] = [];
    const over125List: MetreVariationRouteGroup[] = [];

    buckets.forEach((b) => {
      const partCount = b.rowIds.length;
      b.rowIds.forEach((rid, idx) => {
        partMap.set(rid, {
          partIndex: idx + 1,
          partCount,
          groupTotalFormQty: b.totalFormQty,
          groupKey: b.key,
        });
      });

      const cap = b.firstRowId ? capMap.get(b.firstRowId) : undefined;
      if (partCount >= 2 && cap) {
        repeated.push({
          key: b.key,
          code: b.code,
          description: b.description,
          unit: b.unit || cap.matchedEstimate?.unit || '',
          partCount,
          locations: b.locations,
          totalFormQty: b.totalFormQty,
          prevExecutedQty: cap.prevExecutedQty,
          cumulativeQty: cap.cumulativeQty,
          estQty: cap.revisedEstimateQty,
          remainingQty: cap.remainingQty,
          usagePct: cap.usagePct,
          hasEstimate: Boolean(cap.matchedEstimate && cap.revisedEstimateQty > 0),
          over100: cap.over100,
          over125: cap.over125,
          isNewUnapprovedItem: cap.isNewUnapprovedItem,
          isAllowedByBasePriceListClause: cap.isAllowedByBasePriceListClause,
        });
      }

      if (!isCbsContract && cap) {
        if (cap.isNewUnapprovedItem) {
          unapprovedList.push({
            code: b.code,
            description: b.description,
            unit: b.unit || 'واحد',
            unitPrice: b.unitPrice,
            priceListId: b.priceListId,
            itemType: b.itemType,
            independentCoefficient: b.independentCoefficient,
            cumulativeQty: cap.cumulativeQty,
            isNewUnapprovedItem: true,
            over125: cap.over125,
          });
        } else if (cap.over125) {
          over125List.push({
            code: b.code,
            description: b.description,
            unit: b.unit || cap.matchedEstimate?.unit || 'واحد',
            unitPrice: b.unitPrice,
            priceListId: b.priceListId,
            itemType: b.itemType,
            independentCoefficient: b.independentCoefficient,
            cumulativeQty: cap.cumulativeQty,
            isNewUnapprovedItem: false,
            over125: true,
          });
        }
      }
    });

    return {
      capByRowId: capMap,
      boqPartIndexMap: partMap,
      repeatedBoqSummaries: repeated,
      uniqueUnapprovedGroups: unapprovedList,
      uniqueOver125Groups: over125List,
      allGovernanceGroups: [...unapprovedList, ...over125List],
    };
  }, [
    metreRowsForm,
    allMetres,
    minutes,
    estimates,
    variations,
    currentProject,
    selectedProjectId,
    metreMinuteId,
    isCbsContract,
  ]);

  const handleRouteGroups = (groups: MetreVariationRouteGroup[]) => {
    if (onRouteToVariation) {
      onRouteToVariation(groups);
    } else if (onNavigateToVariations) {
      onNavigateToVariations();
    }
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = await parseRizMetrehExcelFile(file, {
        estimates,
        project: currentProject,
        projectId: selectedProjectId,
        isBreakdownContract: isCbsContract,
      });
      if (parsed.rows.length === 0) {
        onImportMessage?.('هیچ ردیف معتبری در فایل اکسل یافت نشد.', 'error');
        return;
      }
      setMetreRowsForm((prev) => {
        const isSingleBlank =
          prev.length === 1 &&
          !(prev[0].itemCode || '').trim() &&
          !(prev[0].description || '').trim();
        return isSingleBlank ? parsed.rows : [...prev, ...parsed.rows];
      });
      const notes: string[] = [];
      if (parsed.basePriceListMatchedCodes.length > 0) {
        notes.push(
          `${parsed.basePriceListMatchedCodes.length.toLocaleString('fa-IR')} کد از فهرست‌بهای پایه قرارداد (مجاز)`,
        );
      }
      if (parsed.unmatchedCodes.length > 0) {
        notes.push(
          `${parsed.unmatchedCodes.length.toLocaleString('fa-IR')} کد خارج از برآورد اولیه`,
        );
      }
      const extraNote = notes.length > 0 ? ` (${notes.join(' · ')})` : '';
      onImportMessage?.(
        `${parsed.rows.length.toLocaleString('fa-IR')} ردیف ریزمتره با موفقیت از اکسل وارد شد${extraNote}.`,
        'success',
      );
    } catch {
      onImportMessage?.('خطا در خواندن فایل اکسل؛ لطفاً ساختار فایل نمونه را بررسی نمایید.', 'error');
    }
  };

  return (
    <div className="space-y-10 animate-fadeIn text-right">
      <div className="bg-white p-8 rounded-[2.5rem] border border-slate-200 shadow-sm flex flex-col md:flex-row items-center gap-8 relative overflow-hidden group">
        <div className="absolute top-0 right-0 w-2 h-full bg-emerald-500 opacity-20 group-hover:opacity-100 transition-opacity"></div>
        <div className="p-5 bg-emerald-50 text-emerald-600 rounded-[1.8rem] shadow-inner">
          <LinkIcon size={32} />
        </div>
        <div className="flex-1 space-y-2 text-right">
          <label className="text-[10px] font-black text-slate-400 mr-2 uppercase tracking-widest">تخصیص هوشمند به صورت‌جلسه مرجع</label>
          <select
            value={metreMinuteId}
            onChange={e => setMetreMinuteId(e.target.value)}
            className="w-full py-4 px-6 bg-slate-50 border border-slate-100 rounded-2xl text-sm font-black text-slate-800 outline-none focus:bg-white focus:border-emerald-500 transition-all cursor-pointer"
          >
            <option value="">بدون تخصیص (آزاد - بعداً تخصیص یابد)</option>
            {minutes.filter(m => m.projectId === selectedProjectId && !(m as any).isArchived && ((currentUser ? WorkflowService.canEdit(m, currentUser) : false) || (metreMinuteId === m.id))).map(m => (
              <option key={m.id} value={m.id}>صورت‌جلسه شماره {m.number} - {m.date} ({m.description.substring(0, 45)}{m.description.length > 45 ? '...' : ''})</option>
            ))}
          </select>
        </div>
        <div className="hidden xl:block max-w-[220px] text-[10px] text-slate-500 font-bold leading-relaxed border-r border-slate-100 pr-6 text-right">
          <div>ردیف‌های ثبت شده در این فرم: <span className="font-black text-slate-900 tabular-nums">{metreRowsForm.length.toLocaleString('fa-IR')} ردیف</span></div>
          <div className="mt-1 text-slate-400">احجام این بخش مستقیماً کارکرد صورت‌جلسه مرجع را تشکیل می‌دهند.</div>
        </div>
      </div>

      {/* Contractual Governance Banner: Unapproved New Prices & Article 29 (>125%) */}
      {!isCbsContract && allGovernanceGroups.length > 0 && (
        <div className="p-5 rounded-3xl bg-amber-50/90 border border-amber-300/90 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 shadow-sm">
          <div className="flex items-start gap-3.5 text-right">
            <div className="p-2.5 rounded-2xl bg-amber-100 text-amber-800 shrink-0 mt-0.5">
              <AlertTriangle size={20} />
            </div>
            <div className="space-y-1">
              <div className="text-xs font-black text-amber-950">
                کنترل حاکمیتی ماده ۲۹ و قیمت جدید در این فرم ریزمتره
              </div>
              <div className="text-[11px] font-bold text-amber-900/90 leading-relaxed flex flex-wrap items-center gap-x-3 gap-y-1">
                {uniqueUnapprovedGroups.length > 0 && (
                  <span>
                    • <strong className="font-black tabular-nums">{uniqueUnapprovedGroups.length.toLocaleString('fa-IR')}</strong> کد خارج از برآورد نیازمند تصویب قیمت جدید (
                    <span className="font-black">{uniqueUnapprovedGroups.map((g) => g.code).join('، ')}</span>)
                  </span>
                )}
                {uniqueOver125Groups.length > 0 && (
                  <span>
                    • <strong className="font-black tabular-nums">{uniqueOver125Groups.length.toLocaleString('fa-IR')}</strong> کد با عبور از سقف ۱۲۵٪ برآورد پیمان (
                    <span className="font-black">{uniqueOver125Groups.map((g) => g.code).join('، ')}</span>)
                  </span>
                )}
              </div>
            </div>
          </div>
          {(onRouteToVariation || onNavigateToVariations) && (
            <button
              type="button"
              onClick={() => handleRouteGroups(allGovernanceGroups)}
              className="shrink-0 inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-stone-900 text-amber-400 hover:bg-black text-xs font-black shadow-md transition-all active:scale-95 cursor-pointer"
            >
              <ArrowLeftCircle size={16} />
              ارسال خودکار به فرم تغییر مقادیر / قیمت جدید
            </button>
          )}
        </div>
      )}

      {/* CBS Breakdown Governance Banner */}
      {isCbsContract && cbsGovernance && (cbsGovernance.hasOverCap || cbsGovernance.hasUnmatched) && (
        <div className="p-5 rounded-3xl bg-amber-50/90 border border-amber-300/90 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 shadow-sm">
          <div className="flex items-start gap-3.5 text-right">
            <div className="p-2.5 rounded-2xl bg-amber-100 text-amber-800 shrink-0 mt-0.5">
              <AlertTriangle size={20} />
            </div>
            <div className="space-y-1">
              <div className="text-xs font-black text-amber-950">
                {isCostPlusContract
                  ? 'کنترل سقف برآورد ساختار شکست (مدیریت پیمان)'
                  : 'کنترل سقف قراردادی ۱۰۰٪ بسته‌های کاری ساختار شکست'}
              </div>
              <div className="text-[11px] font-bold text-amber-900/90 leading-relaxed flex flex-wrap items-center gap-x-3 gap-y-1">
                {cbsGovernance.hasOverCap && (
                  <span>
                    • <strong className="font-black tabular-nums">{cbsGovernance.overCapPackages.length.toLocaleString('fa-IR')}</strong> بسته کاری بالای ۱۰۰٪ سقف مصوب (
                    <span className="font-black">{cbsGovernance.overCapPackages.slice(0, 4).map((p) => `${p.code}: ${p.cumulativePct.toFixed(1)}٪`).join('، ')}</span>)
                  </span>
                )}
                {cbsGovernance.hasUnmatched && (
                  <span>
                    • <strong className="font-black tabular-nums">{cbsGovernance.unmatchedCodes.length.toLocaleString('fa-IR')}</strong> کد خارج از ساختار شکست مبنا (
                    <span className="font-black">{cbsGovernance.unmatchedCodes.slice(0, 4).join('، ')}</span>)
                  </span>
                )}
              </div>
            </div>
          </div>
          {onNavigateToVariations && (
            <button
              type="button"
              onClick={onNavigateToVariations}
              className="shrink-0 inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-stone-900 text-amber-400 hover:bg-black text-xs font-black shadow-md transition-all active:scale-95 cursor-pointer"
            >
              <ArrowLeftCircle size={16} />
              مدیریت تغییر مقادیر / الحاقیه
            </button>
          )}
        </div>
      )}

      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6">
          <h4 className="text-sm font-black text-slate-800 uppercase flex items-center gap-3"><List size={22} className="text-blue-600" /> لیست آیتم‌های ریزمتره و احجام کارگاهی</h4>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleExcelUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => excelInputRef.current?.click()}
              className="flex items-center gap-2 bg-emerald-50 text-emerald-800 border border-emerald-200 px-4 py-3 rounded-2xl text-xs font-black hover:bg-emerald-100 transition-all cursor-pointer"
              title="ورود دسته‌ای ردیف‌های ریزمتره از فایل اکسل"
            >
              <FileSpreadsheet size={16} /> ورود از اکسل
            </button>
            <button
              type="button"
              onClick={() =>
                downloadRizMetrehSampleExcel(
                  currentProject?.title || currentProject?.name,
                  isCbsContract,
                )
              }
              className="flex items-center gap-1.5 bg-white text-slate-600 border border-slate-200 px-3.5 py-3 rounded-2xl text-xs font-bold hover:bg-slate-50 hover:text-slate-900 transition-all cursor-pointer"
              title="دانلود فایل نمونه استاندارد اکسل ریزمتره"
            >
              <Download size={15} /> نمونه اکسل
            </button>
            <button
              type="button"
              onClick={addMetreRow}
              className="flex items-center gap-3 bg-slate-900 text-white px-8 py-3 rounded-2xl text-xs font-black hover:bg-black transition-all shadow-xl active:scale-95 group/add cursor-pointer"
            >
              <PlusCircle size={20} className="group-hover/add:rotate-90 transition-transform duration-500" /> افزودن ردیف جدید
            </button>
          </div>
        </div>

        <div className="space-y-6">
          {metreRowsForm.map((row, idx) => {
            const isDeductionRow =
              Boolean(row.isDeduction) ||
              Number(row.multiplier || 1) < 0 ||
              Number(row.partialTotal || 0) < 0;

            const normCode = cleanCodeLocal(row.itemCode);
            const capAnalysis =
              (row.id ? capByRowId.get(row.id) : undefined) ||
              computeEstimateCapAndConsumption({
                row,
                formRows: metreRowsForm,
                allMetres,
                minutes,
                estimates,
                variations,
                project: currentProject,
                projectId: selectedProjectId,
                editingMinuteId: metreMinuteId || null,
              });
            const partInfo = row.id ? boqPartIndexMap.get(row.id) : undefined;
            const isMultiPartRow = Boolean(partInfo && partInfo.partCount >= 2);
            const isMissingMultiPartLocation =
              isMultiPartRow && !(row.locationNote || '').trim();
            const matchedEst = capAnalysis.matchedEstimate;
            const prevExecutedQty = capAnalysis.prevExecutedQty;
            const estQty = capAnalysis.revisedEstimateQty;
            const cumulativeWithThisForm = capAnalysis.cumulativeQty;
            const remainingQty = capAnalysis.remainingQty;
            const usagePct = capAnalysis.usagePct;
            const effectiveUnitPrice =
              Number(row.unitPrice || 0) ||
              Number(matchedEst?.unitPrice || 0) ||
              Number(capAnalysis.matchedBasePriceListUnitPrice || 0);

            const singleRowRouteGroup: MetreVariationRouteGroup = {
              code: (row.itemCode || '').trim(),
              description: (row.description || matchedEst?.description || '').trim(),
              unit: (row.unit || matchedEst?.unit || 'واحد').trim(),
              unitPrice: effectiveUnitPrice,
              priceListId: row.priceListId,
              itemType: row.itemType,
              independentCoefficient: row.independentCoefficient,
              cumulativeQty: cumulativeWithThisForm,
              isNewUnapprovedItem: capAnalysis.isNewUnapprovedItem,
              over125: capAnalysis.over125,
            };

            return (
              <div
                key={row.id}
                className={`bg-white p-8 rounded-[3rem] border shadow-xl relative group/row animate-slideLeft transition-all ${
                  isDeductionRow
                    ? "border-rose-300 bg-rose-50/10 hover:border-rose-400"
                    : isMultiPartRow
                      ? "border-sky-300/90 hover:border-sky-400"
                      : "border-slate-200 hover:border-blue-300"
                }`}
                style={{ animationDelay: `${idx * 0.05}s` }}
              >
                <div className="absolute top-6 left-6 flex items-center gap-1.5 opacity-80 group-hover/row:opacity-100 transition-all z-10">
                  {normCode && (
                    <button
                      type="button"
                      onClick={() => addSplitRowForSameItem(idx)}
                      className="inline-flex items-center gap-1 px-3 py-2 text-[10px] font-black text-sky-700 bg-sky-50 border border-sky-200 hover:bg-sky-600 hover:text-white rounded-2xl transition-all cursor-pointer"
                      title="ثبت بخش جدید برای همین کد آیتم (مثلاً محل اجرا یا تراز دیگر با ابعاد تازه)"
                    >
                      <Layers size={14} />
                      <span>+ بخش</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => duplicateMetreRow(idx)}
                    className="p-2 text-slate-400 hover:text-amber-700 hover:bg-amber-50 rounded-2xl transition-all cursor-pointer"
                    title="تکثیر کامل این ردیف ریزمتره با ابعاد فعلی"
                  >
                    <Copy size={19} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (metreRowsForm.length > 1) setMetreRowsForm(metreRowsForm.filter(r => r.id !== row.id));
                    }}
                    className="p-2 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-2xl transition-all cursor-pointer"
                    title="حذف این ردیف ریزمتره"
                  >
                    <MinusCircle size={20} />
                  </button>
                </div>

                <div className="flex flex-wrap justify-start mb-6 gap-3 items-center border-b border-slate-100 pb-6 pl-40">
                  <span className="px-3 py-1.5 rounded-xl bg-slate-900 text-amber-400 text-[10px] font-black tabular-nums">
                    ردیف {(idx + 1).toLocaleString('fa-IR')}
                  </span>

                  {isMultiPartRow && partInfo && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-black tabular-nums">
                      <Layers size={12} className="text-sky-600" />
                      <span>
                        بخش {partInfo.partIndex.toLocaleString('fa-IR')} از {partInfo.partCount.toLocaleString('fa-IR')}
                      </span>
                      <span className="text-sky-300">|</span>
                      <span>
                        جمع این فرم: {partInfo.groupTotalFormQty.toLocaleString('fa-IR', { maximumFractionDigits: 3 })} {row.unit || ''}
                      </span>
                    </span>
                  )}

                  {/* Addition (+) vs Deduction (-) Toggle */}
                  <div className="flex gap-1 p-1 bg-slate-100 rounded-2xl border border-slate-200">
                    <button
                      type="button"
                      onClick={() => {
                        updateMetreRowField(row.id!, 'isDeduction', false);
                        if (Number(row.multiplier || 1) < 0) {
                          updateMetreRowField(row.id!, 'multiplier', Math.abs(Number(row.multiplier || 1)));
                        } else if (row.isManualPartialTotal && Number(row.partialTotal || 0) < 0) {
                          updateMetreRowField(row.id!, 'partialTotal', Math.abs(Number(row.partialTotal || 0)));
                        }
                      }}
                      className={`px-3.5 py-1.5 rounded-xl text-[10px] font-black transition-all inline-flex items-center gap-1 ${
                        !isDeductionRow
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Plus size={12} />
                      <span>اضافه به کار</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateMetreRowField(row.id!, 'isDeduction', true);
                        const curMult = Number(row.multiplier || 1);
                        if (curMult > 0) {
                          updateMetreRowField(row.id!, 'multiplier', -Math.abs(curMult));
                        } else if (row.isManualPartialTotal && Number(row.partialTotal || 0) > 0) {
                          updateMetreRowField(row.id!, 'partialTotal', -Math.abs(Number(row.partialTotal || 0)));
                        }
                      }}
                      className={`px-3.5 py-1.5 rounded-xl text-[10px] font-black transition-all inline-flex items-center gap-1 ${
                        isDeductionRow
                          ? 'bg-rose-600 text-white shadow-sm'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <Minus size={12} />
                      <span>کسر جزء (بازشو / کسورات)</span>
                    </button>
                  </div>

                  {isCbsContract ? (
                    (() => {
                      const rowPkg = findMatchingBreakdownPackage(
                        projectCbsPackages,
                        row.itemCode,
                        (row as any).cbsNodeId,
                      );
                      const rowIsPct = isBreakdownRowPercentBasis(row, rowPkg);
                      return (
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-2 bg-indigo-50 border border-indigo-100 px-3.5 py-1.5 rounded-2xl">
                            <span className="text-[10px] font-black text-indigo-700">
                              {currentProject?.contractType === "LUMP_SUM"
                                ? "📊 قرارداد سرجمع (Lump Sum): بدون ضریب فهرست‌بها"
                                : currentProject?.contractType === "COST_PLUS"
                                  ? "📊 قرارداد مدیریت پیمان (Cost-Plus): محاسبه بر اساس ساختار شکست"
                                  : "📊 قرارداد ساختار شکست (CBS): بدون ضریب و بر پایه گره‌های ساختار"}
                            </span>
                          </div>
                          <div className="flex gap-1 p-1 bg-slate-100 rounded-2xl border border-slate-200">
                            <button
                              type="button"
                              onClick={() => switchRowCbsBasis(row, 'PERCENT')}
                              className={`px-3 py-1 rounded-xl text-[10px] font-black transition-all ${
                                rowIsPct ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-800'
                              }`}
                            >
                              ٪ درصدی
                            </button>
                            <button
                              type="button"
                              onClick={() => switchRowCbsBasis(row, 'QUANTITY')}
                              className={`px-3 py-1 rounded-xl text-[10px] font-black transition-all ${
                                !rowIsPct ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-500 hover:text-slate-800'
                              }`}
                            >
                              مقداری
                            </button>
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <>
                      <div className="flex gap-2 p-1.5 bg-slate-100 rounded-2xl border border-slate-200">
                        {[
                          { id: 'NORMAL', label: 'فهرست‌بها' },
                          { id: 'STARRED', label: 'ستاره‌دار' },
                          { id: 'INVOICE', label: 'فاکتوری' }
                        ].map(type => (
                          <button
                            key={type.id}
                            type="button"
                            onClick={() => updateMetreRowField(row.id!, 'itemType', type.id)}
                            className={`px-4 py-2 rounded-xl text-[10px] font-black transition-all ${
                              (row.itemType || 'NORMAL') === type.id 
                                ? 'bg-blue-600 text-white shadow-md' 
                                : 'text-slate-400 hover:text-slate-600'
                            }`}
                          >
                            {type.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-2xl border border-slate-200">
                        <span className="text-[10px] font-black text-slate-400 mr-1">فهرست بها مرجع:</span>
                        <select
                          value={row.priceListId || 'all'}
                          onChange={e => {
                            updateMetreRowField(row.id!, 'priceListId', e.target.value);
                            if (row.itemCode) {
                              handleMetreCodeSearch(row.id!, row.itemCode, e.target.value);
                            }
                          }}
                          className="p-1 px-2 bg-white border border-slate-100 rounded-xl text-[10px] font-black outline-none text-right cursor-pointer"
                        >
                          <option value="all">🔍 تمامی فهارس بها</option>
                          {currentProject?.priceLists?.map((pl: any) => (
                            <option key={pl.id} value={pl.id}>
                              {pl.title} ({pl.year})
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Operational WBS Work Package Selector (بسته کاری اجرایی WBS) */}
                      {(() => {
                        const wbsList: any[] = currentProject?.wbsScheduleMapping || currentProject?.cbsMapping || [];
                        if (wbsList.length === 0) return null;
                        const autoMatchedWbs = row.itemCode
                          ? wbsList.find((w: any) =>
                              Array.isArray(w.mappedBoqCodes) &&
                              w.mappedBoqCodes.some((c: string) => cleanCodeLocal(c) === normCode)
                            )
                          : undefined;
                        const effectiveWbsCode = row.wbsCode || autoMatchedWbs?.cbsCode || '';

                        return (
                          <div className="flex items-center gap-2 bg-indigo-50/70 p-1.5 rounded-2xl border border-indigo-200/80">
                            <span className="text-[10px] font-black text-indigo-700 mr-1">بسته کاری WBS:</span>
                            <select
                              value={effectiveWbsCode}
                              onChange={e => {
                                const chosenCode = e.target.value;
                                const chosenObj = wbsList.find((w: any) => w.cbsCode === chosenCode);
                                updateMetreRowField(row.id!, 'wbsCode', chosenCode);
                                updateMetreRowField(row.id!, 'wbsTitle', chosenObj?.description || '');
                              }}
                              className="p-1 px-2 bg-white border border-indigo-100 rounded-xl text-[10px] font-black text-indigo-900 outline-none text-right cursor-pointer max-w-[230px]"
                              title="تخصیص این ریزمتره به فعالیت اجرایی ساختار شکست کار (سیویل / مکانیکال / الکتریکال) جهت محاسبه خودکار پیشرفت واقعی در کنترل پروژه"
                            >
                              <option value="">🔗 خودکار بر اساس نگاشت WBS</option>
                              {wbsList.map((w: any, wIdx: number) => (
                                <option key={`${w.cbsCode}_${wIdx}`} value={w.cbsCode}>
                                  {w.cbsCode} — {w.description}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })()}
                      
                      {row.itemType !== 'NORMAL' && (
                        <div className="flex items-center gap-4 animate-fadeIn">
                          <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-2">
                             <span className="text-[10px] font-black text-amber-700">ضریب اختصاصی:</span>
                             <input
                               type="number"
                               step="0.01"
                               value={row.independentCoefficient || ''}
                               onChange={e => updateMetreRowField(row.id!, 'independentCoefficient', e.target.value)}
                               className="w-16 bg-white border border-amber-200 rounded-xl py-1 text-center text-xs font-black outline-none focus:ring-2 focus:ring-amber-400"
                               placeholder="1.00"
                             />
                          </div>
                          <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-2">
                             <span className="text-[10px] font-black text-emerald-700">بهای واحد (ریال):</span>
                             <input
                               type="text"
                               value={row.unitPrice ? Number(row.unitPrice).toLocaleString('fa-IR') : ''}
                               onChange={e => {
                                 const cleanVal = e.target.value
                                   .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
                                   .replace(/[^0-9]/g, '');
                                 const numericVal = cleanVal ? parseInt(cleanVal, 10) : 0;
                                 updateMetreRowField(row.id!, 'unitPrice', numericVal);
                               }}
                               className="w-36 bg-white border border-emerald-200 rounded-xl py-1 px-3 text-center text-xs font-black outline-none focus:ring-2 focus:ring-emerald-400"
                               placeholder="ریال"
                             />
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                  <div className="md:col-span-3 space-y-2 relative">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                      <Hash size={14} /> {isCbsContract ? "کد ساختار شکست (CBS)" : "کد آیتم فهرست‌بها"}
                    </label>
                    <div className="relative group/input">
                      <input
                        required
                        value={row.itemCode || ''}
                        onChange={e => handleMetreCodeSearch(row.id!, e.target.value, row.priceListId)}
                        className="w-full px-5 py-4 bg-slate-50 border border-transparent rounded-2xl text-xs font-black text-blue-600 focus:bg-white focus:border-blue-500 focus:ring-4 focus:ring-blue-50 transition-all shadow-inner"
                        placeholder={isCbsContract ? "جستجوی کد یا شرح بسته کاری CBS..." : (row.itemType || 'NORMAL') === 'NORMAL' ? "جستجوی کد یا شرح آیتم..." : "ورود کد ردیف..."}
                      />
                      {(row.itemType || 'NORMAL') === 'NORMAL' && row.isSearching && row.searchResults && row.searchResults.length > 0 && (
                        <div className="absolute top-full right-0 w-[min(90vw,640px)] mt-3 bg-white border border-slate-200 rounded-[2.5rem] shadow-2xl z-[150] overflow-hidden animate-slideDown border-t-4 border-t-blue-600">
                          <div className="p-2.5 bg-slate-50 text-[9px] font-black text-slate-500 uppercase pr-4 flex justify-between items-center">
                            <span>{isCbsContract ? "فعالیت‌ها و بسته‌های کاری ساختار شکست" : "آیتم‌های پیشنهادی برآورد و فهرست‌بها"}</span>
                            <span className="text-slate-400 pl-3">{row.searchResults.length.toLocaleString('fa-IR')} مورد</span>
                          </div>
                          <div className="max-h-64 overflow-y-auto custom-scrollbar">
                            {row.searchResults.map((item, i) => (
                              <div key={i} onClick={() => selectMetreItem(row.id!, item)} className="p-4 hover:bg-blue-50 cursor-pointer border-b last:border-0 flex items-start gap-4 transition-colors group/item">
                                <span className="shrink-0 bg-blue-50 text-blue-600 px-3 py-1.5 rounded-xl font-black text-[10px] border border-blue-100 group-hover/item:bg-blue-600 group-hover/item:text-white transition-all text-center min-w-[80px]">{item.code}</span>
                                <div className="flex-1 text-right">
                                  <span className="text-[11px] font-bold text-slate-700 block leading-relaxed group-hover/item:text-blue-900">{item.description}</span>
                                  <div className="flex flex-wrap items-center gap-3 mt-1.5">
                                    <span className="text-[9px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">واحد: {item.unit}</span>
                                    {item.price > 0 && (
                                      <span className="text-[9px] font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                                        بهای واحد: {Number(item.price).toLocaleString('fa-IR')} ریال
                                      </span>
                                    )}
                                    {item.priceListTitle && (
                                      <span className="text-[9px] font-black text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md">
                                        📘 {item.priceListTitle}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="md:col-span-5 space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                      {isCbsContract ? 'شرح بسته کاری / فعالیت ساختار شکست' : 'شرح رسمی ردیف فهرست‌بها'}
                    </label>
                    <input
                      required
                      value={row.description || ''}
                      onChange={e => updateMetreRowField(row.id!, 'description', e.target.value)}
                      className="w-full px-5 py-4 bg-slate-50 border border-transparent rounded-2xl text-xs font-bold text-slate-800 focus:bg-white focus:border-blue-500 transition-all shadow-inner"
                    />
                  </div>
                  <div className="md:col-span-2 space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
                      <MapPin size={12} /> شرح جزئی / محل
                      {isMissingMultiPartLocation && (
                        <span className="text-[9px] text-amber-600 font-black mr-1">(الزامی برای تفکیک بخش)</span>
                      )}
                    </label>
                    <input
                      id={`metre-row-loc-${row.id}`}
                      value={row.locationNote || ''}
                      onChange={e => updateMetreRowField(row.id!, 'locationNote', e.target.value)}
                      className={`w-full px-4 py-4 rounded-2xl text-[11px] font-bold text-slate-700 focus:bg-white transition-all shadow-inner ${
                        isMissingMultiPartLocation
                          ? 'bg-amber-100/70 border-2 border-amber-400 ring-2 ring-amber-200/70 focus:border-amber-600'
                          : 'bg-amber-50/50 border border-amber-200/70 focus:border-amber-500'
                      }`}
                      placeholder={
                        isMultiPartRow
                          ? 'محل این بخش (مثلاً فنداسیون A)...'
                          : 'مثلاً محور A-B تراز +3.2'
                      }
                    />
                  </div>
                  <div className="md:col-span-2 space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest text-center block">واحد</label>
                    <input
                      value={row.unit || ''}
                      onChange={e => updateMetreRowField(row.id!, 'unit', e.target.value)}
                      className="w-full px-5 py-4 bg-blue-50 text-blue-600 rounded-2xl text-xs font-black text-center shadow-inner border border-blue-100 outline-none focus:bg-white focus:border-blue-400 transition-all"
                      placeholder="واحد"
                    />
                  </div>
                </div>

                {/* Live CBS Package Progress & Cap Status Bar */}
                {isCbsContract && (row.itemCode || (row as any).cbsNodeId) && (() => {
                  const matchedPkg = findMatchingBreakdownPackage(
                    projectCbsPackages,
                    row.itemCode,
                    (row as any).cbsNodeId,
                  );
                  if (!matchedPkg) {
                    return (
                      <div className="mt-4 p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-3 text-[10px]">
                        <span className="font-black text-amber-800 inline-flex items-center gap-1.5">
                          <AlertTriangle size={13} />
                          این کد در درخت ساختار شکست مصوب پروژه یافت نشد (نیازمند اصلاح کد یا تصویب تغییر مقادیر)
                        </span>
                      </div>
                    );
                  }
                  const summary = cbsPkgSummaryById.get(matchedPkg.id);
                  const prevPct = summary ? (summary.approvedPrevRatio + summary.inReviewPrevRatio) * 100 : 0;
                  const cumPct = summary ? summary.cumulativePct : 0;
                  const remainingPct = 100 - cumPct;
                  const rowIsPct = isBreakdownRowPercentBasis(row, matchedPkg);
                  const rowQtyVal = Number(row.partialTotal || 0);
                  const rowAmt =
                    rowQtyVal *
                    (Number(row.unitPrice || 0) ||
                      (rowIsPct ? matchedPkg.pctUnitPrice : matchedPkg.qtyUnitPrice));
                  return (
                    <div className="mt-4 p-3.5 rounded-2xl bg-indigo-50/50 border border-indigo-200/80 flex flex-wrap items-center justify-between gap-4 text-[10px]">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="font-bold text-slate-600">
                          بودجه بسته:{" "}
                          <strong className="font-black text-slate-900 tabular-nums">
                            {Math.round(matchedPkg.budget).toLocaleString('fa-IR')} {currentProject?.currency || 'ریال'}
                          </strong>
                        </span>
                        <span className="text-slate-300">|</span>
                        <span className="font-bold text-slate-600">
                          وزن پیمان:{" "}
                          <strong className="font-black text-indigo-700 tabular-nums">
                            {matchedPkg.weightPercent.toFixed(2)}٪
                          </strong>
                        </span>
                        <span className="text-slate-300">|</span>
                        <span className="font-bold text-slate-600">
                          پیشرفت قبلی:{" "}
                          <strong className="font-black text-slate-800 tabular-nums">
                            {prevPct.toFixed(1)}٪
                          </strong>
                        </span>
                        <span className="text-slate-300">|</span>
                        <span className="font-bold text-slate-600">
                          تجمعی:{" "}
                          <strong className="font-black text-emerald-700 tabular-nums">
                            {cumPct.toFixed(1)}٪
                          </strong>
                        </span>
                        <span className="text-slate-300">|</span>
                        <span className="font-bold text-slate-600">
                          مبلغ ردیف:{" "}
                          <strong className={`font-black tabular-nums ${rowAmt < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                            {Math.round(rowAmt).toLocaleString('fa-IR')}
                          </strong>
                        </span>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-xl font-black inline-flex items-center gap-1 tabular-nums ${
                          summary?.isOverCap && !isCostPlusContract
                            ? 'bg-rose-100 text-rose-700 border border-rose-200'
                            : cumPct >= 99.9
                              ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                              : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {summary?.isOverCap && !isCostPlusContract ? (
                          <>
                            <AlertTriangle size={12} /> عبور از سقف ۱۰۰٪ ({cumPct.toFixed(1)}٪)
                          </>
                        ) : (
                          <>
                            <CheckCircle size={12} /> مانده بسته: {Math.max(0, remainingPct).toFixed(1)}٪
                          </>
                        )}
                      </span>
                    </div>
                  );
                })()}

                {/* Live BoQ Quota & Price Status Bar */}
                {row.itemCode && !isCbsContract && (
                  <div className="mt-4 p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-4 text-[10px]">
                    <div className="flex flex-wrap items-center gap-4">
                      <span className="font-bold text-slate-500">
                        بهای واحد پایه:{" "}
                        <strong className="font-black text-slate-900">
                          {effectiveUnitPrice > 0 ? `${effectiveUnitPrice.toLocaleString('fa-IR')} ریال` : 'ثبت نشده'}
                        </strong>
                      </span>
                      <span className="text-slate-300">|</span>
                      <span className="font-bold text-slate-500">
                        مقدار برآورد پیمان:{" "}
                        <strong className="font-black text-blue-700">
                          {matchedEst ? `${estQty.toLocaleString('fa-IR')} ${row.unit || matchedEst.unit || ''}` : 'فاقد ردیف برآورد (جدید/مازاد)'}
                        </strong>
                      </span>
                      <span className="text-slate-300">|</span>
                      <span className="font-bold text-slate-500">
                        کارکرد قبلی:{" "}
                        <strong className="font-black text-slate-800">
                          {prevExecutedQty.toLocaleString('fa-IR')}
                        </strong>
                      </span>
                      <span className="text-slate-300">|</span>
                      <span className="font-bold text-slate-500">
                        تجمعی با این فرم:{" "}
                        <strong className="font-black text-emerald-700">
                          {cumulativeWithThisForm.toLocaleString('fa-IR')}
                        </strong>
                      </span>
                    </div>

                    {matchedEst && estQty > 0 ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-1 rounded-xl font-black flex items-center gap-1 ${
                            capAnalysis.over125
                              ? 'bg-rose-100 text-rose-700 border border-rose-200'
                              : capAnalysis.over100
                                ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {capAnalysis.over100 ? <AlertTriangle size={12} /> : <CheckCircle size={12} />}
                          تحقق برآورد: {usagePct.toFixed(1)}%
                          {capAnalysis.over125
                            ? ' (عبور از سقف ۱۲۵٪ ماده ۲۹)'
                            : remainingQty >= 0
                              ? ` (مانده: ${remainingQty.toLocaleString('fa-IR')})`
                              : ` (مازاد بر برآورد: ${Math.abs(remainingQty).toLocaleString('fa-IR')})`}
                        </span>
                        {capAnalysis.over125 && (onRouteToVariation || onNavigateToVariations) && (
                          <button
                            type="button"
                            onClick={() => handleRouteGroups([singleRowRouteGroup])}
                            className="px-2.5 py-1 rounded-xl font-black bg-stone-900 text-amber-400 hover:bg-black transition-colors cursor-pointer"
                          >
                            ثبت تغییر مقادیر (ماده ۲۹)
                          </button>
                        )}
                      </div>
                    ) : capAnalysis.isAllowedByBasePriceListClause ? (
                      <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-sky-900">
                        <CheckCircle size={13} className="text-sky-600 shrink-0" />
                        <span>
                          فهرست‌بهای پایه قرارداد (مجاز طبق شرط پیمان
                          {capAnalysis.matchedBasePriceListTitle
                            ? ` · ${capAnalysis.matchedBasePriceListTitle}`
                            : ''}
                          )
                        </span>
                        {capAnalysis.unbudgetedBasePolicy === 'ALLOW_WITH_ARTICLE29_TRACKING' && (
                          <span className="text-stone-500">· پایش سقف ۲۵٪ ماده ۲۹</span>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-1 rounded-xl font-black bg-amber-50 text-amber-800 border border-amber-200 inline-flex items-center gap-1">
                          <AlertTriangle size={12} />
                          {capAnalysis.isNewUnapprovedItem
                            ? 'فاقد مصوبه قیمت جدید (بند ج ماده ۲۹)'
                            : 'آیتم خارج از برآورد اولیه / ردیف جدید'}
                        </span>
                        {capAnalysis.isNewUnapprovedItem && (onRouteToVariation || onNavigateToVariations) && (
                          <button
                            type="button"
                            onClick={() => handleRouteGroups([singleRowRouteGroup])}
                            className="px-2.5 py-1 rounded-xl font-black bg-stone-900 text-amber-400 hover:bg-black transition-colors cursor-pointer"
                          >
                            ارجاع به تغییر مقادیر
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 md:grid-cols-6 gap-6 mt-6 p-6 bg-slate-50/50 rounded-[2rem] border border-slate-100 shadow-inner group-hover/row:bg-white transition-colors duration-500">
                  {[
                    { f: 'count', l: 'تعداد' },
                    { f: 'length', l: 'طول' },
                    { f: 'width', l: 'عرض' },
                    { f: 'height', l: 'ارتفاع / ضخامت' },
                    { f: 'multiplier', l: isDeductionRow ? 'ضریب (منفی کسر)' : 'ضریب' }
                  ].map(dim => (
                    <div key={dim.f} className="space-y-2">
                      <label className="text-[9px] font-black text-slate-400 block text-center uppercase tracking-widest">{dim.l}</label>
                      <input
                        type="number"
                        step="any"
                        value={(row as any)[dim.f] ?? ''}
                        onChange={e => updateMetreRowField(row.id!, dim.f as any, e.target.value)}
                        className={`w-full p-3 bg-white border rounded-xl text-center text-sm font-black outline-none focus:ring-4 transition-all ${
                          dim.f === 'multiplier' && isDeductionRow
                            ? 'border-rose-300 text-rose-700 focus:border-rose-500 focus:ring-rose-50'
                            : 'border-slate-200 focus:border-blue-500 focus:ring-blue-50'
                        }`}
                      />
                    </div>
                  ))}
                  <div className="space-y-2 md:col-span-1 flex flex-col justify-end">
                    <label className="text-[8px] font-black text-slate-400 text-center uppercase mb-2">
                      {isDeductionRow ? 'جمع جزء (کسر -)' : 'جمع جزء (مقدار)'}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={row.partialTotal ?? ''}
                      onChange={e => updateMetreRowField(row.id!, 'partialTotal', e.target.value)}
                      className={`w-full p-3 rounded-xl text-center text-sm font-black shadow-sm outline-none focus:ring-2 transition-all placeholder:text-slate-400 border ${
                        isDeductionRow
                          ? 'bg-rose-100 text-rose-900 border-rose-300 focus:ring-rose-400 focus:bg-white'
                          : 'bg-amber-100 text-slate-900 border-amber-200 focus:ring-blue-400 focus:bg-white'
                      }`}
                      placeholder="0"
                    />
                  </div>
                </div>

                {isCbsContract && (
                  <div className="mt-4 px-6 py-3 bg-indigo-50/50 border border-indigo-100 rounded-[1.5rem] text-[10px] font-black text-indigo-800 text-right">
                    💡 راهنما: در قراردادهای ساختار شکست، می‌توانید بر اساس حالت انتخابی (٪ درصدی یا مقداری) کارکرد یا کسورات را مستقیم در ستون «جمع جزء (مقدار)» وارد کنید.
                  </div>
                )}

                {/* Role-based Comparison and Audit Panel */}
                {(row.contractorTotal !== undefined || row.consultantTotal !== undefined || row.employerTotal !== undefined) && (
                  <div className="mt-6 p-5 rounded-[2rem] bg-slate-50 border border-slate-200/60 shadow-sm space-y-3 text-right" dir="rtl">
                    <div className="flex items-center gap-2 border-b border-slate-200/50 pb-2 mb-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-blue-500 animate-pulse"></span>
                      <h5 className="text-[10px] font-black text-slate-500 uppercase tracking-widest">مقایسه دیدگاه‌ها و مراجع بازنگری</h5>
                    </div>
                    
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                      {/* Contractor original claim */}
                      {row.contractorTotal !== undefined && (
                        <div className="p-4 rounded-xl bg-white border border-slate-100 flex flex-col justify-between">
                          <div>
                            <span className="text-[9px] font-black text-blue-500 block mb-1">✍️ ادعای اولیه پیمانکار</span>
                            <span className="text-xs font-bold text-slate-700">
                              {row.isManualPartialTotal || row.contractorCount === 0
                                ? "ثبت دستی (بدون ابعاد)"
                                : `${row.contractorCount ?? 1} × ${row.contractorLength ?? 1} × ${row.contractorWidth ?? 1} × ${row.contractorHeight ?? 1} × ${row.contractorMultiplier ?? 1}`}
                            </span>
                          </div>
                          <div className="mt-3 pt-2 border-t border-slate-100 flex justify-between items-center">
                            <span className="text-[9px] font-black text-slate-400">جمع کل ادعا:</span>
                            <span className="text-xs font-black text-blue-600">{(row.contractorTotal || 0).toLocaleString('fa-IR')} <span className="text-[8px] font-bold">{row.unit || 'متر'}</span></span>
                          </div>
                        </div>
                      )}

                      {/* Consultant approved evaluation */}
                      {row.consultantTotal !== undefined && (
                        <div className="p-4 rounded-xl bg-white border border-slate-100 flex flex-col justify-between">
                          <div>
                            <span className="text-[9px] font-black text-emerald-600 block mb-1">🔍 تایید و نقد مشاور</span>
                            <span className="text-xs font-bold text-slate-700">
                              {row.isManualPartialTotal || row.consultantCount === 0 || row.contractorCount === 0
                                ? "ثبت دستی (بدون ابعاد)"
                                : `${row.consultantCount ?? 1} × ${row.consultantLength ?? 1} × ${row.consultantWidth ?? 1} × ${row.consultantHeight ?? 1} × ${row.consultantMultiplier ?? 1}`}
                            </span>
                          </div>
                          <div className="mt-3 pt-2 border-t border-slate-100 space-y-1">
                            <div className="flex justify-between items-center">
                              <span className="text-[9px] font-black text-slate-400">جمع کل مشاور:</span>
                              <span className="text-xs font-black text-emerald-600">{(row.consultantTotal || 0).toLocaleString('fa-IR')} <span className="text-[8px] font-bold">{row.unit || 'متر'}</span></span>
                            </div>
                            <span className="text-[8px] text-emerald-500 font-bold block bg-emerald-50/50 px-2 py-0.5 rounded text-center truncate">
                              ویرایش: {row.consultantEditedBy || 'نماینده مشاور'} در {row.consultantEditedAt || '-'}
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Employer approved evaluation */}
                      {row.employerTotal !== undefined && (
                        <div className="p-4 rounded-xl bg-white border border-slate-100 flex flex-col justify-between">
                          <div>
                            <span className="text-[9px] font-black text-purple-600 block mb-1">🏛️ ابلاغ نهایی کارفرما</span>
                            <span className="text-xs font-bold text-slate-700">
                              {row.isManualPartialTotal || row.employerCount === 0 || row.contractorCount === 0
                                ? "ثبت دستی (بدون ابعاد)"
                                : `${row.employerCount ?? 1} × ${row.employerLength ?? 1} × ${row.employerWidth ?? 1} × ${row.employerHeight ?? 1} × ${row.employerMultiplier ?? 1}`}
                            </span>
                          </div>
                          <div className="mt-3 pt-2 border-t border-slate-100 space-y-1">
                            <div className="flex justify-between items-center">
                              <span className="text-[9px] font-black text-slate-400">جمع کل کارفرما:</span>
                              <span className="text-xs font-black text-purple-600">{(row.employerTotal || 0).toLocaleString('fa-IR')} <span className="text-[8px] font-bold">{row.unit || 'متر'}</span></span>
                            </div>
                            <span className="text-[8px] text-purple-500 font-bold block bg-purple-50/50 px-2 py-0.5 rounded text-center truncate">
                              ویرایش: {row.employerEditedBy || 'نماینده کارفرما'} در {row.employerEditedAt || '-'}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="pt-2 flex justify-between items-center text-[10px] font-bold text-slate-500 border-t border-slate-200/40">
                      <div className="flex items-center gap-1">
                        <span>مبنای فعلی محاسبات (ملاک عمل):</span>
                        <span className="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-700 border border-amber-200/60 font-black">
                          {row.employerTotal !== undefined ? 'رویه کارفرما' : row.consultantTotal !== undefined ? 'رویه مشاور' : 'رویه پیمانکار'}
                        </span>
                      </div>

                      {currentUser && (() => {
                        const userOrgT = SystemAdminService.getOrganization(currentUser.orgId)?.type;
                        if (userOrgT === OrganizationType.CONSULTANT) {
                          return <span className="text-emerald-600 bg-emerald-50 px-2.5 py-0.5 rounded-md border border-emerald-100 animate-pulse">شما در حال بازنگری در کسوت مشاور هستید. تفاضل یا تایید شما ثبت خواهد شد.</span>;
                        }
                        if (userOrgT === OrganizationType.EMPLOYER) {
                          return <span className="text-purple-600 bg-purple-50 px-2.5 py-0.5 rounded-md border border-purple-100 animate-pulse">شما در حال بررسی عالیه کارفرما هستید. دیدگاه نهایی به عنوان ملاک نهایی محاسبه می‌گردد.</span>;
                        }
                        return null;
                      })()}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Multi-Part Repeated BOQ Cumulative Control Summary Table */}
        {repeatedBoqSummaries.length > 0 && (
          <div className="bg-white rounded-[2rem] border border-sky-200 shadow-sm overflow-hidden">
            <div className="px-6 py-4 bg-sky-50/80 border-b border-sky-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Layers size={18} className="text-sky-700" />
                <h5 className="text-xs font-black text-sky-950">
                  جمع‌بندی اقلام چندبخشی این فرم (کنترل تجمعی نسبت به کل برآورد پیمان)
                </h5>
              </div>
              <span className="text-[10px] font-black text-sky-700 bg-white border border-sky-200 px-3 py-1 rounded-xl tabular-nums">
                {repeatedBoqSummaries.length.toLocaleString('fa-IR')} کد آیتم چندبخشی
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right text-[11px]">
                <thead className="bg-slate-50 text-[10px] font-black text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="py-3 px-4">کد آیتم</th>
                    <th className="py-3 px-4">بخش‌ها و محل‌های اجرا</th>
                    <th className="py-3 px-4 text-center">جمع این فرم</th>
                    <th className="py-3 px-4 text-center">کارکرد قبلی</th>
                    <th className="py-3 px-4 text-center">جمع تجمعی کل</th>
                    <th className="py-3 px-4 text-center">برآورد پیمان / مانده</th>
                    <th className="py-3 px-4 text-center">وضعیت ماده ۲۹</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {repeatedBoqSummaries.map((item) => (
                    <tr key={item.key} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 font-black text-blue-700 whitespace-nowrap tabular-nums">
                        {item.code}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-lg bg-sky-100 text-sky-800 font-black text-[10px] tabular-nums">
                            {item.partCount.toLocaleString('fa-IR')} بخش
                          </span>
                          <span className="text-slate-600 font-bold text-[10px] truncate max-w-[260px]" title={item.locations.join(' · ')}>
                            {item.locations.length > 0
                              ? item.locations.join(' · ')
                              : 'محل بخش‌ها ثبت نشده'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center font-black text-slate-900 tabular-nums whitespace-nowrap">
                        {item.totalFormQty.toLocaleString('fa-IR', { maximumFractionDigits: 3 })} {item.unit}
                      </td>
                      <td className="py-3 px-4 text-center font-bold text-slate-600 tabular-nums whitespace-nowrap">
                        {item.prevExecutedQty.toLocaleString('fa-IR', { maximumFractionDigits: 3 })}
                      </td>
                      <td className="py-3 px-4 text-center font-black text-emerald-700 tabular-nums whitespace-nowrap">
                        {item.cumulativeQty.toLocaleString('fa-IR', { maximumFractionDigits: 3 })}
                      </td>
                      <td className="py-3 px-4 text-center tabular-nums whitespace-nowrap">
                        {item.hasEstimate ? (
                          <div className="space-y-0.5">
                            <div className="font-black text-blue-700">
                              {item.estQty.toLocaleString('fa-IR', { maximumFractionDigits: 3 })}
                            </div>
                            <div className={`text-[10px] font-bold ${item.remainingQty < 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                              {item.remainingQty >= 0
                                ? `مانده: ${item.remainingQty.toLocaleString('fa-IR', { maximumFractionDigits: 3 })}`
                                : `مازاد: ${Math.abs(item.remainingQty).toLocaleString('fa-IR', { maximumFractionDigits: 3 })}`}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[10px] font-bold text-slate-400">خارج از برآورد</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        {item.hasEstimate ? (
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10px] font-black tabular-nums ${
                              item.over125
                                ? 'bg-rose-100 text-rose-700 border border-rose-200'
                                : item.over100
                                  ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                  : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {item.usagePct.toFixed(1)}%
                            {item.over125 ? ' · عبور از ۱۲۵٪' : item.over100 ? ' · مازاد' : ' · مجاز'}
                          </span>
                        ) : item.isAllowedByBasePriceListClause ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10px] font-black bg-sky-100 text-sky-800 border border-sky-200">
                            فهرست‌پایه مجاز
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
                            {item.isNewUnapprovedItem ? 'نیازمند قیمت جدید' : 'خارج از برآورد'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default MetreEntryForm;

