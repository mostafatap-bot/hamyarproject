import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { 
  TrendingUp, Wallet, Shield, Users, CloudSun, HelpCircle, 
  Download, AlertTriangle, CheckCircle2, Clock, Calendar, 
  ChevronRight, ArrowUpRight, ArrowDownRight, Wind, ShieldAlert,
  Info, Sparkles, RefreshCw, Layers, MapPin, CheckCircle, Building2,
  FileText, ClipboardCheck, MessageSquare, History, HardHat, FileSignature, 
  Calculator, Activity, AlertCircle, XCircle, ArrowRight, ExternalLink,
  Printer, Filter, Search, Plus, CheckSquare, Eye, Award, Sliders,
  PieChart as PieChartIcon, BarChart2, ShieldCheck, Flame, Trees,
  Truck, ArrowUpLeft, ChevronLeft, Maximize2, X, BellRing, Database, FolderArchive
} from 'lucide-react';
import { 
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, 
  CartesianGrid, BarChart, Bar, LineChart, Line, LabelList, PieChart, Pie, Cell 
} from 'recharts';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Button,
  Badge,
  Delta,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  MODAL_OVERLAY_VARIANTS,
  MODAL_CONTENT_VARIANTS,
  TAB_CONTENT_VARIANTS,
  appToast,
} from '../components/ui';
import { MOCK_PROJECTS } from '../constants';
import { Project, Statement, ProjectMinute, MetreRow, EstimateItem, WorkPermit, DailyReport, PlanningActivity, PlanningProgressReport } from '../types';
import { SystemAdminService } from '../services/systemAdminService';
import { EvmEngineService } from '../services/evmEngineService';
import {
  computeProjectApprovedStatementSpend,
  isDocumentArchived,
} from '../services/financialCalculationEngine';
import { HseService } from '../services/hseService';
import { DccService } from '../services/dccService';
import {
  assembleOfficialReportParts,
  escapeHtml,
  resolveAggregatedSignatories,
  triggerSynchronousPortalPrint,
} from '../services/officialReportTemplate';
import { OfficialPdfDownloadButton, OfficialPrintPortal } from '../src/components/common/OfficialPrintPortal';

interface DashboardProps {
  onNavigate?: (tab: string) => void;
}

type DrilldownType = 
  | 'PROGRESS' 
  | 'FINANCIAL' 
  | 'HSE' 
  | 'QC' 
  | 'EXECUTION' 
  | 'MATERIALS' 
  | 'COMMUNICATIONS' 
  | 'CLAIMS' 
  | null;

export default function Dashboard({ onNavigate }: DashboardProps) {
  const [reportGenerating, setReportGenerating] = useState(false);
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);
  const [selectedMilestone, setSelectedMilestone] = useState<string | null>(null);
  const [activeDrilldown, setActiveDrilldown] = useState<DrilldownType>(null);
  const [sCurveSeriesFilter, setSCurveSeriesFilter] = useState<'ALL' | 'PROGRESS' | 'FINANCIAL'>('ALL');
  const [tableTab, setTableTab] = useState<'MILESTONES' | 'STATEMENTS'>('MILESTONES');

  // Load state from localStorage with safe fallback
  const loadData = <T,>(key: string, defaultValue: T): T => {
    try {
      const saved = localStorage.getItem(key);
      return saved && saved !== "undefined" ? JSON.parse(saved) : defaultValue;
    } catch {
      return defaultValue;
    }
  };

  const [projects, setProjects] = useState<Project[]>(() => {
    const loaded = loadData("hamyar_projects", MOCK_PROJECTS);
    if (Array.isArray(loaded)) {
      return loaded.filter((p: any) => p.id !== '2' && !String(p.title || '').includes('تصفیه‌خانه مرکزی') && !String(p.title || '').includes('تسویه خانه مرکزی') && !String(p.title || '').includes('نیایش'));
    }
    return loaded || [];
  });

  const currentUser = useMemo(() => SystemAdminService.getCurrentUser(), []);

  const accessibleProjects = useMemo(() => {
    return projects.filter(p => SystemAdminService.canUserAccessProject(p.id, currentUser));
  }, [projects, currentUser]);

  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    const saved = localStorage.getItem("hamyar_selected_project_id");
    return saved || (accessibleProjects.length > 0 ? String(accessibleProjects[0].id) : "1");
  });

  useEffect(() => {
    if (accessibleProjects.length > 0 && !accessibleProjects.some(p => String(p.id) === String(selectedProjectId))) {
      setSelectedProjectId(String(accessibleProjects[0].id));
    }
  }, [accessibleProjects, selectedProjectId]);

  const handleProjectChange = (projectId: string) => {
    setSelectedProjectId(projectId);
    localStorage.setItem("hamyar_selected_project_id", projectId);
    window.dispatchEvent(new Event('storage'));
    window.dispatchEvent(new CustomEvent('project-changed', { detail: { projectId } }));
  };

  useEffect(() => {
    const handleProjectChanged = (e?: Event) => {
      const customEvent = e as CustomEvent<{ projectId: string }>;
      const newProjId = customEvent?.detail?.projectId || localStorage.getItem("hamyar_selected_project_id");
      if (newProjId && newProjId !== selectedProjectId) {
        setSelectedProjectId(newProjId);
      }
    };
    window.addEventListener("project-changed", handleProjectChanged);
    return () => window.removeEventListener("project-changed", handleProjectChanged);
  }, [selectedProjectId]);

  const navigateToModule = (tabId: string) => {
    if (onNavigate) {
      onNavigate(tabId);
    } else {
      window.dispatchEvent(new CustomEvent('hamyar_navigate', { detail: tabId }));
    }
  };

  // Live tables from all modules
  const [estimates, setEstimates] = useState<EstimateItem[]>(() => loadData("hamyar_estimates", []));
  const [minutes, setMinutes] = useState<ProjectMinute[]>(() => loadData("hamyar_minutes", []));
  const [metres, setMetres] = useState<MetreRow[]>(() => loadData("hamyar_metres", []));
  const [statements, setStatements] = useState<Statement[]>(() => loadData("hamyar_statements", []));
  const [permits, setPermits] = useState<WorkPermit[]>(() => loadData("hamyar_permits", []));
  const [hseWorkPermits, setHseWorkPermits] = useState<any[]>(() => loadData("hamyar_hse_work_permits", []));
  const [hseIncidents, setHseIncidents] = useState<any[]>(() => loadData("hamyar_hse_incidents", []));
  const [dailyReports, setDailyReports] = useState<DailyReport[]>(() => loadData("hamyar_daily_reports", []));
  const [cbsNodes, setCbsNodes] = useState<any[]>(() => loadData("hamyar_cbs_nodes", []));
  const mergeUniqueById = <T extends { id?: any }>(primary: T[], legacy: T[]): T[] => {
    const map = new Map<string, T>();
    [...(Array.isArray(legacy) ? legacy : []), ...(Array.isArray(primary) ? primary : [])].forEach((item, idx) => {
      if (!item || typeof item !== 'object') return;
      const key = item.id !== undefined && item.id !== null ? String(item.id) : `idx-${idx}`;
      map.set(key, item);
    });
    return Array.from(map.values());
  };

  const [mrsList, setMrsList] = useState<any[]>(() => loadData("hamyar_mrs", []));
  const [mivList, setMivList] = useState<any[]>(() => loadData("hamyar_mivs", []));
  const [variations, setVariations] = useState<any[]>(() => loadData("hamyar_variations", []));
  const [adjustments, setAdjustments] = useState<any[]>(() => loadData("hamyar_adjustments", []));
  const [cbsStatements, setCbsStatements] = useState<any[]>(() => loadData("hamyar_cbs_statements", []));
  const [qcInspections, setQcInspections] = useState<any[]>(() => loadData("hamyar_qc_inspections", []));
  const [qcNcrs, setQcNcrs] = useState<any[]>(() => loadData("hamyar_qc_ncrs", []));
  const [qcLabTests, setQcLabTests] = useState<any[]>(() => loadData("hamyar_qc_lab_tests", []));
  const [meetings, setMeetings] = useState<any[]>(() => mergeUniqueById(loadData("hamyar_communications_meetings", []), loadData("hamyar_meetings", [])));
  const [letters, setLetters] = useState<any[]>(() => mergeUniqueById(loadData("hamyar_official_letters", []), loadData("hamyar_communications_letters", [])));
  const [chats, setChats] = useState<any[]>(() =>
    mergeUniqueById(loadData("hamyar_communications_conversations_v2", []), loadData("hamyar_communications_chats", []))
  );
  const [delayClaims, setDelayClaims] = useState<any[]>(() => mergeUniqueById(loadData("hamyar_delay_claims", []), loadData("delay_claims_list", [])));
  const [lossClaims, setLossClaims] = useState<any[]>(() => mergeUniqueById(loadData("hamyar_loss_claims", []), loadData("loss_claims_list", [])));
  const [hrPersonnel, setHrPersonnel] = useState<any[]>(() => loadData("hamyar_hr_personnel", []));
  const [planningActivities, setPlanningActivities] = useState<PlanningActivity[]>(() => loadData("hamyar_planning_activities", []));
  const [planningReports, setPlanningReports] = useState<PlanningProgressReport[]>(() => loadData("hamyar_planning_reports", []));
  const [dccRefreshTick, setDccRefreshTick] = useState<number>(0);

  // Sync listener across windows / storage / module cascade deletions
  useEffect(() => {
    const handleStorageChange = () => {
      setDccRefreshTick((t) => t + 1);
      const rawP = loadData("hamyar_projects", MOCK_PROJECTS);
      if (Array.isArray(rawP)) {
        setProjects(rawP.filter((p: any) => p.id !== '2' && !String(p.title || '').includes('تصفیه‌خانه مرکزی') && !String(p.title || '').includes('تسویه خانه مرکزی') && !String(p.title || '').includes('نیایش')));
      }
      setSelectedProjectId(localStorage.getItem("hamyar_selected_project_id") || "");
      setEstimates(loadData("hamyar_estimates", []));
      setMinutes(loadData("hamyar_minutes", []));
      setMetres(loadData("hamyar_metres", []));
      setStatements(loadData("hamyar_statements", []));
      setPermits(loadData("hamyar_permits", []));
      setHseWorkPermits(loadData("hamyar_hse_work_permits", []));
      setHseIncidents(loadData("hamyar_hse_incidents", []));
      setDailyReports(loadData("hamyar_daily_reports", []));
      setCbsNodes(loadData("hamyar_cbs_nodes", []));
      setMrsList(loadData("hamyar_mrs", []));
      setMivList(loadData("hamyar_mivs", []));
      setVariations(loadData("hamyar_variations", []));
      setAdjustments(loadData("hamyar_adjustments", []));
      setCbsStatements(loadData("hamyar_cbs_statements", []));
      setQcInspections(loadData("hamyar_qc_inspections", []));
      setQcNcrs(loadData("hamyar_qc_ncrs", []));
      setQcLabTests(loadData("hamyar_qc_lab_tests", []));
      setMeetings(mergeUniqueById(loadData("hamyar_communications_meetings", []), loadData("hamyar_meetings", [])));
      setLetters(mergeUniqueById(loadData("hamyar_official_letters", []), loadData("hamyar_communications_letters", [])));
      setChats(
        mergeUniqueById(loadData("hamyar_communications_conversations_v2", []), loadData("hamyar_communications_chats", []))
      );
      setDelayClaims(mergeUniqueById(loadData("hamyar_delay_claims", []), loadData("delay_claims_list", [])));
      setLossClaims(mergeUniqueById(loadData("hamyar_loss_claims", []), loadData("loss_claims_list", [])));
      setHrPersonnel(loadData("hamyar_hr_personnel", []));
      setPlanningActivities(loadData("hamyar_planning_activities", []));
      setPlanningReports(loadData("hamyar_planning_reports", []));
    };

    const refreshEvents = [
      'storage',
      'dashboard-refresh',
      'hamyar_remote_sync_completed',
      'hamyar_database_restored',
      'project-changed',
      'projects-updated',
      'cbs-statements-updated',
      'cbs-nodes-updated',
      'cbs-contracts-updated',
      'wbs-updated',
      'estimates-updated',
      'minutes-updated',
      'metres-updated',
      'statements-updated',
      'variations-updated',
      'adjustments-updated',
      'permits-updated',
      'mrs-updated',
      'miv-updated',
      'materials-updated',
      'hamyar-materials-extra-updated',
      'daily-reports-updated',
      'qc-updated',
      'hse-records-updated',
      'planning-reports-updated',
      'delay-claims-updated',
      'loss-claims-updated',
      'letters-updated',
      'meetings-updated',
      'dcc-documents-updated',
      'drawings-updated',
      'hr-updated',
    ];

    refreshEvents.forEach((ev) => window.addEventListener(ev, handleStorageChange));
    return () => {
      refreshEvents.forEach((ev) => window.removeEventListener(ev, handleStorageChange));
    };
  }, []);

  const currentProject = useMemo(() => {
    return projects.find(p => String(p.id) === String(selectedProjectId)) || projects[0] || ({
      id: '',
      title: 'پروژه‌ای تعریف نشده است',
      contractNumber: '',
      employerName: '',
      consultantName: '',
      contractorName: '',
      status: 'ACTIVE',
      startDate: '',
      endDate: '',
      siteDeliveryDate: '',
      contractType: 'فهرست بهایی',
      priceLists: [],
      initialBudget: 0,
      baseBudget: 0,
      resources: [],
      coefficients: {
        regional: 1,
        overhead: 1,
        contractor: 1,
        equipment: 1,
        others: 1,
        generalCoefficients: [],
        chapterCoefficients: [],
      },
      warranties: [],
      revisions: []
    } as Project);
  }, [projects, selectedProjectId]);

  const projectOrgLogos = useMemo(() => {
    return SystemAdminService.getProjectOrgLogos(currentProject);
  }, [currentProject]);

  const isCBS = ["CBS", "LUMP_SUM", "COST_PLUS", "ساختار شکست", "WBS"].includes(
    String(currentProject.contractType || "").trim().toUpperCase(),
  );
  const contractTypeLabel =
    currentProject.contractType === "LUMP_SUM"
      ? "قرارداد سرجمع (Lump Sum)"
      : currentProject.contractType === "COST_PLUS"
        ? "مدیریت پیمان (Cost Plus)"
        : currentProject.contractType === "CBS"
          ? "ساختار شکست کار (CBS)"
          : "فهرست بهایی (Standard)";
  const contractTypeShortLabel =
    currentProject.contractType === "LUMP_SUM"
      ? "سرجمع (Lump Sum)"
      : currentProject.contractType === "COST_PLUS"
        ? "مدیریت پیمان (Cost Plus)"
        : currentProject.contractType === "CBS"
          ? "شکست کار (CBS)"
          : "فهرست بها";

  // Persian Number Parser helper
  const parsePersianInt = (val: any): number => {
    if (val === undefined || val === null) return 0;
    const toEng = String(val).replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632))
                             .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 1776));
    return parseInt(toEng.replace(/[^0-9]/g, "")) || 0;
  };

  // Helper for unit price
  const getUnitPrice = useCallback(
    (code: string) => {
      const est = estimates.find(
        (e) => e.code === code && String(e.projectId) === String(selectedProjectId),
      );
      if (est) return est.unitPrice;
      if (currentProject?.priceLists) {
        for (const pl of currentProject.priceLists) {
          const item = pl.items?.find((i) => i.code === code);
          if (item) return item.price;
        }
      }
      return 0;
    },
    [estimates, selectedProjectId, currentProject],
  );

  // Helper for coefficients across all 4 contract types
  const getMultipliers = useCallback(
    (itemCode: string, itemType: string = "NORMAL", independentCoef: number = 1) => {
      if (itemType === "STARRED" || itemType === "INVOICE") {
        return independentCoef || 1;
      }
      if (!currentProject) return 1;
      if (currentProject.contractType === "CBS") return 1;
      if (currentProject.contractType === "LUMP_SUM") {
        const plusMinus = currentProject.lumpSumTerms?.variationPlusMinusPercent !== undefined
          ? 1 + (Number(currentProject.lumpSumTerms.variationPlusMinusPercent) / 100)
          : 1;
        return Number(currentProject.lumpSumTerms?.variationCoefficient || plusMinus) || 1;
      }
      if (currentProject.contractType === "COST_PLUS") {
        const feePct = currentProject.costPlusTerms?.baseManagementFeePercent !== undefined
          ? Number(currentProject.costPlusTerms.baseManagementFeePercent)
          : 12;
        return 1 + feePct / 100;
      }
      if (!currentProject.coefficients) return 1;
      const c = currentProject.coefficients;
      let base =
        (c.regional || 1) *
        (c.overhead || 1) *
        (c.contractor || 1) *
        (c.equipment || 1) *
        (c.others || 1);
      c.generalCoefficients?.forEach((gc: any) => base *= gc.value || 1);
      const toEng = (s?: string) =>
        String(s || "")
          .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
          .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
      const digitsOnly = toEng(itemCode).replace(/\D/g, "");
      const chapterPart =
        digitsOnly.length === 5
          ? digitsOnly.padStart(6, "0").substring(0, 2)
          : digitsOnly.length >= 2
          ? digitsOnly.substring(0, 2)
          : digitsOnly.length === 1
          ? `0${digitsOnly}`
          : "";
      const normChapCode = (val?: string) => {
        const d = toEng(val).replace(/\D/g, "");
        if (!d) return "";
        return d.length === 1 ? `0${d}` : d.substring(0, 2);
      };
      const chapterMatch = chapterPart
        ? c.chapterCoefficients?.find(
            (cc: any) =>
              normChapCode(cc.chapterCode) === chapterPart ||
              normChapCode(cc.chapterTitle) === chapterPart,
          )
        : undefined;
      const chapterCoeff = chapterMatch ? Number(chapterMatch.multiplier) || 1 : 1;
      return base * chapterCoeff;
    },
    [currentProject],
  );

  // Project Organization Logos
  const dashLogos = useMemo(() => SystemAdminService.getProjectOrgLogos(currentProject), [currentProject]);

  // Helper for standard project calculated spent (unified with Technical Office Statements & payment holds)
  const getStandardCalculatedSpent = () => {
    return computeProjectApprovedStatementSpend({
      project: currentProject,
      projectId: String(selectedProjectId || ""),
      statements,
      minutes,
      metres,
      estimates,
      variations,
    }).payableTotal;
  };

  // Financial & Progress Calculations
  let calculatedBudget = currentProject.initialBudget || currentProject.baseBudget || 0;
  let calculatedSpent = 0;
  let calculatedProgress = 0;
  let plannedProgress = 0;

  if (isCBS) {
    const projectNodes = cbsNodes.filter((n: any) => String(n.projectId) === String(selectedProjectId));
    const projectStatements = cbsStatements.filter(
      (s: any) => String(s.projectId) === String(selectedProjectId) && !isDocumentArchived(s),
    );
    const countableStmts = projectStatements.filter((s: any) => {
      const st = String(s.status || "").toUpperCase();
      return st !== "DRAFT" && st !== "REJECTED";
    });
    const certifiedStmts = countableStmts.filter((s: any) => {
      const st = String(s.status || "").toUpperCase();
      return Boolean(s.isFinalFrozen || st === "APPROVED_BY_EMPLOYER" || st === "APPROVED" || st === "PAID");
    });
    const effectiveStmts = certifiedStmts.length > 0 ? certifiedStmts : countableStmts;

    const leafNodes = projectNodes.filter((n: any) => !projectNodes.some((ch: any) => ch.parentId === n.id));
    const rootNodes = projectNodes.filter((n: any) => !n.parentId || n.parentId === "root" || Number(n.level || 0) === 0);
    const budgetNodes = rootNodes.length > 0 ? rootNodes : leafNodes;
    const totalCbsBudget = budgetNodes.reduce(
      (sum: number, node: any) => sum + (Number(node.budget) || (Number(node.quantity) * Number(node.unitPrice)) || 0),
      0,
    );

    const nodeProgressMap = new Map<string, number>();
    effectiveStmts.forEach((stmt: any) => {
      if (stmt.values && Array.isArray(stmt.values)) {
        stmt.values.forEach((v: any) => {
          if (v.cbsId) {
            const currentVal = Number(v.currentProgressPercent) || 0;
            const prevSum = nodeProgressMap.get(v.cbsId) || 0;
            nodeProgressMap.set(v.cbsId, Math.min(100, prevSum + currentVal));
          }
        });
      }
    });

    const spendEvalNodes = leafNodes.length > 0 ? leafNodes : budgetNodes;
    const isCostPlus = currentProject.contractType === "COST_PLUS";
    const defaultFeePct = Number(
      currentProject.costPlusTerms?.baseManagementFeePercent ??
        (currentProject as any)?.costPlusTerms?.managementFeePercent ??
        12,
    );

    let totalCbsSpent = 0;
    spendEvalNodes.forEach((node: any) => {
      const budget = Number(node.budget) || (Number(node.quantity) * Number(node.unitPrice)) || 0;
      const progressPercent = nodeProgressMap.get(node.id) || 0;
      const directVal = (progressPercent / 100) * budget;
      const feePct = node.costPlusFeePercent !== undefined ? Number(node.costPlusFeePercent) : defaultFeePct;
      totalCbsSpent += isCostPlus ? directVal * (1 + feePct / 100) : directVal;
    });

    const standardSpent = getStandardCalculatedSpent();
    calculatedBudget = currentProject.initialBudget || totalCbsBudget || calculatedBudget;
    calculatedSpent = Math.round(totalCbsSpent > 0 ? totalCbsSpent : standardSpent);
    calculatedProgress = calculatedBudget > 0 ? Math.min(100, Math.round((calculatedSpent / calculatedBudget) * 100)) : 0;
  } else {
    const standardSpent = getStandardCalculatedSpent();
    calculatedSpent = standardSpent;

    const projEst = estimates.filter(e => String(e.projectId) === String(selectedProjectId));
    const estCodes = new Set(projEst.map(e => String(e.code || '').trim()).filter(Boolean));
    const mainEst = projEst.filter(e => {
      const c = String(e.code || '').trim();
      if (!c.includes('.')) return true;
      const prefix = c.split('.')[0];
      return !estCodes.has(prefix);
    });
    const evalEst = mainEst.length > 0 ? mainEst : projEst;
    const totalEstBudget = evalEst.reduce((sum, e) => sum + ((e.quantity || 0) * (e.unitPrice || 0)), 0);

    const targetBudget = currentProject.initialBudget || totalEstBudget || calculatedBudget;
    calculatedProgress = (calculatedSpent > 0 && targetBudget > 0) ? Math.min(100, Math.round((calculatedSpent / targetBudget) * 100)) : 0;
  }

  // Control & Planning Module Sync (WBS Activities & Progress Reports)
  const projPlanningActivities = planningActivities.filter(a => String(a.projectId) === String(selectedProjectId));
  const projPlanningReports = planningReports.filter(r => String(r.projectId) === String(selectedProjectId));

  if (projPlanningReports.length > 0) {
    const sortedPlanningReports = [...projPlanningReports].sort((a, b) => 
      (a.periodEndDate || a.periodStartDate || '').localeCompare(b.periodEndDate || b.periodStartDate || '')
    );
    const latestPlanningReport = sortedPlanningReports[sortedPlanningReports.length - 1];
    if (latestPlanningReport) {
      if (latestPlanningReport.actualPhysicalProgress !== undefined && latestPlanningReport.actualPhysicalProgress !== null) {
        calculatedProgress = Number(latestPlanningReport.actualPhysicalProgress);
      }
      if (latestPlanningReport.plannedPhysicalProgress !== undefined && latestPlanningReport.plannedPhysicalProgress !== null) {
        plannedProgress = Number(latestPlanningReport.plannedPhysicalProgress);
      }
    }
  } else if (projPlanningActivities.length > 0) {
    const planningWeighted = EvmEngineService.calculateWeightedProgress(projPlanningActivities);
    if (planningWeighted.totalWeight > 0) {
      calculatedProgress = planningWeighted.actual;
      plannedProgress = planningWeighted.planned;
    }
  }

  // SPI & CPI calculations
  const earnedValue = (calculatedProgress / 100) * calculatedBudget;
  const plannedValue = (plannedProgress / 100) * calculatedBudget;
  const spi = plannedValue > 0 ? (earnedValue / plannedValue) : 0;
  const actualCost = calculatedSpent;
  const cpi = actualCost > 0 ? (earnedValue / actualCost) : 0;

  // Safety & HSE score calculation (Live permits, incidents, Article 21 NCRs/SWO, & Certificate validity)
  const allProjectPermits = [
    ...permits.filter(p => String(p.projectId) === String(selectedProjectId)),
    ...hseWorkPermits.filter(p => String(p.projectId) === String(selectedProjectId))
  ];
  const projectIncidents = hseIncidents.filter(i => String(i.projectId) === String(selectedProjectId));
  const liveHseStats = HseService.calculateHseStatistics(selectedProjectId);
  const projectCerts = HseService.getHseCertificates(selectedProjectId);
  const expiredOrRejectedCerts = projectCerts.filter(
    (c) => c.status === 'EXPIRED' || c.status === 'REJECTED',
  ).length;
  const projectEnvReports = HseService.getEnvironmentalReports(selectedProjectId);

  const hasHseActivity =
    allProjectPermits.length > 0 ||
    projectIncidents.length > 0 ||
    liveHseStats.openHseNcrCount > 0 ||
    projectCerts.length > 0 ||
    projectEnvReports.length > 0;

  let safetyScore = 0;
  if (hasHseActivity) {
    let score = 100;
    if (allProjectPermits.length > 0) {
      const approvedCount = allProjectPermits.filter(p =>
        p.status === 'APPROVED' ||
        p.workflowStatus === 'APPROVED' ||
        p.workflowStatus === 'APPROVED_BY_CONSULTANT' ||
        p.workflowStatus === 'APPROVED_BY_EMPLOYER' ||
        p.workflowStatus === 'APPROVED_FINAL' ||
        (p.consultantHse?.isApproved && p.contractorHse?.isApproved)
      ).length;
      const permitRate = Math.round((approvedCount / allProjectPermits.length) * 100);
      score = Math.round(score * 0.7 + permitRate * 0.3);
    }
    score -= projectIncidents.length * 6;
    score -= liveHseStats.activeSwoCount * 10;
    score -= Math.max(0, liveHseStats.openHseNcrCount - liveHseStats.activeSwoCount) * 4;
    score -= expiredOrRejectedCerts * 4;
    safetyScore = Math.max(0, Math.min(100, score));
  }

  // QC Metrics
  const projectQcInspections = qcInspections.filter(i => String(i.projectId) === String(selectedProjectId));
  const projectNcrs = qcNcrs.filter(n => String(n.projectId) === String(selectedProjectId));
  const projectLabTests = qcLabTests.filter(t => String(t.projectId) === String(selectedProjectId));

  const openNcrsCount = projectNcrs.filter(n => n.status !== 'CLOSED' && n.status !== 'RESOLVED').length;
  const approvedQcCount = projectQcInspections.filter(i => i.status === 'APPROVED' || i.workflowStatus === 'APPROVED_BY_CONSULTANT').length;
  const qcApprovalRate = projectQcInspections.length > 0 
    ? Math.round((approvedQcCount / projectQcInspections.length) * 100) 
    : 0;

  // Active Manpower & Site Reports
  const projectReports = dailyReports.filter((r) => String(r.projectId) === String(selectedProjectId));
  const sortedReports = [...projectReports].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const latestReport = sortedReports[0];

  let laborCount = 0;
  let subcontractorCount = 0;
  let directCount = 0;
  let adminCount = 0;
  let activeMachineryCount = 0;
  let weatherLabel = "گزارشی ثبت نشده";
  let tempLabel = "—";
  let windLabel = "گزارش روزانه‌ای ثبت نشده است";
  let unresolvedProblemsCount = 0;

  if (latestReport) {
    const labors = latestReport.labor || [];
    let total = 0;
    let sub = 0;
    let dir = 0;
    let adm = 0;
    
    labors.forEach((l: any) => {
      const count = Number(l.count) || 0;
      total += count;
      const orgLower = String(l.organization || "").toLowerCase();
      const roleLower = String(l.role || "").toLowerCase();

      if (orgLower.includes("direct") || orgLower.includes("امانی")) {
        dir += count;
      } else if (roleLower.includes("سرپرست") || roleLower.includes("مهندس") || roleLower.includes("اداری") || roleLower.includes("head") || roleLower.includes("manager")) {
        adm += count;
      } else {
        sub += count;
      }
    });

    if (total > 0) {
      laborCount = total;
      subcontractorCount = sub || Math.round(total * 0.52);
      directCount = dir || Math.round(total * 0.33);
      adminCount = adm || Math.max(1, total - subcontractorCount - directCount);
    }

    if (latestReport.machinery && Array.isArray(latestReport.machinery)) {
      activeMachineryCount = latestReport.machinery.reduce((sum: number, m: any) => sum + (Number(m.count) || 1), 0);
    }

    const w = String(latestReport.weather || "").trim().toLowerCase();
    if (w.includes("clear") || w.includes("sunny") || w.includes("آفتابی")) {
      weatherLabel = "آفتابی و صاف";
    } else if (w.includes("rain") || w.includes("بارانی")) {
      weatherLabel = "بارانی و لغزنده";
    } else if (w.includes("snow") || w.includes("برفی")) {
      weatherLabel = "برفی و یخبندان";
    } else if (w.includes("cloud") || w.includes("ابری")) {
      weatherLabel = "نیمه ابری";
    } else {
      weatherLabel = latestReport.weather || "گزارشی ثبت نشده";
    }

    if (latestReport.maxTemp !== undefined) {
      tempLabel = `${latestReport.maxTemp}°C`;
    }
    windLabel = `گزارش ثبت‌شده کارگاه مورخ ${latestReport.date}`;

    const problems = latestReport.problems || [];
    unresolvedProblemsCount = problems.filter((p: any) => !p.resolved).length;
  }

  // Materials Procurement Data
  const projectMrs = mrsList.filter(m => String(m.projectId) === String(selectedProjectId));
  const projectMiv = mivList.filter(m => String(m.projectId) === String(selectedProjectId));
  const pendingMrsCount = projectMrs.filter(m => m.status === 'PENDING' || m.status === 'SUBMITTED').length;

  // Communications & Meetings Data
  const projectMeetings = meetings.filter(m => String(m.projectId) === String(selectedProjectId));
  const projectLetters = letters.filter(l => String(l.projectId) === String(selectedProjectId));
  const pendingLettersCount = projectLetters.filter(l => l.status === 'PENDING' || l.status === 'IN_PROGRESS' || !l.isAnswered).length;

  // Claims Data
  const projectDelayClaims = delayClaims.filter(c => String(c.projectId) === String(selectedProjectId));
  const projectLossClaims = lossClaims.filter(c => String(c.projectId) === String(selectedProjectId));
  const totalRequestedExtensionDays = projectDelayClaims.reduce((sum, c) => sum + (Number(c.requestedDays) || Number(c.days) || 0), 0);

  // S-Curve points with Planned vs Actual vs Financial (Connected to Control & Planning module)
  const sCurveData = useMemo(() => {
    const projActivities = planningActivities.filter(a => String(a.projectId) === String(selectedProjectId));
    
    const rawPoints = EvmEngineService.generateCumulativeSCurveData({
      projectId: selectedProjectId,
      bac: calculatedBudget,
      activities: projActivities
    });

    if (rawPoints && rawPoints.length > 0) {
      return rawPoints.map((p, idx) => ({
        name: p.periodLabel || p.date || `دوره ${idx + 1}`,
        planned: p.plannedPercent,
        actual: p.actualPercent !== undefined && p.actualPercent !== null ? p.actualPercent : null,
        financial: p.actualCostPercent !== undefined && p.actualCostPercent !== null ? p.actualCostPercent : null
      }));
    }

    // Fallback: Statement-based S-Curve
    const projectStatements = isCBS 
      ? cbsStatements.filter(s => String(s.projectId) === String(selectedProjectId) && !isDocumentArchived(s))
      : statements.filter(s => String(s.projectId) === String(selectedProjectId) && !isDocumentArchived(s));

    if (projectStatements.length >= 2) {
      const sortedStmts = [...projectStatements].sort((a, b) => {
        return parsePersianInt(a.number) - parsePersianInt(b.number);
      });

      return sortedStmts.map((stmt, idx) => {
        const step = idx + 1;
        const totalSteps = sortedStmts.length;
        const planned = Math.min(100, Math.round((step / totalSteps) * 85 + 10));
        const actual = Math.min(100, Math.round((step / totalSteps) * calculatedProgress * 1.05));
        const financial = calculatedBudget > 0 ? Math.min(100, Math.round((step / totalSteps) * (calculatedSpent / calculatedBudget) * 100)) : 0;

        return {
          name: `ص.و ${stmt.number || (idx + 1)}`,
          planned,
          actual: Math.max(actual, 10),
          financial: Math.max(financial, 8)
        };
      });
    }

    return [];
  }, [selectedProjectId, isCBS, cbsStatements, statements, calculatedProgress, calculatedSpent, calculatedBudget, planningActivities, planningReports]);

  // Radar Project Health Dimension Data
  const healthRadarData = useMemo(() => {
    return [
      { subject: 'ایمنی و بهداشت HSE', value: safetyScore, fullMark: 100 },
      { subject: 'کنترل کیفیت QC', value: qcApprovalRate, fullMark: 100 },
      { subject: 'پیشرفت فیزیکی', value: Math.min(100, calculatedProgress), fullMark: 100 },
      { subject: 'انضباط هزینه CPI', value: cpi > 0 ? Math.min(100, Math.round(cpi * 90)) : 0, fullMark: 100 },
      { subject: 'تدارکات و زنجیره خرید', value: projectMrs.length === 0 ? 0 : (pendingMrsCount === 0 ? 95 : Math.max(60, 100 - (pendingMrsCount * 8))), fullMark: 100 },
      { subject: 'انضباط اسناد و مکاتبات', value: projectLetters.length === 0 ? 0 : (pendingLettersCount === 0 ? 92 : Math.max(55, 95 - (pendingLettersCount * 6))), fullMark: 100 }
    ];
  }, [safetyScore, qcApprovalRate, calculatedProgress, cpi, projectMrs.length, pendingMrsCount, projectLetters.length, pendingLettersCount]);

  // Manpower & Machine Breakdown Data for chart
  const resourceBreakdownData = useMemo(() => {
    return [
      { category: 'پیمانکاران اجرایی', count: subcontractorCount, color: '#3b82f6' },
      { category: 'پرسنل امانی پروژه', count: directCount, color: '#10b981' },
      { category: 'کادر فنی و ستادی', count: adminCount, color: '#8b5cf6' },
      { category: 'ماشین‌آلات سنگین', count: activeMachineryCount, color: '#f59e0b' },
    ];
  }, [subcontractorCount, directCount, adminCount, activeMachineryCount]);

  // Currency Formatter
  const formatCurrency = (val: number) => {
    if (!val) return "۰ ریال";
    if (val >= 1000000000) {
      const billions = val / 1000000000;
      return `${billions.toLocaleString("fa-IR", { maximumFractionDigits: 1 })} میلیارد ریال`;
    }
    if (val >= 1000000) {
      const millions = val / 1000000;
      return `${millions.toLocaleString("fa-IR", { maximumFractionDigits: 1 })} میلیون ریال`;
    }
    return `${val.toLocaleString("fa-IR")} ریال`;
  };

  const buildExecutiveReportParts = () => {
    const approvedStatementsCount = isCBS
      ? cbsStatements.filter((s) => String(s.projectId) === String(selectedProjectId) && !isDocumentArchived(s)).length
      : statements.filter((s) => String(s.projectId) === String(selectedProjectId) && !isDocumentArchived(s)).length;
    const activeMinutesCount = minutes.filter(
      (m) => String(m.projectId) === String(selectedProjectId) && !isDocumentArchived(m),
    ).length;

    const kpiSectionHtml = `
      <section class="block-gap keep-together">
        <div class="section-bar">۱. شاخص‌های کلان عملکرد و پیشرفت (EVM &amp; KPIs)</div>
        <table class="formal-table compact-table center-cells">
          <thead>
            <tr>
              <th>پیشرفت واقعی فیزیکی</th>
              <th>پیشرفت برنامه‌ای</th>
              <th>مبلغ اولیه پیمان</th>
              <th>کارکرد مالی مصوب</th>
              <th>شاخص زمانی (SPI)</th>
              <th>شاخص هزینه (CPI)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="num-cell strong">${calculatedProgress.toLocaleString('fa-IR')}٪</td>
              <td class="num-cell strong">${plannedProgress.toLocaleString('fa-IR')}٪</td>
              <td class="center-cell strong">${escapeHtml(formatCurrency(calculatedBudget))}</td>
              <td class="center-cell strong">${escapeHtml(formatCurrency(calculatedSpent))} (${budgetUtilizationPercent}٪)</td>
              <td class="num-cell strong">${spi.toFixed(2)}</td>
              <td class="num-cell strong">${cpi.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>
      </section>
    `;

    const modulesTableHtml = `
      <section class="block-gap">
        <div class="section-bar">۲. جدول تفکیکی وضعیت بخش‌ها و ماژول‌های تخصصی پروژه</div>
        <table class="formal-table compact-table">
          <thead>
            <tr>
              <th style="width: 155px;">بخش تخصصی</th>
              <th style="width: 165px;">وضعیت و حجم ثبت‌شده</th>
              <th style="width: 170px;">شاخص کلیدی</th>
              <th>آخرین وضعیت عملکردی</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="desc-cell strong">عملیات اجرایی و کارگاه</td>
              <td class="desc-cell">${projectReports.length.toLocaleString('fa-IR')} گزارش روزانه ثبت‌شده</td>
              <td class="center-cell">${laborCount.toLocaleString('fa-IR')} نفر نیرو (${subcontractorCount.toLocaleString('fa-IR')} پیمانکار)</td>
              <td class="desc-cell">${unresolvedProblemsCount === 0 ? 'بدون مانع اجرایی حاد' : `${unresolvedProblemsCount.toLocaleString('fa-IR')} مانع فعال کارگاهی`}</td>
            </tr>
            <tr>
              <td class="desc-cell strong">دفتر فنی و قراردادها</td>
              <td class="desc-cell">${approvedStatementsCount.toLocaleString('fa-IR')} صورت‌وضعیت تاییدشده</td>
              <td class="center-cell">${escapeHtml(formatCurrency(calculatedSpent))}</td>
              <td class="desc-cell">${activeMinutesCount.toLocaleString('fa-IR')} صورت‌جلسه کارگاهی در جریان</td>
            </tr>
            <tr>
              <td class="desc-cell strong">کنترل کیفیت (QC)</td>
              <td class="desc-cell">${projectQcInspections.length.toLocaleString('fa-IR')} بازرسی کیفی و تست</td>
              <td class="center-cell">${openNcrsCount.toLocaleString('fa-IR')} عدم‌انطباق باز</td>
              <td class="desc-cell">${(projectNcrs.length - openNcrsCount).toLocaleString('fa-IR')} مورد عدم‌انطباق با موفقیت رفع گردید</td>
            </tr>
            <tr>
              <td class="desc-cell strong">ایمنی و بهداشت (HSE)</td>
              <td class="desc-cell">${allProjectPermits.length.toLocaleString('fa-IR')} مجوز کار گرم/ارتفاع (PTW)</td>
              <td class="center-cell strong">نمره ایمنی ${safetyScore.toLocaleString('fa-IR')}/۱۰۰</td>
              <td class="desc-cell">${projectIncidents.length === 0 ? 'صفر حادثه (محیط کاملاً ایمن)' : `${projectIncidents.length.toLocaleString('fa-IR')} حادثه ثبت‌شده`}</td>
            </tr>
            <tr>
              <td class="desc-cell strong">تدارکات و زنجیره مصالح</td>
              <td class="desc-cell">${projectMrs.length.toLocaleString('fa-IR')} تقاضای خرید کالا (MRS)</td>
              <td class="center-cell">${projectMiv.length.toLocaleString('fa-IR')} رسید انبار MIV</td>
              <td class="desc-cell">${pendingMrsCount === 0 ? 'کلیه تقاضاها اقدام شده‌اند' : `${pendingMrsCount.toLocaleString('fa-IR')} تقاضا در انتظار تامین`}</td>
            </tr>
            <tr>
              <td class="desc-cell strong">مکاتبات و ادعاها</td>
              <td class="desc-cell">${projectLetters.length.toLocaleString('fa-IR')} نامه وارده و صادره</td>
              <td class="center-cell">${projectDelayClaims.length.toLocaleString('fa-IR')} پرونده تاخیرات</td>
              <td class="desc-cell">${totalRequestedExtensionDays.toLocaleString('fa-IR')} روز درخواست تمدید مجاز و ادعا</td>
            </tr>
          </tbody>
        </table>
      </section>
    `;

    const signatories = resolveAggregatedSignatories([], currentProject, true);

    return assembleOfficialReportParts({
      project: currentProject,
      reportTitle: 'گزارش مدیریتی و پایش جامع عملکرد پروژه',
      subTitle: `ساختار پیمان: ${contractTypeShortLabel}`,
      docCode: `EXEC-DASH-${String(currentProject.contractNumber || currentProject.id || '01').replace(/\s+/g, '')}`,
      scopeText: 'گزارش کلان مدیریتی',
      orientation: 'portrait',
      innerSectionsHtml: `${kpiSectionHtml}${modulesTableHtml}`,
      signatories,
    });
  };

  const handleOpenReportModal = () => {
    setIsReportModalOpen(true);
  };

  const handlePrintDocument = () => {
    setReportGenerating(true);
    try {
      const parts = buildExecutiveReportParts();
      triggerSynchronousPortalPrint(
        parts.portalCss,
        parts.bodyHtml,
        parts.title,
        parts.standaloneHtml,
        parts.docCode,
      );
    } catch (err) {
      console.error('Print error:', err);
    } finally {
      setReportGenerating(false);
    }
  };

  const handleCopyReportSummary = () => {
    const summaryText = `
گزارش جامع وضعیت و کنترل مدیریتی پروژه
نام پروژه: ${currentProject.title}
شماره پیمان: ${currentProject.contractNumber || '---'}
کارفرما: ${currentProject.employerName || '---'} | مشاور: ${currentProject.consultantName || '---'} | پیمانکار: ${currentProject.contractorName || '---'}
تاریخ استخراج گزارش: ${new Date().toLocaleDateString('fa-IR')}

========================================
۱. شاخص‌های عملکرد کلان (EVM & KPIs)
========================================
• پیشرفت واقعی فیزیکی: ${calculatedProgress.toLocaleString("fa-IR")}٪
• پیشرفت برنامه‌ای: ${plannedProgress.toLocaleString("fa-IR")}٪
• وضعیت انحراف فیزیکی: ${calculatedProgress >= plannedProgress ? "مطابق برنامه زمان‌بندی" : "دارای انحراف تاخیری"}
• مبلغ اولیه پیمان: ${formatCurrency(calculatedBudget)}
• کل کارکرد مالی مصوب: ${formatCurrency(calculatedSpent)} (${budgetUtilizationPercent}٪ جذب اعتبارات)
• شاخص بازدهی زمانی (SPI): ${spi.toFixed(2)} (${spi >= 1 ? 'مطلوب' : 'دارای تاخیر'})
• شاخص بازدهی هزینه (CPI): ${cpi.toFixed(2)} (${cpi >= 1 ? 'بهینه' : 'مازاد بر بودجه'})

========================================
۲. خلاصه وضعیت بخش‌های اجرایی و تخصصی
========================================
• عملیات اجرایی کارگاه: ${laborCount} نفر نیروی فعال (${subcontractorCount} پیمانکار، ${directCount} امانی، ${adminCount} ستادی) | ${activeMachineryCount} دستگاه ماشین‌آلات | ${unresolvedProblemsCount === 0 ? "بدون مانع فعال" : `${unresolvedProblemsCount} مانع فعال کارگاهی`}
• کنترل کیفیت (QC): ${projectQcInspections.length} بازرسی فنی ثبت‌شده | ${openNcrsCount} عدم انطباق فعال | ${projectNcrs.length - openNcrsCount} عدم انطباق رفع‌شده
• ایمنی و بهداشت (HSE): نمره ایمنی ${safetyScore}/۱۰۰ | ${allProjectPermits.length} مجوز کار فعال PTW | حوادث کارگاهی: ${projectIncidents.length === 0 ? "صفر (ایمن)" : `${projectIncidents.length} حادثه`}
• تدارکات و مصالح: ${projectMrs.length} تقاضای خرید کالا MRS (${pendingMrsCount} در جریان) | ${projectMiv.length} رسید ورود انبار MIV
• مکاتبات و جلسات: ${projectLetters.length} نامه وارده/صادره (${pendingLettersCount} نیازمند پاسخ) | ${projectMeetings.length} صورت‌جلسه مصوب
• تاخیرات و ادعاها: ${projectDelayClaims.length} پرونده تاخیرات (${totalRequestedExtensionDays} روز درخواست تمدید)

تهیه شده توسط سامانه جامع مدیریت و کنترل پروژه همیار
    `.trim();

    navigator.clipboard.writeText(summaryText).then(() => {
      setCopySuccess(true);
      appToast.success('خلاصه متنی گزارش مدیریتی در کلیپ‌بورد کپی شد.');
      setTimeout(() => setCopySuccess(false), 2500);
    }).catch(() => {
      appToast.error('امکان کپی خودکار در این مرورگر وجود ندارد.');
    });
  };

  const budgetUtilizationPercent = calculatedBudget > 0 ? Math.min(100, Math.round((calculatedSpent / calculatedBudget) * 100)) : 0;
  const progressGap = Number((calculatedProgress - plannedProgress).toFixed(1));

  // Live DCC Archive summary (recomputed when dccRefreshTick updates)
  const dccSummary = useMemo(() => {
    void dccRefreshTick;
    const visDocs = DccService.getVisibleDocuments(selectedProjectId, currentUser);
    const visTrns = DccService.getVisibleTransmittals(selectedProjectId, currentUser, visDocs);
    return DccService.getKpis(visDocs, selectedProjectId, visTrns);
  }, [selectedProjectId, currentUser, dccRefreshTick]);

  // Financial composition donut data (Monochrome Efferd palette)
  const financialDonutData = useMemo(() => {
    if (calculatedBudget <= 0) {
      return [
        { name: 'اعتبار تعریف‌نشده', value: 100, amount: 0, fill: 'var(--chart-5)' },
      ];
    }
    const spentPct = Math.min(100, Math.max(0, Math.round((calculatedSpent / calculatedBudget) * 100)));
    const plannedGapAmount = Math.max(0, plannedValue - calculatedSpent);
    const plannedGapPct = Math.min(100 - spentPct, Math.max(0, Math.round((plannedGapAmount / calculatedBudget) * 100)));
    const remainingPct = Math.max(0, 100 - spentPct - plannedGapPct);
    const remainingAmount = Math.max(0, calculatedBudget - Math.max(calculatedSpent, plannedValue));

    return [
      { name: 'کارکرد مصوب', value: spentPct, amount: calculatedSpent, fill: 'var(--chart-1)' },
      { name: 'فاصله تا برنامه', value: plannedGapPct, amount: plannedGapAmount, fill: 'var(--chart-3)' },
      { name: 'مانده اعتبار پیمان', value: remainingPct, amount: remainingAmount, fill: 'var(--chart-5)' },
    ].filter((item) => item.value > 0);
  }, [calculatedBudget, calculatedSpent, plannedValue]);

  const avgHealthScore = useMemo(() => {
    if (healthRadarData.length === 0) return 0;
    const sum = healthRadarData.reduce((acc, item) => acc + (Number(item.value) || 0), 0);
    return Math.round(sum / healthRadarData.length);
  }, [healthRadarData]);

  const projectStatementsList = useMemo(() => {
    const list = isCBS
      ? cbsStatements.filter((s) => String(s.projectId) === String(selectedProjectId) && !isDocumentArchived(s))
      : statements.filter((s) => String(s.projectId) === String(selectedProjectId) && !isDocumentArchived(s));
    return [...list].slice(-6).reverse();
  }, [isCBS, cbsStatements, statements, selectedProjectId]);

  const operationalDisciplines: Array<{
    id: Exclude<DrilldownType, null>;
    moduleTab: string;
    title: string;
    subtitle: string;
    metric: string;
    statusTone: 'positive' | 'neutral' | 'negative';
    icon: React.ReactNode;
  }> = [
    {
      id: 'EXECUTION',
      moduleTab: 'daily-reports',
      title: 'عملیات اجرایی کارگاه',
      subtitle: `${projectReports.length.toLocaleString('fa-IR')} گزارش روزانه`,
      metric: `${laborCount.toLocaleString('fa-IR')} نفر`,
      statusTone: unresolvedProblemsCount === 0 ? 'positive' : 'negative',
      icon: <HardHat size={15} strokeWidth={1.5} />,
    },
    {
      id: 'FINANCIAL',
      moduleTab: isCBS ? 'cbs-statements' : 'statements',
      title: 'دفتر فنی و مالی',
      subtitle: `${projectStatementsList.length.toLocaleString('fa-IR')} صورت‌وضعیت ثبت‌شده`,
      metric: `${budgetUtilizationPercent.toLocaleString('fa-IR')}٪`,
      statusTone: cpi >= 1 ? 'positive' : cpi > 0 ? 'negative' : 'neutral',
      icon: <Wallet size={15} strokeWidth={1.5} />,
    },
    {
      id: 'QC',
      moduleTab: 'qc',
      title: 'کنترل کیفیت (QC)',
      subtitle: `${projectQcInspections.length.toLocaleString('fa-IR')} بازرسی · ${openNcrsCount.toLocaleString('fa-IR')} NCR باز`,
      metric: `${qcApprovalRate.toLocaleString('fa-IR')}٪`,
      statusTone: openNcrsCount === 0 ? 'positive' : 'negative',
      icon: <ClipboardCheck size={15} strokeWidth={1.5} />,
    },
    {
      id: 'HSE',
      moduleTab: 'hse',
      title: 'ایمنی و بهداشت (HSE)',
      subtitle: `${allProjectPermits.length.toLocaleString('fa-IR')} مجوز PTW · ${projectIncidents.length.toLocaleString('fa-IR')} حادثه`,
      metric: hasHseActivity ? `${safetyScore.toLocaleString('fa-IR')}/۱۰۰` : '—',
      statusTone: projectIncidents.length === 0 ? 'positive' : 'negative',
      icon: <Shield size={15} strokeWidth={1.5} />,
    },
    {
      id: 'MATERIALS',
      moduleTab: 'materials',
      title: 'تدارکات و مصالح',
      subtitle: `${projectMrs.length.toLocaleString('fa-IR')} تقاضای MRS · ${projectMiv.length.toLocaleString('fa-IR')} رسید MIV`,
      metric: `${pendingMrsCount.toLocaleString('fa-IR')} باز`,
      statusTone: pendingMrsCount === 0 ? 'positive' : 'neutral',
      icon: <Layers size={15} strokeWidth={1.5} />,
    },
    {
      id: 'COMMUNICATIONS',
      moduleTab: 'communications',
      title: 'مکاتبات و تاخیرات',
      subtitle: `${projectLetters.length.toLocaleString('fa-IR')} مکاتبه · ${projectDelayClaims.length.toLocaleString('fa-IR')} ادعا`,
      metric: `${pendingLettersCount.toLocaleString('fa-IR')} منتظر`,
      statusTone: pendingLettersCount === 0 ? 'positive' : 'neutral',
      icon: <MessageSquare size={15} strokeWidth={1.5} />,
    },
  ];

  const chartTooltipStyle: React.CSSProperties = {
    backgroundColor: 'hsl(var(--popover))',
    border: '1px solid hsl(var(--border))',
    borderRadius: '0.5rem',
    color: 'hsl(var(--popover-foreground))',
    fontSize: '12px',
    direction: 'rtl',
    textAlign: 'right',
    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
  };

  return (
    <div className="space-y-4 pb-12 text-right font-['Vazirmatn']" dir="rtl">
      {/* Top Executive Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-lg font-semibold tracking-tight text-foreground">
              {currentProject.title}
            </h1>
            {currentProject.contractNumber && (
              <Badge variant="outline" className="font-mono text-[11px]" dir="ltr">
                {currentProject.contractNumber}
              </Badge>
            )}
            <Badge variant="secondary" className="text-[11px]">
              {contractTypeShortLabel}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>
              کارفرما: <strong className="font-medium text-foreground">{currentProject.employerName || '---'}</strong>
            </span>
            <span className="text-border">|</span>
            <span>
              مشاور: <strong className="font-medium text-foreground">{currentProject.consultantName || '---'}</strong>
            </span>
            <span className="text-border">|</span>
            <span>
              پیمانکار: <strong className="font-medium text-foreground">{currentProject.contractorName || '---'}</strong>
            </span>
            <span className="text-border">|</span>
            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
              SPI:{' '}
              <strong className={spi >= 1 ? 'text-emerald-600 dark:text-emerald-400' : spi > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'}>
                {spi > 0 ? spi.toFixed(2) : '—'}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
              CPI:{' '}
              <strong className={cpi >= 1 ? 'text-emerald-600 dark:text-emerald-400' : cpi > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-foreground'}>
                {cpi > 0 ? cpi.toFixed(2) : '—'}
              </strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Compact Project Switcher */}
          <div className="flex items-center gap-1.5 rounded-lg border border-input bg-background px-2.5 h-8 text-xs">
            <Building2 size={14} strokeWidth={1.5} className="text-muted-foreground shrink-0" />
            <select
              value={selectedProjectId}
              onChange={(e) => handleProjectChange(e.target.value)}
              className="max-w-[210px] truncate bg-transparent text-xs font-medium text-foreground outline-none cursor-pointer"
              aria-label="انتخاب پروژه فعال"
            >
              {accessibleProjects.length === 0 ? (
                <option value="" className="bg-popover text-popover-foreground">پروژه‌ای یافت نشد</option>
              ) : (
                accessibleProjects.map((p) => (
                  <option key={p.id} value={p.id} className="bg-popover text-popover-foreground">
                    {p.title}
                  </option>
                ))
              )}
            </select>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<FolderArchive size={14} strokeWidth={1.5} />}
            onClick={() => navigateToModule('dcc')}
          >
            آرشیو فنی (DCC)
          </Button>

          <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={reportGenerating}
            leftIcon={<Printer size={14} strokeWidth={1.5} />}
            onClick={handleOpenReportModal}
          >
            گزارش مدیریتی
          </Button>
        </div>
      </div>

      {/* Row 1: 4 Monochrome KPI Stat Cards (Efferd Stats pattern) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* KPI 1: Physical Progress */}
        <Card
          onClick={() => setActiveDrilldown('PROGRESS')}
          className="cursor-pointer transition-colors hover:border-foreground/25"
        >
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
            <CardDescription className="text-xs font-medium text-muted-foreground">
              پیشرفت واقعی فیزیکی
            </CardDescription>
            <TrendingUp size={15} strokeWidth={1.5} className="text-muted-foreground" />
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                {calculatedProgress.toLocaleString('fa-IR')}٪
              </span>
              <Delta
                value={`${progressGap >= 0 ? '+' : ''}${progressGap.toLocaleString('fa-IR')}٪`}
                direction={progressGap > 0 ? 'up' : progressGap < 0 ? 'down' : 'neutral'}
                variant="badge"
              />
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-foreground transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, calculatedProgress))}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>برنامه‌ای: {plannedProgress.toLocaleString('fa-IR')}٪</span>
              <span className="font-mono tabular-nums">SPI {spi > 0 ? spi.toFixed(2) : '—'}</span>
            </div>
          </CardContent>
        </Card>

        {/* KPI 2: Financial Absorption */}
        <Card
          onClick={() => setActiveDrilldown('FINANCIAL')}
          className="cursor-pointer transition-colors hover:border-foreground/25"
        >
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
            <CardDescription className="text-xs font-medium text-muted-foreground">
              کارکرد و جذب اعتبارات
            </CardDescription>
            <Wallet size={15} strokeWidth={1.5} className="text-muted-foreground" />
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                {budgetUtilizationPercent.toLocaleString('fa-IR')}٪
              </span>
              <Delta
                value={
                  cpi > 0
                    ? `${cpi >= 1 ? '+' : ''}${Number(((cpi - 1) * 100).toFixed(1)).toLocaleString('fa-IR')}٪`
                    : '—'
                }
                direction={cpi > 1 ? 'up' : cpi > 0 && cpi < 1 ? 'down' : 'neutral'}
                variant="badge"
              />
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-foreground transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, budgetUtilizationPercent))}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span className="truncate">{formatCurrency(calculatedSpent)}</span>
              <span className="shrink-0 font-mono tabular-nums">CPI {cpi > 0 ? cpi.toFixed(2) : '—'}</span>
            </div>
          </CardContent>
        </Card>

        {/* KPI 3: HSE Safety Score */}
        <Card
          onClick={() => setActiveDrilldown('HSE')}
          className="cursor-pointer transition-colors hover:border-foreground/25"
        >
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
            <CardDescription className="text-xs font-medium text-muted-foreground">
              امتیاز ایمنی و بهداشت (HSE)
            </CardDescription>
            <Shield size={15} strokeWidth={1.5} className="text-muted-foreground" />
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                {hasHseActivity ? `${safetyScore.toLocaleString('fa-IR')}/۱۰۰` : '—'}
              </span>
              <Badge variant={projectIncidents.length === 0 ? 'success' : 'destructive'}>
                {projectIncidents.length === 0 ? 'بدون حادثه' : `${projectIncidents.length.toLocaleString('fa-IR')} حادثه`}
              </Badge>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-foreground transition-all duration-300"
                style={{ width: `${hasHseActivity ? Math.min(100, Math.max(0, safetyScore)) : 0}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>{allProjectPermits.length.toLocaleString('fa-IR')} مجوز کار PTW</span>
              <span>{liveHseStats.openHseNcrCount.toLocaleString('fa-IR')} عدم‌انطباق ایمنی</span>
            </div>
          </CardContent>
        </Card>

        {/* KPI 4: QC Approval & Workforce */}
        <Card
          onClick={() => setActiveDrilldown('QC')}
          className="cursor-pointer transition-colors hover:border-foreground/25"
        >
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
            <CardDescription className="text-xs font-medium text-muted-foreground">
              تایید کنترل کیفیت و نیروی کارگاه
            </CardDescription>
            <ClipboardCheck size={15} strokeWidth={1.5} className="text-muted-foreground" />
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                {qcApprovalRate.toLocaleString('fa-IR')}٪
              </span>
              <Badge variant={openNcrsCount === 0 ? 'outline' : 'warning'}>
                {openNcrsCount === 0 ? '۰ NCR باز' : `${openNcrsCount.toLocaleString('fa-IR')} NCR باز`}
              </Badge>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-foreground transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, qcApprovalRate))}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>{projectQcInspections.length.toLocaleString('fa-IR')} بازرسی فنی</span>
              <span>{laborCount.toLocaleString('fa-IR')} نفر · {activeMachineryCount.toLocaleString('fa-IR')} ماشین‌آلات</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Row 2: S-Curve AreaChart (3 cols) + Financial Composition Donut (1 col) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        {/* S-Curve Monochrome AreaChart */}
        <Card className="lg:col-span-3 flex flex-col">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <CardTitle>منحنی تجمعی پیشرفت پروژه (S-Curve)</CardTitle>
                <Delta
                  value={`${progressGap >= 0 ? '+' : ''}${progressGap.toLocaleString('fa-IR')}٪`}
                  direction={progressGap > 0 ? 'up' : progressGap < 0 ? 'down' : 'neutral'}
                  variant="badge"
                />
              </div>
              <CardDescription>
                مقایسه تجمعی پیشرفت برنامه‌ای، واقعی فیزیکی و جذب مالی پیمان در دوره‌های گزارش‌دهی
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={sCurveSeriesFilter}
                onChange={(e) => setSCurveSeriesFilter(e.target.value as 'ALL' | 'PROGRESS' | 'FINANCIAL')}
                className="h-8 rounded-lg border border-input bg-background px-2.5 text-xs font-medium text-foreground outline-none cursor-pointer"
                aria-label="فیلتر سری‌های منحنی S-Curve"
              >
                <option value="ALL" className="bg-popover text-popover-foreground">نمایش جامع (برنامه، واقعی، مالی)</option>
                <option value="PROGRESS" className="bg-popover text-popover-foreground">فقط فیزیکی (برنامه و واقعی)</option>
                <option value="FINANCIAL" className="bg-popover text-popover-foreground">فقط مالی و برنامه‌ای</option>
              </select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => navigateToModule('planning')}
              >
                برنامه‌ریزی
              </Button>
            </div>
          </CardHeader>
          <CardContent className="flex-1 pt-4">
            {sCurveData.length === 0 ? (
              <div className="flex h-[260px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/30 p-6 text-center">
                <Activity size={24} strokeWidth={1.5} className="text-muted-foreground" />
                <p className="text-sm font-medium text-foreground">داده‌ای برای ترسیم منحنی S-Curve ثبت نشده است</p>
                <p className="text-xs text-muted-foreground">
                  با ثبت فعالیت‌های زمان‌بندی یا حداقل دو صورت‌وضعیت، منحنی پیشرفت به‌صورت خودکار محاسبه می‌شود.
                </p>
              </div>
            ) : (
              <div className="h-[260px] w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={sCurveData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="efferdActualGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                      </linearGradient>
                      <linearGradient id="efferdFinancialGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--chart-2)" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="var(--chart-2)" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickMargin={8}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `${v}%`}
                    />
                    <Tooltip
                      contentStyle={chartTooltipStyle}
                      formatter={(val: any, name: string) => [`${Number(val ?? 0).toLocaleString('fa-IR')}٪`, name]}
                    />
                    <Area
                      type="natural"
                      dataKey="planned"
                      name="برنامه‌ای"
                      stroke="var(--chart-3)"
                      strokeWidth={1.75}
                      strokeDasharray="4 4"
                      fill="none"
                      dot={false}
                    />
                    {(sCurveSeriesFilter === 'ALL' || sCurveSeriesFilter === 'PROGRESS') && (
                      <Area
                        type="natural"
                        dataKey="actual"
                        name="پیشرفت واقعی"
                        stroke="var(--chart-1)"
                        strokeWidth={2}
                        fill="url(#efferdActualGrad)"
                        dot={{ r: 2.5, fill: 'var(--chart-1)', strokeWidth: 0 }}
                        activeDot={{ r: 4 }}
                        connectNulls
                      />
                    )}
                    {(sCurveSeriesFilter === 'ALL' || sCurveSeriesFilter === 'FINANCIAL') && (
                      <Area
                        type="natural"
                        dataKey="financial"
                        name="جذب مالی"
                        stroke="var(--chart-2)"
                        strokeWidth={1.75}
                        fill="url(#efferdFinancialGrad)"
                        dot={false}
                        connectNulls
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
          <CardFooter className="justify-between border-t border-border py-2.5 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ backgroundColor: 'var(--chart-1)' }} />
                پیشرفت واقعی
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ backgroundColor: 'var(--chart-3)' }} />
                برنامه مبنا
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ backgroundColor: 'var(--chart-2)' }} />
                جذب مالی
              </span>
            </div>
            <span className="font-mono tabular-nums">
              {sCurveData.length.toLocaleString('fa-IR')} دوره
            </span>
          </CardFooter>
        </Card>

        {/* Financial Composition Monochrome Donut */}
        <Card className="lg:col-span-1 flex flex-col">
          <CardHeader className="border-b border-border pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle>ترکیب اعتبار پیمان</CardTitle>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setActiveDrilldown('FINANCIAL')}
                title="جزئیات مالی"
              >
                <ArrowUpLeft size={14} strokeWidth={1.5} />
              </Button>
            </div>
            <CardDescription className="truncate">
              مبلغ پیمان: {formatCurrency(calculatedBudget)}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between pt-4">
            <div className="h-[180px] w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Tooltip
                    contentStyle={chartTooltipStyle}
                    formatter={(val: any, name: string) => [`${Number(val ?? 0).toLocaleString('fa-IR')}٪`, name]}
                  />
                  <Pie
                    data={financialDonutData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={44}
                    outerRadius={74}
                    paddingAngle={2}
                    cornerRadius={5}
                    stroke="none"
                  >
                    {financialDonutData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.fill} />
                    ))}
                    <LabelList
                      dataKey="value"
                      position="inside"
                      fill="hsl(var(--primary-foreground))"
                      fontSize={10}
                      formatter={(val: any) => (Number(val) >= 12 ? `${val}%` : '')}
                    />
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-3 space-y-2 border-t border-border pt-3">
              {financialDonutData.map((item, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-2 truncate text-muted-foreground">
                    <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: item.fill }} />
                    <span className="truncate">{item.name}</span>
                  </span>
                  <span className="shrink-0 font-mono font-medium tabular-nums text-foreground">
                    {item.value.toLocaleString('fa-IR')}٪
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Row 3: Pill BarChart (Workforce & Machinery) + LineChart (6-Dimension Health) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        {/* Monochrome Pill BarChart */}
        <Card className="lg:col-span-2 flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3">
            <div className="space-y-1">
              <CardTitle>ترکیب نیروی انسانی و ماشین‌آلات کارگاه</CardTitle>
              <CardDescription>
                بر اساس آخرین گزارش روزانه ثبت‌شده در سامانه
              </CardDescription>
            </div>
            <Badge variant="outline" className="font-mono tabular-nums">
              {(laborCount + activeMachineryCount).toLocaleString('fa-IR')} واحد فعال
            </Badge>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="h-[220px] w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={resourceBreakdownData} margin={{ top: 20, right: 8, left: -16, bottom: 0 }} barSize={32}>
                  <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="category"
                    tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickMargin={8}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={chartTooltipStyle}
                    cursor={{ fill: 'hsl(var(--muted) / 0.4)' }}
                    formatter={(val: any) => [`${Number(val ?? 0).toLocaleString('fa-IR')}`, 'تعداد فعال']}
                  />
                  <Bar
                    dataKey="count"
                    fill="var(--chart-1)"
                    radius={[6, 6, 6, 6]}
                    background={{ fill: 'hsl(var(--muted))', radius: 6 }}
                  >
                    <LabelList
                      dataKey="count"
                      position="top"
                      fill="hsl(var(--foreground))"
                      fontSize={11}
                      formatter={(val: any) => Number(val ?? 0).toLocaleString('fa-IR')}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        {/* Monochrome LineChart: 6-Dimension Project Health */}
        <Card className="lg:col-span-2 flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3">
            <div className="space-y-1">
              <CardTitle>پایش سلامت شش‌گانه عملکرد پروژه</CardTitle>
              <CardDescription>
                ارزیابی هم‌زمان HSE، کنترل کیفیت، پیشرفت، هزینه، تدارکات و مکاتبات
              </CardDescription>
            </div>
            <Badge variant={avgHealthScore >= 75 ? 'success' : avgHealthScore >= 50 ? 'secondary' : 'warning'} className="font-mono tabular-nums">
              میانگین {avgHealthScore.toLocaleString('fa-IR')}٪
            </Badge>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="h-[220px] w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={healthRadarData} margin={{ top: 20, right: 18, left: -12, bottom: 0 }}>
                  <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="subject"
                    tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    tickMargin={8}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <Tooltip
                    contentStyle={chartTooltipStyle}
                    formatter={(val: any) => [`${Number(val ?? 0).toLocaleString('fa-IR')}٪`, 'امتیاز شاخص']}
                  />
                  <Line
                    type="monotone"
                    dataKey="value"
                    stroke="var(--chart-1)"
                    strokeWidth={2}
                    dot={{ r: 3.5, fill: 'var(--chart-1)', stroke: 'hsl(var(--card))', strokeWidth: 1.5 }}
                    activeDot={{ r: 5 }}
                  >
                    <LabelList
                      dataKey="value"
                      position="top"
                      offset={8}
                      fill="hsl(var(--foreground))"
                      fontSize={10}
                      formatter={(val: any) => `${Number(val ?? 0).toLocaleString('fa-IR')}٪`}
                    />
                  </Line>
                </LineChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Row 4: Operational Disciplines (1 col) + Milestones/Statements Table (2 cols) + Status/DCC/Weather Feed (1 col) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        {/* Column 1: 6 Operational Disciplines (TeamOnDuty style) */}
        <Card className="lg:col-span-1 flex flex-col">
          <CardHeader className="border-b border-border pb-3">
            <CardTitle>واحدهای اجرایی پروژه</CardTitle>
            <CardDescription>مشاهده جزئیات تحلیلی هر بخش</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0 flex-1">
            {operationalDisciplines.map((disc) => (
              <div
                key={disc.id}
                onClick={() => setActiveDrilldown(disc.id)}
                className="group flex items-center justify-between gap-2.5 px-4 py-2.5 transition-colors hover:bg-muted/50 cursor-pointer"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-foreground">
                    {disc.icon}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-foreground">{disc.title}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{disc.subtitle}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span
                    className={`font-mono text-xs font-medium tabular-nums ${
                      disc.statusTone === 'positive'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : disc.statusTone === 'negative'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-foreground'
                    }`}
                  >
                    {disc.metric}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigateToModule(disc.moduleTab);
                    }}
                    className="flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-60 transition-opacity hover:bg-accent hover:text-foreground group-hover:opacity-100"
                    title={`ورود به بخش ${disc.title}`}
                  >
                    <ArrowUpLeft size={13} strokeWidth={1.5} />
                  </button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Column 2-3: Milestones & Statements Table (RecentConversations style) */}
        <Card className="lg:col-span-2 flex flex-col">
          <CardHeader className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between border-b border-border pb-3">
            <div>
              <CardTitle>
                {tableTab === 'MILESTONES' ? 'فعالیت‌های کلیدی برنامه زمان‌بندی' : 'آخرین صورت‌وضعیت‌های ثبت‌شده'}
              </CardTitle>
              <CardDescription>
                {tableTab === 'MILESTONES'
                  ? 'کلیک روی هر ردیف جهت مشاهده بازه زمانی و وزن فعالیت'
                  : 'فهرست جدیدترین صورت‌وضعیت‌های مالی و کارکرد پروژه'}
              </CardDescription>
            </div>
            <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setTableTab('MILESTONES')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  tableTab === 'MILESTONES'
                    ? 'bg-background text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                فعالیت‌ها ({projPlanningActivities.length.toLocaleString('fa-IR')})
              </button>
              <button
                type="button"
                onClick={() => setTableTab('STATEMENTS')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  tableTab === 'STATEMENTS'
                    ? 'bg-background text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                صورت‌وضعیت‌ها ({projectStatementsList.length.toLocaleString('fa-IR')})
              </button>
            </div>
          </CardHeader>

          <CardContent className="flex-1 p-0 overflow-x-auto">
            {tableTab === 'MILESTONES' ? (
              projPlanningActivities.length === 0 ? (
                <div className="flex h-52 flex-col items-center justify-center gap-2 p-6 text-center">
                  <Calendar size={22} strokeWidth={1.5} className="text-muted-foreground" />
                  <p className="text-xs font-medium text-foreground">هنوز فعالیتی در برنامه زمان‌بندی ثبت نشده است</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => navigateToModule('planning')}>
                    تعریف برنامه زمان‌بندی
                  </Button>
                </div>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/30 text-muted-foreground">
                      <th className="px-4 py-2.5 font-medium">شرح فعالیت</th>
                      <th className="px-3 py-2.5 font-medium text-center">وزن</th>
                      <th className="px-3 py-2.5 font-medium text-center">پیشرفت</th>
                      <th className="px-4 py-2.5 font-medium text-left">وضعیت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {projPlanningActivities.slice(0, 6).map((act) => {
                      const prog = Number(act.actualProgress ?? 0);
                      const isSelected = selectedMilestone === act.id;
                      return (
                        <React.Fragment key={act.id}>
                          <tr
                            onClick={() => setSelectedMilestone(isSelected ? null : act.id)}
                            className="cursor-pointer transition-colors hover:bg-muted/40"
                          >
                            <td className="px-4 py-2.5 font-medium text-foreground max-w-[240px] truncate">
                              {act.code ? `${act.code} · ` : ''}
                              {act.title}
                            </td>
                            <td className="px-3 py-2.5 text-center font-mono tabular-nums text-muted-foreground">
                              {Number(act.weightPercent || 0).toLocaleString('fa-IR')}٪
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="flex items-center justify-center gap-2">
                                <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
                                  <div
                                    className="h-full rounded-full bg-foreground"
                                    style={{ width: `${Math.min(100, Math.max(0, prog))}%` }}
                                  />
                                </div>
                                <span className="font-mono tabular-nums text-foreground">
                                  {prog.toLocaleString('fa-IR')}٪
                                </span>
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-left">
                              <Badge variant={prog >= 100 ? 'success' : prog > 0 ? 'secondary' : 'outline'}>
                                {prog >= 100 ? 'تکمیل‌شده' : prog > 0 ? 'در حال اجرا' : 'شروع‌نشده'}
                              </Badge>
                            </td>
                          </tr>
                          {isSelected && (
                            <tr className="bg-muted/25">
                              <td colSpan={4} className="px-4 py-2 text-[11px] text-muted-foreground">
                                شروع برنامه‌ای: <strong className="text-foreground">{act.baselineStartDate || '---'}</strong> · پایان برنامه‌ای:{' '}
                                <strong className="text-foreground">{act.baselineEndDate || '---'}</strong> · وزن فعالیت:{' '}
                                <strong className="text-foreground">{Number(act.weightPercent || 0).toLocaleString('fa-IR')}٪</strong>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              )
            ) : projectStatementsList.length === 0 ? (
              <div className="flex h-52 flex-col items-center justify-center gap-2 p-6 text-center">
                <FileText size={22} strokeWidth={1.5} className="text-muted-foreground" />
                <p className="text-xs font-medium text-foreground">صورت‌وضعیتی برای این پروژه ثبت نشده است</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => navigateToModule(isCBS ? 'cbs-statements' : 'statements')}
                >
                  ثبت صورت‌وضعیت جدید
                </Button>
              </div>
            ) : (
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/30 text-muted-foreground">
                    <th className="px-4 py-2.5 font-medium">شماره / عنوان</th>
                    <th className="px-3 py-2.5 font-medium">تاریخ</th>
                    <th className="px-3 py-2.5 font-medium text-left">مبلغ کارکرد</th>
                    <th className="px-4 py-2.5 font-medium text-left">وضعیت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {projectStatementsList.map((stmt: any, idx: number) => {
                    const amount = Number(
                      stmt.finalTotalAmount ??
                        stmt.totalAmount ??
                        stmt.cumulativeAmount ??
                        stmt.grossAmount ??
                        0,
                    );
                    const statusRaw = String(stmt.status || stmt.workflowStatus || '').toUpperCase();
                    const isApproved = statusRaw.includes('APPROV') || statusRaw === 'FINAL';
                    return (
                      <tr
                        key={stmt.id || idx}
                        onClick={() => setActiveDrilldown('FINANCIAL')}
                        className="cursor-pointer transition-colors hover:bg-muted/40"
                      >
                        <td className="px-4 py-2.5 font-medium text-foreground">
                          {stmt.title || `صورت‌وضعیت شماره ${stmt.number || idx + 1}`}
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-muted-foreground">
                          {stmt.date || stmt.periodEndDate || '---'}
                        </td>
                        <td className="px-3 py-2.5 text-left font-mono tabular-nums text-foreground">
                          {formatCurrency(amount)}
                        </td>
                        <td className="px-4 py-2.5 text-left">
                          <Badge variant={isApproved ? 'success' : 'secondary'}>
                            {isApproved ? 'مصوب' : 'در جریان'}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </CardContent>

          <CardFooter className="border-t border-border p-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              fullWidth
              rightIcon={<ArrowUpLeft size={14} strokeWidth={1.5} />}
              onClick={() =>
                navigateToModule(
                  tableTab === 'MILESTONES' ? 'planning' : isCBS ? 'cbs-statements' : 'statements',
                )
              }
            >
              {tableTab === 'MILESTONES' ? 'مشاهده کامل برنامه زمان‌بندی و کنترل پروژه' : 'مشاهده کامل دفتر فنی و صورت‌وضعیت‌ها'}
            </Button>
          </CardFooter>
        </Card>

        {/* Column 4: Alerts, DCC Archive & Site Weather Feed (SupportActivity style) */}
        <Card className="lg:col-span-1 flex flex-col">
          <CardHeader className="border-b border-border pb-3">
            <CardTitle>پایش کارگاه و آرشیو فنی</CardTitle>
            <CardDescription>آخرین وضعیت اقلیم، مدارک و هشدارها</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0 flex-1">
            {/* Weather & Site Condition */}
            <div className="flex items-start gap-2.5 px-4 py-3">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-foreground">
                <CloudSun size={15} strokeWidth={1.5} />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">{weatherLabel}</span>
                  <span className="font-mono text-xs font-medium tabular-nums text-foreground" dir="ltr">
                    {tempLabel}
                  </span>
                </div>
                <p className="truncate text-[11px] text-muted-foreground">{windLabel}</p>
              </div>
            </div>

            {/* DCC Archive Status */}
            <div
              onClick={() => navigateToModule('dcc')}
              className="flex items-start gap-2.5 px-4 py-3 transition-colors hover:bg-muted/50 cursor-pointer"
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-foreground">
                <FolderArchive size={15} strokeWidth={1.5} />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">آرشیو مدارک مهندسی (DCC)</span>
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {dccSummary.totalCount.toLocaleString('fa-IR')} سند
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {dccSummary.ifcCount.toLocaleString('fa-IR')} نقشه IFC · آمادگی ازبیلت{' '}
                  {dccSummary.asBuiltReadinessPercent.toLocaleString('fa-IR')}٪
                </p>
                {dccSummary.overdueSlaCount > 0 && (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    {dccSummary.overdueSlaCount.toLocaleString('fa-IR')} مدرک دارای تاخیر SLA
                  </p>
                )}
              </div>
            </div>

            {/* Site Obstacles & Open NCRs */}
            <div
              onClick={() => setActiveDrilldown(openNcrsCount > 0 ? 'QC' : 'EXECUTION')}
              className="flex items-start gap-2.5 px-4 py-3 transition-colors hover:bg-muted/50 cursor-pointer"
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-foreground">
                <AlertTriangle size={15} strokeWidth={1.5} />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">موانع و عدم‌انطباق‌ها</span>
                  <Badge variant={unresolvedProblemsCount + openNcrsCount === 0 ? 'success' : 'warning'}>
                    {(unresolvedProblemsCount + openNcrsCount).toLocaleString('fa-IR')} مورد
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {unresolvedProblemsCount.toLocaleString('fa-IR')} مانع کارگاهی · {openNcrsCount.toLocaleString('fa-IR')} عدم‌انطباق باز QC
                </p>
              </div>
            </div>

            {/* Claims & Extension Requests */}
            <div
              onClick={() => navigateToModule('delay-claims')}
              className="flex items-start gap-2.5 px-4 py-3 transition-colors hover:bg-muted/50 cursor-pointer"
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-foreground">
                <Clock size={15} strokeWidth={1.5} />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">پرونده تاخیرات و تمدید</span>
                  <span className="font-mono text-xs font-medium tabular-nums text-foreground">
                    {totalRequestedExtensionDays.toLocaleString('fa-IR')} روز
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {projectDelayClaims.length.toLocaleString('fa-IR')} پرونده تاخیر · {projectMeetings.length.toLocaleString('fa-IR')} صورت‌جلسه مصوب
                </p>
              </div>
            </div>

            {/* Procurement Summary */}
            <div
              onClick={() => setActiveDrilldown('MATERIALS')}
              className="flex items-start gap-2.5 px-4 py-3 transition-colors hover:bg-muted/50 cursor-pointer"
            >
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-foreground">
                <Truck size={15} strokeWidth={1.5} />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">زنجیره تامین و انبار</span>
                  <span className="font-mono text-xs font-medium tabular-nums text-foreground">
                    {projectMiv.length.toLocaleString('fa-IR')} MIV
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {projectMrs.length.toLocaleString('fa-IR')} تقاضای خرید ({pendingMrsCount.toLocaleString('fa-IR')} در جریان)
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 6. Universal Interactive Drilldown Modal */}
      <AnimatePresence>
        {activeDrilldown && (
          <motion.div
            variants={MODAL_OVERLAY_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => setActiveDrilldown(null)}
            className="fixed inset-0 bg-black/45 dark:bg-black/65 backdrop-blur-[2px] z-50 flex items-center justify-center p-4"
          >
            <motion.div
              variants={MODAL_CONTENT_VARIANTS}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              className="bg-card text-card-foreground rounded-xl border border-border shadow-xl w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden"
            >
              
              {/* Modal Header */}
              <div className="p-5 border-b border-border flex items-center justify-between bg-muted/30">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 rounded-lg">
                  {activeDrilldown === 'PROGRESS' && <TrendingUp size={18} strokeWidth={1.5} />}
                  {activeDrilldown === 'FINANCIAL' && <Wallet size={18} strokeWidth={1.5} />}
                  {activeDrilldown === 'QC' && <ClipboardCheck size={18} strokeWidth={1.5} />}
                  {activeDrilldown === 'HSE' && <Shield size={18} strokeWidth={1.5} />}
                  {activeDrilldown === 'EXECUTION' && <HardHat size={18} strokeWidth={1.5} />}
                  {activeDrilldown === 'MATERIALS' && <Layers size={18} strokeWidth={1.5} />}
                  {activeDrilldown === 'COMMUNICATIONS' && <MessageSquare size={18} strokeWidth={1.5} />}
                </div>
                <div>
                  <h3 className="font-bold text-base md:text-lg text-zinc-900 dark:text-zinc-50 tracking-tight">
                    {activeDrilldown === 'PROGRESS' && "جزئیات تحلیل پیشرفت فیزیکی و EVM"}
                    {activeDrilldown === 'FINANCIAL' && "جزئیات جذب بودجه و صورت‌وضعیت‌ها"}
                    {activeDrilldown === 'QC' && "گزارش‌های بازرسی کیفیت (RFI) و عدم انطباق (NCR)"}
                    {activeDrilldown === 'HSE' && "مجوزهای کار (PTW) و گزارش‌های ایمنی HSE"}
                    {activeDrilldown === 'EXECUTION' && "گزارش روزانه کارگاه و وضعیت نیروی انسانی"}
                    {activeDrilldown === 'MATERIALS' && "درخواست‌های خرید MRS و رسیدهای انبار MIV"}
                    {activeDrilldown === 'COMMUNICATIONS' && "مکاتبات دبیرخانه، جلسات و ادعاها"}
                  </h3>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 font-normal">پروژه: {currentProject.title}</span>
                </div>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setActiveDrilldown(null)}
                aria-label="بستن"
              >
                <X size={18} strokeWidth={1.5} />
              </Button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-4 text-xs font-medium tabular-nums">
              
              {/* Progress Detail */}
              {activeDrilldown === 'PROGRESS' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="p-4 bg-emerald-500/10 rounded-xl border border-emerald-500/20">
                      <span className="text-zinc-500 dark:text-zinc-400 block mb-1">پیشرفت واقعی</span>
                      <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono">{calculatedProgress}٪</span>
                    </div>
                    <div className="p-4 bg-zinc-100/80 dark:bg-white/[0.04] rounded-xl border border-zinc-200/70 dark:border-white/[0.08]">
                      <span className="text-zinc-500 dark:text-zinc-400 block mb-1">پیشرفت برنامه‌ای</span>
                      <span className="text-2xl font-bold text-zinc-800 dark:text-zinc-100 font-mono">{plannedProgress}٪</span>
                    </div>
                    <div className="p-4 bg-amber-500/10 rounded-xl border border-amber-500/20">
                      <span className="text-zinc-500 dark:text-zinc-400 block mb-1">شاخص زمانی SPI</span>
                      <span className="text-2xl font-bold text-amber-600 dark:text-amber-400 font-mono">{spi.toFixed(2)}</span>
                    </div>
                  </div>

                  <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed font-normal">
                    منحنی اس پروژه نشان‌دهنده تطابق قابل قبول بین جبهه‌های فعال کاری و برنامه زمان‌بندی مبنا (Baseline) است. کلیه فعالیت‌های مسیر بحرانی به موقع رصد می‌گردند.
                  </p>
                </div>
              )}

              {/* Financial Detail */}
              {activeDrilldown === 'FINANCIAL' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div className="p-4 bg-zinc-100/80 dark:bg-white/[0.04] rounded-xl border border-zinc-200/70 dark:border-white/[0.08]">
                      <span className="text-zinc-500 dark:text-zinc-400 block mb-1">مبلغ کل پیمان</span>
                      <span className="text-sm font-bold text-zinc-900 dark:text-zinc-50">{formatCurrency(calculatedBudget)}</span>
                    </div>
                    <div className="p-4 bg-amber-500/10 rounded-xl border border-amber-500/20">
                      <span className="text-zinc-500 dark:text-zinc-400 block mb-1">کارکرد تجمعی</span>
                      <span className="text-sm font-bold text-amber-600 dark:text-amber-400">{formatCurrency(calculatedSpent)}</span>
                    </div>
                    <div className="p-4 bg-emerald-500/10 rounded-xl border border-emerald-500/20">
                      <span className="text-zinc-500 dark:text-zinc-400 block mb-1">شاخص هزینه CPI</span>
                      <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono">{cpi.toFixed(2)}</span>
                    </div>
                  </div>

                  <div className="border border-zinc-200/80 dark:border-white/[0.08] rounded-xl overflow-hidden">
                    <table className="w-full text-right">
                      <thead className="bg-zinc-100/80 dark:bg-white/[0.04] text-zinc-500 dark:text-zinc-400">
                        <tr>
                          <th className="p-2.5 font-semibold">شماره صورت‌وضعیت</th>
                          <th className="p-2.5 font-semibold">نوع</th>
                          <th className="p-2.5 font-semibold">وضعیت</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200/70 dark:divide-white/[0.07]">
                        {(isCBS ? cbsStatements : statements)
                          .filter(s => String(s.projectId) === String(selectedProjectId))
                          .map((st, i) => {
                            const stUpper = String(st.status || '').toUpperCase();
                            const isCert = Boolean(st.isFinalFrozen || stUpper === 'APPROVED_BY_EMPLOYER' || stUpper === 'APPROVED' || stUpper === 'PAID');
                            const statusText = st.isFinalFrozen || stUpper === 'APPROVED_BY_EMPLOYER' || stUpper === 'APPROVED' || stUpper === 'PAID'
                              ? 'تایید نهایی و قطعی'
                              : stUpper === 'REJECTED'
                                ? 'عودت / رد شده'
                                : stUpper === 'DRAFT' || !stUpper
                                  ? 'پیش‌نویس'
                                  : 'در جریان رسیدگی';
                            return (
                              <tr key={i} className="hover:bg-zinc-50/70 dark:hover:bg-white/[0.02]">
                                <td className="p-2.5 font-semibold text-zinc-900 dark:text-zinc-100">ص.و شماره {st.number || (i+1)}</td>
                                <td className="p-2.5 text-zinc-600 dark:text-zinc-300">{contractTypeShortLabel}</td>
                                <td className={`p-2.5 font-semibold ${isCert ? 'text-emerald-600 dark:text-emerald-400' : stUpper === 'REJECTED' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>{statusText}</td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* QC Detail */}
              {activeDrilldown === 'QC' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">آخرین درخواست‌های بازرسی (RFI) و عدم انطباق</span>
                    <span className="text-xs text-sky-600 dark:text-sky-400 font-semibold">{projectQcInspections.length} بازرسی ثبت شده</span>
                  </div>

                  <div className="space-y-2">
                    {projectQcInspections.slice(0, 5).map((insp, i) => (
                      <div key={i} className="p-3 bg-zinc-50/80 dark:bg-white/[0.03] border border-zinc-200/70 dark:border-white/[0.07] rounded-xl flex items-center justify-between">
                        <div>
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100 block">{insp.rfiNumber || `RFI-${i+1}`}: {insp.title}</span>
                          <span className="text-[10px] text-zinc-500 dark:text-zinc-400">{insp.location || 'کارگاه'} · {insp.discipline || 'سازه'}</span>
                        </div>
                        <span className={`px-2.5 py-1 rounded-md text-[10px] font-semibold ${insp.status === 'APPROVED' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'}`}>
                          {insp.status === 'APPROVED' ? 'تایید شده' : 'در دست بررسی'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* HSE Detail */}
              {activeDrilldown === 'HSE' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl">
                      <span className="text-zinc-500 dark:text-zinc-400 block mb-1">نمره شاخص ایمنی</span>
                      <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono">{safetyScore} از ۱۰۰</span>
                    </div>
                    <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-xl">
                      <span className="text-zinc-500 dark:text-zinc-400 block mb-1">مجوزهای کار فعال</span>
                      <span className="text-2xl font-bold text-rose-600 dark:text-rose-400 font-mono">{allProjectPermits.length} مجوز</span>
                    </div>
                  </div>
                  <p className="text-zinc-600 dark:text-zinc-300 font-normal leading-relaxed">
                    تمامی ممیزی‌های کار در ارتفاع، کپسول‌های اطفاء حریق و تجهیزات حفاظت فردی (PPE) در شیفت جاری بازرسی شده‌اند.
                  </p>
                </div>
              )}

              {/* Execution Detail */}
              {activeDrilldown === 'EXECUTION' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 bg-zinc-100/80 dark:bg-white/[0.04] border border-zinc-200/70 dark:border-white/[0.08] rounded-xl text-center">
                      <span className="text-zinc-500 dark:text-zinc-400 block text-[10px]">پیمانکار</span>
                      <span className="font-mono font-bold text-sm text-zinc-900 dark:text-zinc-50">{subcontractorCount} نفر</span>
                    </div>
                    <div className="p-3 bg-zinc-100/80 dark:bg-white/[0.04] border border-zinc-200/70 dark:border-white/[0.08] rounded-xl text-center">
                      <span className="text-zinc-500 dark:text-zinc-400 block text-[10px]">امانی</span>
                      <span className="font-mono font-bold text-sm text-zinc-900 dark:text-zinc-50">{directCount} نفر</span>
                    </div>
                    <div className="p-3 bg-zinc-100/80 dark:bg-white/[0.04] border border-zinc-200/70 dark:border-white/[0.08] rounded-xl text-center">
                      <span className="text-zinc-500 dark:text-zinc-400 block text-[10px]">ستادی و نظارت</span>
                      <span className="font-mono font-bold text-sm text-zinc-900 dark:text-zinc-50">{adminCount} نفر</span>
                    </div>
                  </div>
                  <div className="p-3.5 bg-zinc-50/80 dark:bg-white/[0.03] border border-zinc-200/70 dark:border-white/[0.08] rounded-xl">
                    <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 block mb-1">آخرین گزارش ثبت‌شده:</span>
                    <p className="text-zinc-600 dark:text-zinc-300 text-xs font-normal leading-relaxed">
                      {latestReport ? `گزارش روزانه کارگاه به تاریخ ${latestReport.date} با حضور ${laborCount} نفر نیروی کار و ${activeMachineryCount} دستگاه ماشین‌آلات با موفقیت در سیستم ثبت گردید.` : "گزارش روزانه کارگاه در سیستم در دسترس است."}
                    </p>
                  </div>
                </div>
              )}

              {/* Materials Detail */}
              {activeDrilldown === 'MATERIALS' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-4 bg-violet-500/10 border border-violet-500/20 rounded-xl">
                      <span className="text-zinc-500 dark:text-zinc-400 block mb-1">تقاضاهای خرید MRS</span>
                      <span className="text-2xl font-bold text-violet-600 dark:text-violet-400 font-mono">{projectMrs.length} مورد</span>
                    </div>
                    <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl">
                      <span className="text-zinc-500 dark:text-zinc-400 block mb-1">رسید ورود انبار MIV</span>
                      <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono">{projectMiv.length} رسید</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Communications Detail */}
              {activeDrilldown === 'COMMUNICATIONS' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3 bg-zinc-100/80 dark:bg-white/[0.04] border border-zinc-200/70 dark:border-white/[0.08] rounded-xl text-center">
                      <span className="text-zinc-500 dark:text-zinc-400 block text-[10px]">نامه‌های دبیرخانه</span>
                      <span className="font-mono font-bold text-sm text-zinc-900 dark:text-zinc-50">{projectLetters.length}</span>
                    </div>
                    <div className="p-3 bg-zinc-100/80 dark:bg-white/[0.04] border border-zinc-200/70 dark:border-white/[0.08] rounded-xl text-center">
                      <span className="text-zinc-500 dark:text-zinc-400 block text-[10px]">صورتجلسات پروژه</span>
                      <span className="font-mono font-bold text-sm text-zinc-900 dark:text-zinc-50">{projectMeetings.length}</span>
                    </div>
                    <div className="p-3 bg-zinc-100/80 dark:bg-white/[0.04] border border-zinc-200/70 dark:border-white/[0.08] rounded-xl text-center">
                      <span className="text-zinc-500 dark:text-zinc-400 block text-[10px]">ادعاهای تاخیرات</span>
                      <span className="font-mono font-bold text-sm text-amber-600 dark:text-amber-400">{projectDelayClaims.length}</span>
                    </div>
                  </div>
                </div>
              )}

            </div>

            {/* Modal Footer with Direct Module Action */}
            <div className="p-4 border-t border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-white/[0.03] flex items-center justify-between">
              <span className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">سامانه مدیریت پروژه همیار</span>
              
              <Button
                type="button"
                variant="primary"
                size="sm"
                rightIcon={<ExternalLink size={14} strokeWidth={1.5} />}
                onClick={() => {
                  const target = 
                    activeDrilldown === 'PROGRESS' ? 'planning' :
                    activeDrilldown === 'FINANCIAL' ? 'technical-office' :
                    activeDrilldown === 'QC' ? 'quality-control' :
                    activeDrilldown === 'HSE' ? 'hse' :
                    activeDrilldown === 'EXECUTION' ? 'execution' :
                    activeDrilldown === 'MATERIALS' ? 'materials' : 'communications';
                  setActiveDrilldown(null);
                  navigateToModule(target);
                }}
              >
                انتقال مستقیم به صفحه اصلی ماژول
              </Button>
            </div>

            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 10. Printable Executive Management Report Modal */}
      <AnimatePresence>
        {isReportModalOpen && (() => {
          const execParts = buildExecutiveReportParts();
          return (
          <motion.div
            variants={MODAL_OVERLAY_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => setIsReportModalOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-zinc-950/70 backdrop-blur-sm overflow-y-auto"
          >
            <motion.div
              variants={MODAL_CONTENT_VARIANTS}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              className="bg-white/95 dark:bg-zinc-900/85 backdrop-blur-2xl text-zinc-900 dark:text-zinc-50 rounded-xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08)] overflow-hidden border border-zinc-200/80 dark:border-white/[0.08]"
            >
              
              {/* Modal Toolbar (Screen Only - Not Printed) */}
              <div className="p-4 sm:px-6 bg-zinc-50/80 dark:bg-white/[0.03] text-zinc-900 dark:text-zinc-50 flex flex-wrap items-center justify-between gap-3 no-print border-b border-zinc-200/80 dark:border-white/[0.08]">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-zinc-900 dark:bg-white/10 text-white dark:text-zinc-100 rounded-lg border border-zinc-800 dark:border-white/10">
                  <Printer size={18} strokeWidth={1.5} />
                </div>
                <div>
                  <h3 className="font-bold text-sm sm:text-base text-zinc-900 dark:text-zinc-50 tracking-tight">گزارش مدیریتی و اجرایی جامع پروژه</h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">پیش‌نمایش سند رسمی جهت چاپ، آرشیو و ارائه به کارفرما و مشاور</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCopyReportSummary}
                  leftIcon={copySuccess ? <CheckCircle2 size={15} strokeWidth={1.5} className="text-emerald-600" /> : <FileText size={15} strokeWidth={1.5} />}
                  title="کپی خلاصه گزارش در کلیپ‌بورد"
                >
                  {copySuccess ? "کپی شد!" : "کپی خلاصه متنی"}
                </Button>

                <OfficialPdfDownloadButton payload={execParts} />

                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  isLoading={reportGenerating}
                  loadingText="در حال ارسال به پرینتر..."
                  leftIcon={<Printer size={15} strokeWidth={1.5} />}
                  onClick={handlePrintDocument}
                >
                  چاپ رسمی
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsReportModalOpen(false)}
                  aria-label="بستن"
                  className="mr-1"
                >
                  <X size={18} strokeWidth={1.5} />
                </Button>
              </div>
            </div>

            {/* Printable Document Body (Unified A4 Preview) */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-zinc-200/80 dark:bg-zinc-950/80 flex justify-center">
              <div className="bg-white rounded-xl shadow-xl border border-zinc-300 dark:border-white/10 w-full max-w-[210mm] overflow-hidden">
                <iframe
                  title="پیش‌نمایش رسمی گزارش مدیریتی پروژه"
                  srcDoc={execParts.standaloneHtml}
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

            {/* Modal Bottom Action Bar (Screen Only) */}
            <div className="p-4 bg-zinc-50/80 dark:bg-white/[0.03] border-t border-zinc-200/80 dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3 no-print">
              <span className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">
                می‌توانید سند را مستقیماً به‌صورت فایل PDF ذخیره یا چاپ رسمی نمایید.
              </span>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsReportModalOpen(false)}
                >
                  بستن
                </Button>
                <OfficialPdfDownloadButton payload={execParts} />
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  leftIcon={<Printer size={15} strokeWidth={1.5} />}
                  onClick={handlePrintDocument}
                >
                  چاپ رسمی
                </Button>
              </div>
            </div>

            </motion.div>
            <OfficialPrintPortal portalCss={execParts.portalCss} bodyHtml={execParts.bodyHtml} />
          </motion.div>
          );
        })()}
      </AnimatePresence>

    </div>
  );
}
