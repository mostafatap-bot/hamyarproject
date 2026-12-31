import React, { useState, useEffect, useMemo, useCallback } from "react";
import * as XLSX from "xlsx";
import { MOCK_PROJECTS, CbsNode } from "../constants";
import { Project, VariationOrder, WorkflowStatus } from "../types";
import { SystemAdminService } from "../services/systemAdminService";
import {
  syncProjectMappingToCbsNodes,
  syncCbsNodesToProjectAndPlanning,
  computeCostPlusBaselineSummary,
  normalizeCbsCode,
  resolveCostPlusNodeFeeInfo,
} from "../utils/cbsSync";
import { sanitizeExcelCell } from "../services/cbsReportTemplate";
import { resolveLumpSumVariationEffectiveCoeff } from "../services/financialCalculationEngine";
import CbsEstimateOfficialPrintModal from "../src/components/technical-office/CbsEstimateOfficialPrintModal";
import { appToast } from "../components/ui";
import {
  Layers,
  Calculator,
  TrendingUp,
  Search,
  Printer,
  FileSpreadsheet,
  Eye,
  ChevronDown,
  ChevronLeft,
  Lock,
  Info,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Sigma,
  Building2,
  X,
  FolderKanban,
  Scale,
  FileText,
  GitCompare,
  ArrowUpLeft,
} from "lucide-react";

const findParentIdByCode = (code: string, codeToIdMap: Record<string, string>) => {
  if (!code || !code.includes(".")) return null;
  const parts = code.split(".");
  const standardParentCode = parts.slice(0, -1).join(".");

  if (codeToIdMap[standardParentCode]) return codeToIdMap[standardParentCode];

  const header00 = standardParentCode + ".00";
  if (codeToIdMap[header00] && header00 !== code) return codeToIdMap[header00];

  const header0 = standardParentCode + ".0";
  if (codeToIdMap[header0] && header0 !== code) return codeToIdMap[header0];

  return null;
};

const repairCbsNodes = (allNodes: CbsNode[]): CbsNode[] => {
  if (!Array.isArray(allNodes)) return allNodes;

  const projectIds = Array.from(new Set(allNodes.map((n) => n.projectId).filter(Boolean)));
  const repaired: CbsNode[] = [];
  const seenGlobalIds = new Set<string>();

  projectIds.forEach((pId) => {
    const projNodes = allNodes.filter((n) => n.projectId === pId);

    const sorted = [...projNodes]
      .sort((a, b) => {
        const codeA = a.code || "";
        const codeB = b.code || "";
        return codeA.localeCompare(codeB, undefined, { numeric: true, sensitivity: "base" });
      })
      .map((n, idx) => {
        const rawId = String(n.id || `node_auto_${pId}_${n.code || idx}_${idx}`);
        if (seenGlobalIds.has(rawId)) {
          const uniqueId = `${rawId}_dup${idx}`;
          seenGlobalIds.add(uniqueId);
          return { ...n, id: uniqueId };
        }
        seenGlobalIds.add(rawId);
        return { ...n, id: rawId };
      });

    const codeToIdMap: Record<string, string> = {};
    const idToRepairedNode: Record<string, CbsNode> = {};

    sorted.forEach((n) => {
      if (!codeToIdMap[n.code]) {
        codeToIdMap[n.code] = n.id;
      }
    });

    sorted.forEach((n) => {
      const parentId = findParentIdByCode(n.code, codeToIdMap);
      let level = 0;
      if (parentId) {
        const parentNode = idToRepairedNode[parentId];
        level = parentNode
          ? parentNode.level + 1
          : n.code.includes(".")
            ? n.code.split(".").length - 1
            : 0;
      } else {
        level = n.code.includes(".") ? n.code.split(".").length - 1 : 0;
      }

      const repairedNode: CbsNode = {
        ...n,
        parentId,
        level,
        isActive: n.isActive !== undefined ? n.isActive : true,
        status: n.status || "ACTIVE",
        weightPercent: Number(n.weightPercent) || 0,
        budget: Number(n.budget) || 0,
        quantity: n.quantity !== undefined ? Number(n.quantity) : 1,
        unit: n.unit || "پروژه",
      };

      const preservedUnitPrice =
        Number(n.unitPrice || 0) > 0
          ? Number(n.unitPrice)
          : repairedNode.quantity > 0
            ? Number((repairedNode.budget / repairedNode.quantity).toFixed(4))
            : repairedNode.budget;
      repairedNode.unitPrice = preservedUnitPrice;

      idToRepairedNode[n.id] = repairedNode;
      repaired.push(repairedNode);
    });

    const projRepaired = repaired.filter((r) => r.projectId === pId);
    const getRolledBudget = (nodeId: string, visited = new Set<string>()): number => {
      if (visited.has(nodeId)) return 0;
      visited.add(nodeId);
      const node = projRepaired.find((x) => x.id === nodeId);
      if (!node) return 0;
      const children = projRepaired.filter((x) => x.parentId === nodeId);
      if (children.length === 0) return Number(node.budget || 0);
      const childrenSum = children.reduce(
        (s, ch) => s + getRolledBudget(ch.id, new Set(visited)),
        0,
      );
      return childrenSum;
    };
    const getRolledWeight = (nodeId: string, visited = new Set<string>()): number => {
      if (visited.has(nodeId)) return 0;
      visited.add(nodeId);
      const node = projRepaired.find((x) => x.id === nodeId);
      if (!node) return 0;
      const children = projRepaired.filter((x) => x.parentId === nodeId);
      if (children.length === 0) return Number(node.weightPercent || 0);
      const childrenSum = children.reduce(
        (s, ch) => s + getRolledWeight(ch.id, new Set(visited)),
        0,
      );
      return Number(childrenSum.toFixed(2));
    };

    projRepaired.forEach((node) => {
      const hasChildren = projRepaired.some((x) => x.parentId === node.id);
      const effB = getRolledBudget(node.id);
      const effW = getRolledWeight(node.id);
      node.budget = effB;
      node.weightPercent = effW;
      if (hasChildren || !(Number(node.unitPrice || 0) > 0)) {
        node.unitPrice =
          node.quantity > 0 ? Number((effB / node.quantity).toFixed(4)) : effB;
      }
    });
  });

  const noProjectNodes = allNodes
    .filter((n) => !n.projectId)
    .map((n, idx) => {
      const rawId = String(n.id || `node_auto_noproj_${n.code || idx}_${idx}`);
      if (seenGlobalIds.has(rawId)) {
        const uniqueId = `${rawId}_dup${idx}`;
        seenGlobalIds.add(uniqueId);
        return { ...n, id: uniqueId };
      }
      seenGlobalIds.add(rawId);
      return { ...n, id: rawId };
    });
  return [...repaired, ...noProjectNodes];
};

interface CbsManagementProps {
  selectedProjectId?: string;
  onNavigateTab?: (tab: string) => void;
}

export default function CbsManagement({
  selectedProjectId,
  onNavigateTab,
}: CbsManagementProps) {
  const currentUser = useMemo(() => SystemAdminService.getCurrentUser(), []);
  const actorDisplayName = currentUser
    ? `${currentUser.fullName || currentUser.username}${
        currentUser.jobTitle ? ` (${currentUser.jobTitle})` : ""
      }`
    : "کاربر سیستم";

  const [projectsList, setProjectsList] = useState<Project[]>(() => {
    try {
      const saved = localStorage.getItem("hamyar_projects");
      if (saved) {
        const loaded = JSON.parse(saved);
        if (Array.isArray(loaded) && loaded.length > 0) return loaded;
      }
    } catch {}
    return MOCK_PROJECTS as Project[];
  });

  const [currentProjId, setCurrentProjId] = useState<string>(() => {
    if (selectedProjectId) return selectedProjectId;
    const saved = localStorage.getItem("hamyar_selected_project_id");
    return saved || projectsList[0]?.id || "1";
  });

  useEffect(() => {
    if (selectedProjectId) {
      setCurrentProjId(selectedProjectId);
    }
  }, [selectedProjectId]);

  const [cbsStatementsList, setCbsStatementsList] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem("hamyar_cbs_statements");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [variationsList, setVariationsList] = useState<VariationOrder[]>(() => {
    try {
      const saved = localStorage.getItem("hamyar_variations");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [nodes, setNodes] = useState<CbsNode[]>(() => {
    try {
      const saved = localStorage.getItem("hamyar_cbs_nodes");
      if (saved) {
        const loaded = JSON.parse(saved);
        if (Array.isArray(loaded)) return repairCbsNodes(loaded);
      }
    } catch {}
    return [];
  });

  const projId = currentProjId;
  const activeProjectObj = projectsList.find(
    (p) => String(p.id).trim() === String(projId).trim(),
  );
  const projectTitle = activeProjectObj?.title || "ساختار شکست مبنا (CBS)";
  const activeCurrency = activeProjectObj?.currency || "ریال";

  const isSystemAdminUser = currentUser?.role === "SYSTEM_ADMIN";
  const hasProjectAccess = useMemo(() => {
    if (!currentUser) return false;
    if (!activeProjectObj) return true;
    return SystemAdminService.canUserAccessProject(activeProjectObj.id, currentUser);
  }, [activeProjectObj, currentUser]);

  const isContractArchived = Boolean(activeProjectObj?.status === "ARCHIVED");
  const isContractPendingOrRejected = Boolean(
    activeProjectObj &&
      (activeProjectObj.approvalStatus === "PENDING_APPROVAL" ||
        activeProjectObj.approvalStatus === "REJECTED"),
  );
  const isContractApprovedLocked = Boolean(
    activeProjectObj && !isContractArchived && !isContractPendingOrRejected,
  );

  const isOwnerEmployerContractManager = useMemo(() => {
    if (!currentUser || !activeProjectObj) return false;
    const role = String(currentUser.role || "").toUpperCase();
    const orgId = String((currentUser as any).organizationId || "").trim();
    const orgType = String((currentUser as any).organizationType || "").toUpperCase();
    const isEmployerSide =
      orgType === "EMPLOYER" ||
      role.includes("EMPLOYER") ||
      (orgId !== "" && orgId === String(activeProjectObj.employerOrgId || "").trim());
    const hasEditPerm = SystemAdminService.checkPermission(
      currentUser.id,
      "project-definition",
      "edit",
    );
    const ownsProject =
      (orgId !== "" &&
        (orgId === String(activeProjectObj.employerOrgId || "").trim() ||
          orgId === String((activeProjectObj as any).createdByOrgId || "").trim())) ||
      (Boolean(currentUser.username) &&
        String(currentUser.username).trim() ===
          String((activeProjectObj as any).createdByUsername || "").trim());
    return isEmployerSide && hasEditPerm && ownsProject;
  }, [currentUser, activeProjectObj]);

  // Aligned with server.ts mergeNonAdminCbsNodes:
  // - ARCHIVED: strictly immutable for non-admin
  // - APPROVED: baseline is frozen/locked (modifications only via Variation Orders; only SYSTEM_ADMIN can force-sync)
  // - PENDING_APPROVAL / REJECTED: owner Employer Contract Manager may sync draft nodes
  const canSyncOrModifyCbs = useMemo(() => {
    if (!currentUser || !hasProjectAccess) return false;
    if (isSystemAdminUser) return true;
    if (isContractArchived || isContractApprovedLocked) return false;
    return isContractPendingOrRejected && isOwnerEmployerContractManager;
  }, [
    currentUser,
    hasProjectAccess,
    isSystemAdminUser,
    isContractArchived,
    isContractApprovedLocked,
    isContractPendingOrRejected,
    isOwnerEmployerContractManager,
  ]);

  const formatAmount = (val: number) => Math.round(val || 0).toLocaleString("fa-IR");

  // Live external sync listeners
  useEffect(() => {
    const handleProjectChanged = (e?: Event) => {
      const customEvent = e as CustomEvent<{ projectId: string }>;
      const newProjId =
        customEvent?.detail?.projectId || localStorage.getItem("hamyar_selected_project_id");
      if (newProjId && newProjId !== currentProjId && !selectedProjectId) {
        setCurrentProjId(newProjId);
      }
    };
    const handleExternalSync = () => {
      try {
        const savedProjs = localStorage.getItem("hamyar_projects");
        if (savedProjs) {
          const parsedProjs = JSON.parse(savedProjs);
          if (Array.isArray(parsedProjs)) {
            setProjectsList((prev) =>
              JSON.stringify(prev) === JSON.stringify(parsedProjs) ? prev : parsedProjs,
            );
          }
        }
        const savedNodes = localStorage.getItem("hamyar_cbs_nodes");
        if (savedNodes) {
          const parsedNodes = JSON.parse(savedNodes);
          if (Array.isArray(parsedNodes)) {
            const repaired = repairCbsNodes(parsedNodes);
            setNodes((prev) =>
              JSON.stringify(prev) === JSON.stringify(repaired) ? prev : repaired,
            );
          }
        }
        const savedStmts = localStorage.getItem("hamyar_cbs_statements");
        if (savedStmts) {
          const parsedStmts = JSON.parse(savedStmts);
          if (Array.isArray(parsedStmts)) {
            setCbsStatementsList((prev) =>
              JSON.stringify(prev) === JSON.stringify(parsedStmts) ? prev : parsedStmts,
            );
          }
        }
        const savedVars = localStorage.getItem("hamyar_variations");
        if (savedVars) {
          const parsedVars = JSON.parse(savedVars);
          if (Array.isArray(parsedVars)) {
            setVariationsList((prev) =>
              JSON.stringify(prev) === JSON.stringify(parsedVars) ? prev : parsedVars,
            );
          }
        }
      } catch {}
    };
    window.addEventListener("project-changed", handleProjectChanged);
    window.addEventListener("storage", handleExternalSync);
    window.addEventListener("projects-updated", handleExternalSync);
    window.addEventListener("variations-updated", handleExternalSync);
    window.addEventListener("wbs-updated", handleExternalSync);
    window.addEventListener("cbs-nodes-updated", handleExternalSync);
    window.addEventListener("cbs-contracts-updated", handleExternalSync);
    window.addEventListener("cbs-statements-updated", handleExternalSync);
    return () => {
      window.removeEventListener("project-changed", handleProjectChanged);
      window.removeEventListener("storage", handleExternalSync);
      window.removeEventListener("projects-updated", handleExternalSync);
      window.removeEventListener("variations-updated", handleExternalSync);
      window.removeEventListener("wbs-updated", handleExternalSync);
      window.removeEventListener("cbs-nodes-updated", handleExternalSync);
      window.removeEventListener("cbs-contracts-updated", handleExternalSync);
      window.removeEventListener("cbs-statements-updated", handleExternalSync);
    };
  }, [currentProjId, selectedProjectId]);

  const syncFromContractManagement = useCallback(
    (forceReplace = false) => {
      if (!activeProjectObj || !hasProjectAccess) return;
      if (!canSyncOrModifyCbs) {
        if (forceReplace) {
          appToast.error("شما مجوز همگام‌سازی یا تغییر ساختار شکست هزینه (CBS) این قرارداد را ندارید.");
        }
        return;
      }
      const projectNodes = nodes.filter(
        (n) => String(n.projectId).trim() === String(projId).trim(),
      );
      if (projectNodes.length > 0 && !forceReplace) return;

      const hasSource =
        (activeProjectObj.wbsScheduleMapping && activeProjectObj.wbsScheduleMapping.length > 0) ||
        (activeProjectObj.cbsMapping && activeProjectObj.cbsMapping.length > 0) ||
        Boolean(
          activeProjectObj.priceLists?.some(
            (pl) =>
              pl.type === "CBS" ||
              pl.title?.includes("CBS") ||
              pl.title?.includes("ساختار شکست") ||
              pl.title?.includes("ساختار"),
          ),
        );

      if (!hasSource) return;

      const merged = syncProjectMappingToCbsNodes(activeProjectObj, {
        dispatchEvents: false,
        actorName: actorDisplayName,
      });
      const repaired = repairCbsNodes(merged);
      syncCbsNodesToProjectAndPlanning(projId, repaired, {
        updateContractAmount: false,
        normalizeWeights: true,
        recordRevision: false,
      });
      setNodes((prev) => (JSON.stringify(prev) === JSON.stringify(repaired) ? prev : repaired));
    },
    [activeProjectObj, hasProjectAccess, canSyncOrModifyCbs, nodes, projId, actorDisplayName],
  );

  useEffect(() => {
    syncFromContractManagement(false);
  }, [projId, activeProjectObj?.id, canSyncOrModifyCbs]);

  useEffect(() => {
    if (!canSyncOrModifyCbs) return;
    const serialized = JSON.stringify(nodes);
    if (localStorage.getItem("hamyar_cbs_nodes") !== serialized) {
      localStorage.setItem("hamyar_cbs_nodes", serialized);
      window.dispatchEvent(new Event("storage"));
      window.dispatchEvent(new CustomEvent("cbs-nodes-updated", { detail: { projectId: projId } }));
      window.dispatchEvent(new CustomEvent("estimates-updated", { detail: { projectId: projId } }));
    }
  }, [nodes, projId, canSyncOrModifyCbs]);

  // Filters & Table View States (matching Unit-Price Estimate)
  const [searchQuery, setSearchQuery] = useState("");
  const [nodeScopeFilter, setNodeScopeFilter] = useState<"ALL" | "HEADERS" | "LEAVES" | "WITH_EV">("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [groupByRootChapter, setGroupByRootChapter] = useState<boolean>(true);
  const [collapsedRootChapters, setCollapsedRootChapters] = useState<Record<string, boolean>>({});

  // Detail Inspector Modal State
  const [detailModalNodeId, setDetailModalNodeId] = useState<string | null>(null);

  // Print Modal State
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);

  // Confirm Dialog & Toast
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmText: string;
    cancelText: string;
    isDanger: boolean;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: "",
    message: "",
    confirmText: "تایید",
    cancelText: "انصراف",
    isDanger: false,
    onConfirm: () => {},
  });

  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error" | "info";
  } | null>(null);
  const showToast = (message: string, type: "success" | "error" | "info" = "info") => {
    if (type === "success") appToast.success(message);
    else if (type === "error") appToast.error(message);
    else appToast.info(message);
    setToast(null);
  };

  // Recursive Helpers
  const getAggregatedBudget = useCallback(
    (nodeId: string, allNodes: CbsNode[], visited = new Set<string>()): number => {
      if (visited.has(nodeId)) return 0;
      visited.add(nodeId);
      const node = allNodes.find((n) => n.id === nodeId);
      if (!node) return 0;
      const children = allNodes.filter((n) => n.parentId === nodeId);
      if (children.length === 0) return Number(node.budget || 0);
      const childrenSum = children.reduce(
        (sum, child) => sum + getAggregatedBudget(child.id, allNodes, new Set(visited)),
        0,
      );
      return childrenSum > 0 ? childrenSum : Number(node.budget || 0);
    },
    [],
  );

  const isApprovedCbsStatement = useCallback((s: any): boolean => {
    if (!s || s.isArchived === true || s.isSuperseded === true) return false;
    if (s.isFinalFrozen === true) return true;
    const st = String(s.status || "").trim().toUpperCase();
    return (
      st === WorkflowStatus.APPROVED_BY_EMPLOYER ||
      st === WorkflowStatus.APPROVED_FINAL ||
      st === "APPROVED_BY_EMPLOYER" ||
      st === "APPROVED_FINAL" ||
      st === "FINAL_APPROVED" ||
      st === "APPROVED" ||
      st === "PAID"
    );
  }, []);

  const isInProgressCbsStatement = useCallback(
    (s: any): boolean => {
      if (!s || s.isArchived === true || s.isSuperseded === true) return false;
      if (isApprovedCbsStatement(s)) return false;
      const st = String(s.status || "").trim().toUpperCase();
      return (
        st !== WorkflowStatus.DRAFT &&
        st !== "DRAFT" &&
        st !== WorkflowStatus.REJECTED &&
        st !== "REJECTED" &&
        st !== "CANCELLED"
      );
    },
    [isApprovedCbsStatement],
  );

  const computeProgressFromStatements = useCallback(
    (
      nodeId: string,
      allNodes: CbsNode[],
      targetStatements: any[],
      visited = new Set<string>(),
    ): number => {
      if (visited.has(nodeId)) return 0;
      visited.add(nodeId);
      const node = allNodes.find((n) => n.id === nodeId);
      if (!node || targetStatements.length === 0) return 0;

      const children = allNodes.filter((n) => n.parentId === nodeId);
      if (children.length === 0) {
        let cumPct = 0;
        targetStatements.forEach((s: any) => {
          const v = (s.values || []).find(
            (val: any) => val.cbsId === nodeId || val.cbsNodeId === nodeId,
          );
          if (v) cumPct += Number(v.currentProgressPercent || 0);
        });
        return Math.min(100, Math.max(0, cumPct));
      }

      const parentBgt = getAggregatedBudget(nodeId, allNodes);
      if (parentBgt <= 0) return 0;
      const childrenEarned = children.reduce((sum, ch) => {
        const chPct = computeProgressFromStatements(
          ch.id,
          allNodes,
          targetStatements,
          new Set(visited),
        );
        const chBgt = getAggregatedBudget(ch.id, allNodes);
        return sum + (chPct / 100) * chBgt;
      }, 0);
      return Math.min(100, Math.max(0, (childrenEarned / parentBgt) * 100));
    },
    [getAggregatedBudget],
  );

  const approvedProjectStatements = useMemo(
    () =>
      cbsStatementsList.filter(
        (s: any) =>
          String(s.projectId).trim() === String(projId).trim() &&
          isApprovedCbsStatement(s),
      ),
    [cbsStatementsList, projId, isApprovedCbsStatement],
  );

  const inProgressProjectStatements = useMemo(
    () =>
      cbsStatementsList.filter(
        (s: any) =>
          String(s.projectId).trim() === String(projId).trim() &&
          isInProgressCbsStatement(s),
      ),
    [cbsStatementsList, projId, isInProgressCbsStatement],
  );

  // Strictly approved/frozen statements drive realized EV, ETC, and milestone completion
  const getRealizedProgressPercent = useCallback(
    (nodeId: string, allNodes: CbsNode[], visited = new Set<string>()): number =>
      computeProgressFromStatements(nodeId, allNodes, approvedProjectStatements, visited),
    [computeProgressFromStatements, approvedProjectStatements],
  );

  const getInProgressPercent = useCallback(
    (nodeId: string, allNodes: CbsNode[], visited = new Set<string>()): number =>
      computeProgressFromStatements(nodeId, allNodes, inProgressProjectStatements, visited),
    [computeProgressFromStatements, inProgressProjectStatements],
  );

  // Project-isolated sorted nodes + ancestry map
  const currentProjectNodes = useMemo(
    () =>
      nodes
        .filter((n) => String(n.projectId).trim() === String(projId).trim())
        .sort((a, b) =>
          (a.code || "").localeCompare(b.code || "", undefined, {
            numeric: true,
            sensitivity: "base",
          }),
        ),
    [nodes, projId],
  );

  const childrenMap = useMemo(() => {
    const map = new Map<string, CbsNode[]>();
    currentProjectNodes.forEach((n) => {
      if (n.parentId) {
        const arr = map.get(n.parentId) || [];
        arr.push(n);
        map.set(n.parentId, arr);
      }
    });
    return map;
  }, [currentProjectNodes]);

  const rootNodes = useMemo(
    () => currentProjectNodes.filter((n) => !n.parentId),
    [currentProjectNodes],
  );

  const hasHierarchicalStructure = useMemo(
    () => currentProjectNodes.some((n) => Boolean(n.parentId)),
    [currentProjectNodes],
  );

  useEffect(() => {
    setGroupByRootChapter(hasHierarchicalStructure);
    setCollapsedRootChapters({});
    if (!hasHierarchicalStructure && nodeScopeFilter === "HEADERS") {
      setNodeScopeFilter("ALL");
    }
  }, [projId, hasHierarchicalStructure]);

  const effectiveGroupByRootChapter = groupByRootChapter && hasHierarchicalStructure;

  const isLumpSumContract = activeProjectObj?.contractType === "LUMP_SUM";
  const isCostPlusContract = activeProjectObj?.contractType === "COST_PLUS";

  const contractUiMeta = useMemo(() => {
    if (isLumpSumContract) {
      return {
        searchPlaceholder: "جستجوی کد، کد WBS، عنوان مرحله پرداخت یا شرط آزادسازی...",
        allScopeLabel: "کل مراحل",
        leavesScopeLabel: "مراحل پرداخت",
        codeColHeader: "کد و WBS",
        titleColHeader: "شرح مرحله پرداخت، تاریخ هدف و شرط آزادسازی",
        weightColHeader: "وزن مرحله (٪)",
        unitPriceColHeader: "بهای واحد / تغییرات",
        budgetColHeader: `مبلغ مقطوع مرحله (${activeCurrency})`,
        evColHeader: "آزادسازی مصوب و مانده (EV / ETC)",
        footerTitle: "جمع کل مراحل پرداخت نمایش داده شده",
        footerBudgetLabel: "جمع مبلغ مقطوع مراحل",
        countSummaryLabel: "تعداد کل مراحل پرداخت:",
      };
    }
    if (isCostPlusContract) {
      return {
        searchPlaceholder: "جستجوی کد، عنوان بخش هزینه یا دسته هزینه...",
        allScopeLabel: "کل بخش‌ها",
        leavesScopeLabel: "بخش‌های هزینه",
        codeColHeader: "کد و سطح هزینه",
        titleColHeader: "شرح بخش هزینه، دسته و نرخ حق‌الزحمه",
        weightColHeader: "سهم وزنی (٪)",
        unitPriceColHeader: "کارمزد / تغییرات",
        budgetColHeader: `هزینه مستقیم هدف (${activeCurrency})`,
        evColHeader: "هزینه تاییدشده و مانده (EV / ETC)",
        footerTitle: "جمع کل بخش‌های هزینه نمایش داده شده",
        footerBudgetLabel: "جمع هزینه مستقیم هدف",
        countSummaryLabel: "تعداد کل بخش‌های هزینه:",
      };
    }
    return {
      searchPlaceholder: "جستجوی کد ساختار، عنوان بسته کاری یا واحد...",
      allScopeLabel: "کل ساختار",
      leavesScopeLabel: "بسته‌های اجرایی",
      codeColHeader: "کد و سطح ساختار",
      titleColHeader: "شرح بسته کاری و مشخصات قراردادی",
      weightColHeader: "ضریب وزن (٪)",
      unitPriceColHeader: "بهای واحد / تغییرات",
      budgetColHeader: `برآورد مبنا (${activeCurrency})`,
      evColHeader: "کارکرد محقق‌شده و مانده (EV / ETC)",
      footerTitle: "جمع کل ساختار شکست نمایش داده شده",
      footerBudgetLabel: "جمع کل برآورد مبنا",
      countSummaryLabel: "تعداد کل ردیف‌های ساختار مبنا:",
    };
  }, [isLumpSumContract, isCostPlusContract, activeCurrency]);

  const getRootAncestorId = useCallback(
    (node: CbsNode): string => {
      let curr: CbsNode | undefined = node;
      const seen = new Set<string>();
      while (curr && curr.parentId && !seen.has(curr.id)) {
        seen.add(curr.id);
        const parent = currentProjectNodes.find((p) => p.id === curr?.parentId);
        if (!parent) break;
        curr = parent;
      }
      return curr?.id || node.id;
    },
    [currentProjectNodes],
  );

  // Approved Variations Analytics for this CBS / LUMP_SUM / COST_PLUS project (only final-frozen / fully approved VOs)
  const approvedVariationsStats = useMemo(() => {
    const approvedVos = variationsList.filter((v) => {
      if (String(v.projectId).trim() !== String(projId).trim()) return false;
      if ((v as any).isArchived) return false;
      if (v.isFinalFrozen === true || (v as any).isFrozen === true) return true;
      const st = String(v.status || "").toUpperCase();
      return (
        st === WorkflowStatus.APPROVED_FINAL ||
        st === "FINAL_APPROVED" ||
        st === "APPROVED_FINAL" ||
        st === "APPROVED" ||
        (st === WorkflowStatus.APPROVED_BY_EMPLOYER && v.isFinalFrozen !== false)
      );
    });

    const contractType = String(activeProjectObj?.contractType || "").toUpperCase();
    const isLumpSumProj = contractType === "LUMP_SUM";
    const isCostPlusProj = contractType === "COST_PLUS";
    const lumpSumVarCoeff = isLumpSumProj
      ? resolveLumpSumVariationEffectiveCoeff(activeProjectObj)
      : 1;

    const nodeByNormCode = new Map<string, CbsNode>();
    currentProjectNodes.forEach((n) => {
      const nc = normalizeCbsCode(n.code);
      if (nc && !nodeByNormCode.has(nc)) nodeByNormCode.set(nc, n);
    });
    const mappingByNormCode = new Map<string, any>();
    (activeProjectObj?.cbsMapping || []).forEach((m: any) => {
      const nc = normalizeCbsCode(m.cbsCode);
      if (nc && !mappingByNormCode.has(nc)) mappingByNormCode.set(nc, m);
    });

    let netDelta = 0;
    const perCodeDelta = new Map<string, number>();

    approvedVos.forEach((vo) => {
      const items = Array.isArray(vo.items) ? vo.items : [];
      items.forEach((item: any) => {
        const cleanC = String(item.code || "").trim();
        const normC = normalizeCbsCode(cleanC);
        const origQty = Number(item.originalQty || 0);
        const effQty = Number(
          item.employerQty ?? item.consultantQty ?? item.contractorQty ?? origQty,
        );
        const unitPrice = Number(item.unitPrice || 0);
        const isLumpRow = Boolean(item.isLumpSumRow) || unitPrice <= 0;
        const explicitFinalAmt =
          item.employerAmount ?? item.consultantAmount ?? item.contractorAmount;
        const rawCoeff = Number(item.independentCoefficient || 0);
        const effCoeff =
          rawCoeff > 0 && rawCoeff !== 1
            ? rawCoeff
            : isLumpSumProj
              ? lumpSumVarCoeff
              : 1;

        let directDelta = 0;
        if (isLumpRow && explicitFinalAmt !== undefined && Number.isFinite(Number(explicitFinalAmt))) {
          const origAmt =
            item.originalAmount !== undefined && Number.isFinite(Number(item.originalAmount))
              ? Number(item.originalAmount)
              : Number(nodeByNormCode.get(normC)?.budget || 0);
          directDelta = Math.round((Number(explicitFinalAmt) - origAmt) * effCoeff);
        } else {
          directDelta = Math.round((effQty - origQty) * unitPrice * effCoeff);
        }

        let effectiveContractDelta = directDelta;
        if (isCostPlusProj && directDelta !== 0) {
          const matchedNode = nodeByNormCode.get(normC);
          const matchedMap = mappingByNormCode.get(normC);
          const feeInfo = resolveCostPlusNodeFeeInfo(
            matchedNode || item,
            activeProjectObj,
            matchedMap,
            Math.abs(directDelta),
          );
          if (!feeInfo.isFeeExempt && feeInfo.feePercent > 0) {
            effectiveContractDelta = Math.round(directDelta * (1 + feeInfo.feePercent / 100));
          }
        }

        netDelta += effectiveContractDelta;
        if (cleanC) {
          perCodeDelta.set(cleanC, (perCodeDelta.get(cleanC) || 0) + directDelta);
        }
      });
    });

    return {
      count: approvedVos.length,
      netDelta,
      perCodeDelta,
    };
  }, [variationsList, projId, activeProjectObj, currentProjectNodes]);

  // Comprehensive Estimate-Parity Analytics
  const cbsAnalytics = useMemo(() => {
    const totalNodesCount = currentProjectNodes.length;
    const leafNodes = currentProjectNodes.filter(
      (n) => (childrenMap.get(n.id)?.length || 0) === 0,
    );
    const parentNodesCount = totalNodesCount - leafNodes.length;
    const maxDepth =
      totalNodesCount > 0
        ? Math.max(...currentProjectNodes.map((n) => Number(n.level || 0)), 0) + 1
        : 0;

    const totalWeightCoefficients = rootNodes.reduce(
      (sum, n) => sum + Number(n.weightPercent || 0),
      0,
    );
    const totalBudgetCalculated = rootNodes.reduce(
      (sum, n) => sum + getAggregatedBudget(n.id, currentProjectNodes),
      0,
    );

    const totalEarnedValue = rootNodes.reduce((sum, n) => {
      const bgt = getAggregatedBudget(n.id, currentProjectNodes);
      const pct = getRealizedProgressPercent(n.id, currentProjectNodes);
      return sum + (bgt * pct) / 100;
    }, 0);

    const inProgressEarnedValue = rootNodes.reduce((sum, n) => {
      const bgt = getAggregatedBudget(n.id, currentProjectNodes);
      const pct = getInProgressPercent(n.id, currentProjectNodes);
      return sum + (bgt * pct) / 100;
    }, 0);
    const inProgressPct =
      totalBudgetCalculated > 0 ? (inProgressEarnedValue / totalBudgetCalculated) * 100 : 0;

    const totalEtc = Math.max(0, totalBudgetCalculated - totalEarnedValue);
    const overallRealizedPct =
      totalBudgetCalculated > 0 ? (totalEarnedValue / totalBudgetCalculated) * 100 : 0;

    const initialContractBudget = Number(activeProjectObj?.initialBudget || 0);
    const approvedRevisions = Array.isArray(activeProjectObj?.revisions)
      ? activeProjectObj!.revisions.filter((r: any) => !r.status || r.status === "APPROVED")
      : [];
    const projectRevisionsDelta = approvedRevisions.reduce(
      (s: number, r: any) => s + Number(r.amountDifference || 0),
      0,
    );
    const effectiveApprovedDelta =
      approvedRevisions.length > 0 ? projectRevisionsDelta : approvedVariationsStats.netDelta;
    const currentContractBudget =
      initialContractBudget > 0
        ? Math.max(0, initialContractBudget + effectiveApprovedDelta)
        : totalBudgetCalculated;

    const isCostPlus = activeProjectObj?.contractType === "COST_PLUS";
    const costPlusSummary = isCostPlus
      ? computeCostPlusBaselineSummary(
          leafNodes,
          activeProjectObj,
          undefined,
          (n) => getAggregatedBudget(n.id, currentProjectNodes),
        )
      : null;

    // For COST_PLUS, compare Direct + Management Fee against Contract Ceiling (which is fee-inclusive)
    const effectiveBaselineForContractMatch =
      isCostPlus && costPlusSummary ? costPlusSummary.totalCommitmentWithFee : totalBudgetCalculated;

    const budgetDiff = effectiveBaselineForContractMatch - currentContractBudget;
    const budgetMatchPct =
      currentContractBudget > 0
        ? (effectiveBaselineForContractMatch / currentContractBudget) * 100
        : 0;

    const activeOrFrozenCount = currentProjectNodes.filter(
      (n) => n.status === "ACTIVE" || n.status === "FROZEN",
    ).length;
    const draftOrDisabledCount = currentProjectNodes.filter(
      (n) => n.status === "DRAFT" || n.status === "DEACTIVATED",
    ).length;

    const completedMilestonesCount = leafNodes.filter(
      (n) => getRealizedProgressPercent(n.id, currentProjectNodes) >= 99.9,
    ).length;

    const baseFeePercent = Number(
      (activeProjectObj as any)?.costPlusTerms?.baseManagementFeePercent ??
        (activeProjectObj as any)?.costPlusTerms?.managementFeePercent ??
        0,
    );

    const rootGroupsMeta = rootNodes.map((rn) => {
      const descendantsCount = currentProjectNodes.filter(
        (n) => n.id !== rn.id && getRootAncestorId(n) === rn.id,
      ).length;
      return {
        node: rn,
        descendantsCount,
        aggregatedBudget: getAggregatedBudget(rn.id, currentProjectNodes),
        realizedPct: getRealizedProgressPercent(rn.id, currentProjectNodes),
      };
    });

    return {
      totalNodesCount,
      leafCount: leafNodes.length,
      parentNodesCount,
      maxDepth,
      totalWeightCoefficients,
      totalBudgetCalculated,
      effectiveBaselineForContractMatch,
      costPlusSummary,
      totalEarnedValue,
      inProgressEarnedValue,
      inProgressPct,
      totalEtc,
      overallRealizedPct,
      initialContractBudget,
      currentContractBudget,
      budgetDiff,
      budgetMatchPct,
      activeOrFrozenCount,
      draftOrDisabledCount,
      completedMilestonesCount,
      baseFeePercent,
      rootGroupsMeta,
    };
  }, [
    currentProjectNodes,
    childrenMap,
    rootNodes,
    activeProjectObj,
    approvedVariationsStats.netDelta,
    getAggregatedBudget,
    getRealizedProgressPercent,
    getInProgressPercent,
    getRootAncestorId,
  ]);

  // Filtered items matching Search, Scope & Status
  const filteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return currentProjectNodes.filter((node) => {
      const hasChildren = (childrenMap.get(node.id)?.length || 0) > 0;
      const evPct = getRealizedProgressPercent(node.id, currentProjectNodes);
      const normCode = normalizeCbsCode(node.code);
      const mapRow =
        (activeProjectObj?.cbsMapping || []).find((m: any) => normalizeCbsCode(m.cbsCode) === normCode) ||
        (activeProjectObj?.wbsScheduleMapping || []).find((w: any) => normalizeCbsCode(w.cbsCode) === normCode);

      const queryMatch =
        !q ||
        (node.title || "").toLowerCase().includes(q) ||
        (node.code || "").toLowerCase().includes(q) ||
        (node.unit || "").toLowerCase().includes(q) ||
        (node.description || "").toLowerCase().includes(q) ||
        String((node as any).wbsCode || mapRow?.wbsCode || "").toLowerCase().includes(q) ||
        String((node as any).targetDate || mapRow?.targetDate || mapRow?.baselineEndDate || "")
          .toLowerCase()
          .includes(q) ||
        String((node as any).milestoneCondition || mapRow?.milestoneCondition || "")
          .toLowerCase()
          .includes(q) ||
        String((node as any).costCategory || mapRow?.costCategory || "")
          .toLowerCase()
          .includes(q);

      const scopeMatch =
        nodeScopeFilter === "ALL" ||
        (nodeScopeFilter === "HEADERS" && hasChildren) ||
        (nodeScopeFilter === "LEAVES" && !hasChildren) ||
        (nodeScopeFilter === "WITH_EV" && evPct > 0);

      const statusMatch =
        statusFilter === "ALL" ||
        (statusFilter === "ACTIVE_FROZEN" &&
          (node.status === "ACTIVE" || node.status === "FROZEN")) ||
        node.status === statusFilter;

      return queryMatch && scopeMatch && statusMatch;
    });
  }, [
    currentProjectNodes,
    childrenMap,
    activeProjectObj,
    searchQuery,
    nodeScopeFilter,
    statusFilter,
    getRealizedProgressPercent,
  ]);

  // Visible Totals for sticky Table Footer (preventing double-count by summing root-level visible subtrees or leaves)
  const visibleSummaryTotals = useMemo(() => {
    const visibleIds = new Set(filteredNodes.map((n) => n.id));
    // Sum top-most visible nodes (whose parent is not in visibleIds) to avoid double counting
    const topVisible = filteredNodes.filter((n) => !n.parentId || !visibleIds.has(n.parentId));
    const budgetSum = topVisible.reduce(
      (s, n) => s + getAggregatedBudget(n.id, currentProjectNodes),
      0,
    );
    const weightSum = topVisible.reduce((s, n) => s + Number(n.weightPercent || 0), 0);
    const evSum = topVisible.reduce((s, n) => {
      const b = getAggregatedBudget(n.id, currentProjectNodes);
      const p = getRealizedProgressPercent(n.id, currentProjectNodes);
      return s + (b * p) / 100;
    }, 0);
    const etcSum = Math.max(0, budgetSum - evSum);
    const avgPct = budgetSum > 0 ? (evSum / budgetSum) * 100 : 0;

    let costPlusFeeSum = 0;
    if (isCostPlusContract) {
      const collectSubtreeLeaves = (node: CbsNode, visited = new Set<string>()): CbsNode[] => {
        if (visited.has(node.id)) return [];
        visited.add(node.id);
        const ch = childrenMap.get(node.id) || [];
        if (ch.length === 0) return [node];
        return ch.flatMap((c) => collectSubtreeLeaves(c, new Set(visited)));
      };
      const seenLeaves = new Set<string>();
      topVisible.forEach((topNode) => {
        collectSubtreeLeaves(topNode).forEach((leaf) => {
          if (seenLeaves.has(leaf.id)) return;
          seenLeaves.add(leaf.id);
          const b = getAggregatedBudget(leaf.id, currentProjectNodes);
          const normCode = normalizeCbsCode(leaf.code);
          const mapRow = (activeProjectObj?.cbsMapping || []).find(
            (m: any) => normalizeCbsCode(m.cbsCode) === normCode,
          );
          const cpInfo = resolveCostPlusNodeFeeInfo(leaf, activeProjectObj, mapRow, b);
          costPlusFeeSum += cpInfo.feeAmount;
        });
      });
    }
    const costPlusEffectiveFeePct = budgetSum > 0 ? (costPlusFeeSum / budgetSum) * 100 : 0;

    return {
      budgetSum,
      weightSum,
      evSum,
      etcSum,
      avgPct,
      costPlusFeeSum,
      costPlusEffectiveFeePct,
    };
  }, [
    filteredNodes,
    currentProjectNodes,
    childrenMap,
    isCostPlusContract,
    activeProjectObj,
    getAggregatedBudget,
    getRealizedProgressPercent,
  ]);

  // Toggle expand/collapse all Root Chapters
  const expandAllChapters = () => setCollapsedRootChapters({});
  const collapseAllChapters = () => {
    const next: Record<string, boolean> = {};
    rootNodes.forEach((rn) => {
      next[rn.id] = true;
    });
    setCollapsedRootChapters(next);
  };

  // Excel Export (preserved + enhanced)
  const handleExportCbsExcel = () => {
    if (!hasProjectAccess) {
      showToast("شما مجوز دریافت خروجی از این قرارداد را ندارید.", "error");
      return;
    }
    if (currentProjectNodes.length === 0) {
      showToast("هیچ داده‌ای برای خروجی اکسل وجود ندارد.", "error");
      return;
    }

    const isLumpSumProj = activeProjectObj?.contractType === "LUMP_SUM";
    const isCostPlusProj = activeProjectObj?.contractType === "COST_PLUS";
    const contractTypeLabel = isLumpSumProj
      ? "قرارداد سرجمع (Lump Sum)"
      : isCostPlusProj
        ? "قرارداد مدیریت پیمان (Cost Plus)"
        : "ساختار شکست هزینه (CBS)";

    const rows = currentProjectNodes.map((n, index) => {
      const hasChildren = (childrenMap.get(n.id)?.length || 0) > 0;
      const aggBudget = getAggregatedBudget(n.id, currentProjectNodes);
      const realizedPct = getRealizedProgressPercent(n.id, currentProjectNodes);
      const evAmount = Math.round((realizedPct / 100) * aggBudget);
      const etcAmount = Math.max(0, Math.round(aggBudget - evAmount));
      const normCode = normalizeCbsCode(n.code);
      const mapRow =
        (activeProjectObj?.cbsMapping || []).find((m: any) => normalizeCbsCode(m.cbsCode) === normCode) ||
        (activeProjectObj?.wbsScheduleMapping || []).find((m: any) => normalizeCbsCode(m.cbsCode) === normCode);
      const cpInfo = isCostPlusProj ? resolveCostPlusNodeFeeInfo(n, activeProjectObj, mapRow, aggBudget) : null;
      const wbsCodeVal = (n as any).wbsCode || mapRow?.wbsCode || "-";
      const targetDateVal = (n as any).targetDate || mapRow?.targetDate || mapRow?.baselineEndDate || "-";
      const statusLabel =
        n.status === "ACTIVE"
          ? "فعال"
          : n.status === "FROZEN"
            ? "منجمد (مبنا)"
            : n.status === "DEACTIVATED"
              ? "غیرفعال"
              : "پیش‌نویس";

      return {
        ردیف: index + 1,
        "کد ساختار": sanitizeExcelCell(n.code),
        ...(isLumpSumProj
          ? {
              "کد WBS": sanitizeExcelCell(wbsCodeVal),
              "تاریخ هدف": sanitizeExcelCell(targetDateVal),
            }
          : {}),
        سطح: n.level,
        "نوع گره": hasChildren ? "سرفصل تجمیعی" : "ردیف اجرایی (برگ)",
        "منبع ردیف":
          (n as any).isContractBaseline === false || (n as any).addedViaVariationId
            ? "ردیف جدید (تغییر مقادیر)"
            : (n as any).lastVariationId
              ? "خط مبنا (اصلاح‌شده طی تغییر مقادیر)"
              : "خط مبنای اولیه پیمان",
        "عنوان فعالیت / بسته کاری": sanitizeExcelCell(`${"   ".repeat(Math.min(4, n.level || 0))}${n.title}`),
        ...(isCostPlusProj
          ? {
              "دسته هزینه": sanitizeExcelCell(cpInfo?.costCategory || "-"),
            }
          : {}),
        واحد: sanitizeExcelCell(n.unit || "-"),
        مقدار: Number(n.quantity || 0),
        [`بهای واحد (${activeCurrency})`]: Number(n.unitPrice || 0),
        "سهم وزنی (٪)": Number((n.weightPercent || 0).toFixed(3)),
        [`${isCostPlusProj ? "هزینه مستقیم هدف" : "بودجه مصوب BAC"} (${activeCurrency})`]: Math.round(aggBudget),
        "پیشرفت مصوب (٪)": Number(realizedPct.toFixed(2)),
        [`ارزش کسب‌شده مصوب EV (${activeCurrency})`]: evAmount,
        [`باقیمانده ETC (${activeCurrency})`]: etcAmount,
        "شرط آزادسازی / شرح مرحله": sanitizeExcelCell((n as any).milestoneCondition || mapRow?.milestoneCondition || "-"),
        "حق‌الزحمه مدیریت پیمان (٪)": cpInfo
          ? cpInfo.isFeeExempt
            ? "معاف (0%)"
            : cpInfo.feePercent
          : "-",
        ...(isCostPlusProj && cpInfo
          ? {
              [`مبلغ کارمزد (${activeCurrency})`]: cpInfo.feeAmount,
              [`جمع با کارمزد (${activeCurrency})`]: cpInfo.totalWithFee,
            }
          : {}),
        وضعیت: statusLabel,
      };
    });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [
      { wch: 7 }, { wch: 14 },
      ...(isLumpSumProj ? [{ wch: 14 }, { wch: 14 }] : []),
      { wch: 8 }, { wch: 18 }, { wch: 42 },
      ...(isCostPlusProj ? [{ wch: 20 }] : []),
      { wch: 12 }, { wch: 10 }, { wch: 16 }, { wch: 12 }, { wch: 20 },
      { wch: 16 }, { wch: 20 }, { wch: 20 }, { wch: 30 }, { wch: 18 },
      ...(isCostPlusProj ? [{ wch: 18 }, { wch: 20 }] : []),
      { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, "ساختار شکست مبنا");

    const metaRows: { "عنوان فیلد": string; مقدار: string | number }[] = [
      { "عنوان فیلد": "نام پروژه / پیمان", مقدار: sanitizeExcelCell(projectTitle) },
      { "عنوان فیلد": "شماره قرارداد", مقدار: sanitizeExcelCell(activeProjectObj?.contractNumber || "---") },
      { "عنوان فیلد": "نوع قرارداد", مقدار: contractTypeLabel },
      { "عنوان فیلد": "واحد پول", مقدار: sanitizeExcelCell(activeCurrency) },
      ...(isCostPlusProj && cbsAnalytics.costPlusSummary
        ? [
            { "عنوان فیلد": "جمع هزینه‌های مستقیم هدف", مقدار: Math.round(cbsAnalytics.costPlusSummary.directCostTotal) },
            { "عنوان فیلد": "حق‌الزحمه مدیریت پیمان", مقدار: Math.round(cbsAnalytics.costPlusSummary.totalManagementFee) },
            { "عنوان فیلد": "جمع کل تعهد پیمان (مستقیم + کارمزد)", مقدار: Math.round(cbsAnalytics.costPlusSummary.totalCommitmentWithFee) },
            ...(cbsAnalytics.costPlusSummary.gmpCeiling > 0
              ? [
                  { "عنوان فیلد": "سقف تضمینی GMP", مقدار: Math.round(cbsAnalytics.costPlusSummary.gmpCeiling) },
                  { "عنوان فیلد": "حاشیه امن تا GMP", مقدار: Math.round(cbsAnalytics.costPlusSummary.gmpHeadroom) },
                ]
              : []),
          ]
        : [{ "عنوان فیلد": "جمع برآورد ساختار شکست", مقدار: Math.round(cbsAnalytics.totalBudgetCalculated) }]),
      { "عنوان فیلد": "ارزش کسب‌شده مصوب (EV)", مقدار: Math.round(cbsAnalytics.totalEarnedValue) },
      { "عنوان فیلد": "تاریخ خروجی", مقدار: new Date().toLocaleDateString("fa-IR") },
    ];
    const metaSheet = XLSX.utils.json_to_sheet(metaRows);
    metaSheet["!cols"] = [{ wch: 30 }, { wch: 40 }];
    XLSX.utils.book_append_sheet(wb, metaSheet, "شناسنامه پیمان");

    const safeName = String(activeProjectObj?.contractNumber || projId).replace(/[^a-zA-Z0-9_-]/g, "_");
    XLSX.writeFile(wb, `CBS_Baseline_${safeName}.xlsx`);
    showToast("فایل اکسل برآورد و ساختار شکست مبنا با موفقیت صادر شد.", "success");
  };

  // Official A4 Print handled interactively via CbsEstimateOfficialPrintModal

  const detailNode = useMemo(
    () => currentProjectNodes.find((n) => n.id === detailModalNodeId) || null,
    [currentProjectNodes, detailModalNodeId],
  );

  const currentVersionLabel = useMemo(() => {
    try {
      const saved = localStorage.getItem("hamyar_cbs_revisions");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const matched = parsed.find(
            (r: any) => !r.projectId || String(r.projectId).trim() === String(projId).trim(),
          );
          if (matched?.version) return String(matched.version);
        }
      }
    } catch {}
    return "V1.0";
  }, [projId]);

  const renderEstimateTableRow = (node: CbsNode, displayIdx: number) => {
    const hasChildren = (childrenMap.get(node.id)?.length || 0) > 0;
    const aggBudget = getAggregatedBudget(node.id, currentProjectNodes);
    const realizedPct = getRealizedProgressPercent(node.id, currentProjectNodes);
    const earnedVal = Math.round((aggBudget * realizedPct) / 100);
    const etcVal = Math.max(0, Math.round(aggBudget - earnedVal));
    const varDelta = approvedVariationsStats.perCodeDelta.get(String(node.code || "").trim()) || 0;
    const normCode = normalizeCbsCode(node.code);
    const cbsMapRow = (activeProjectObj?.cbsMapping || []).find(
      (m: any) => normalizeCbsCode(m.cbsCode) === normCode,
    );
    const wbsRow =
      cbsMapRow ||
      (activeProjectObj?.wbsScheduleMapping || []).find(
        (w: any) => normalizeCbsCode(w.cbsCode) === normCode,
      );
    const milestoneCond = (node as any).milestoneCondition || wbsRow?.milestoneCondition;
    const nodeWbsCode = (node as any).wbsCode || wbsRow?.wbsCode;
    const nodeTargetDate = (node as any).targetDate || wbsRow?.targetDate || wbsRow?.baselineEndDate;
    const costPlusFeeInfo =
      activeProjectObj?.contractType === "COST_PLUS"
        ? resolveCostPlusNodeFeeInfo(node, activeProjectObj, wbsRow, aggBudget)
        : null;

    const statusLabel =
      node.status === "ACTIVE"
        ? "فعال"
        : node.status === "FROZEN"
          ? "منجمد (مبنا)"
          : node.status === "DEACTIVATED"
            ? "غیرفعال"
            : "پیش‌نویس";

    const statusColorClass =
      node.status === "FROZEN"
        ? "bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/60"
        : node.status === "ACTIVE"
          ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60"
          : node.status === "DEACTIVATED"
            ? "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/60"
            : "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60";

    const indentPx = effectiveGroupByRootChapter
      ? Math.max(0, (node.level - 1) * 18)
      : node.level * 16;

    return (
      <tr
        key={node.id}
        onClick={() => setDetailModalNodeId(node.id)}
        className={`cursor-pointer transition-colors group ${
          hasChildren
            ? "bg-[#faf8f4]/80 dark:bg-slate-800/40 hover:bg-stone-100/70 dark:hover:bg-slate-800/70 font-bold"
            : "bg-white dark:bg-slate-900 hover:bg-[#faf8f4]/90 dark:hover:bg-slate-800/30"
        }`}
      >
        {/* 1. Row Index */}
        <td className="py-3 px-3 text-center font-mono tabular-nums font-bold text-stone-400 dark:text-slate-500 border-l border-[#ece5d8]/50 dark:border-slate-800">
          {(displayIdx + 1).toLocaleString("fa-IR")}
        </td>

        {/* 2. Code & Hierarchy Level */}
        <td className="py-3 px-4 border-l border-[#ece5d8]/50 dark:border-slate-800">
          <div className="flex flex-col items-start gap-1">
            <span className="font-mono tabular-nums font-black text-stone-900 dark:text-white bg-stone-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-stone-200/80 dark:border-slate-700 text-xs tracking-wider">
              {node.code}
            </span>
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-medium text-stone-500 dark:text-slate-400">
              {activeProjectObj?.contractType === "LUMP_SUM" && nodeWbsCode ? (
                <span className="font-mono text-amber-700 dark:text-amber-400 font-bold">
                  WBS: {nodeWbsCode}
                </span>
              ) : (
                <>
                  <span>سطح {(node.level + 1).toLocaleString("fa-IR")}</span>
                  <span aria-hidden="true">·</span>
                  <span>{hasChildren ? "سرفصل تجمیعی" : "بسته مبنای پرداخت"}</span>
                </>
              )}
            </div>
          </div>
        </td>

        {/* 3. Title, Description & Contract-Type Metadata */}
        <td className="py-3 px-4 border-l border-[#ece5d8]/50 dark:border-slate-800">
          <div style={{ paddingRight: `${indentPx}px` }}>
            <div className="flex flex-wrap items-center gap-1.5">
              <p
                className={`text-xs leading-relaxed ${
                  hasChildren
                    ? "font-black text-stone-900 dark:text-white"
                    : "font-bold text-stone-800 dark:text-slate-200"
                }`}
              >
                {node.title}
              </p>
              {!hasChildren &&
                ((node as any).isContractBaseline === false || (node as any).addedViaVariationId) && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[9px] font-black">
                    ردیف الحاقی (تغییر مقادیر)
                  </span>
                )}
              {!hasChildren &&
                (node as any).isContractBaseline !== false &&
                !(node as any).addedViaVariationId &&
                (node as any).lastVariationId && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[9px] font-black">
                    اصلاح‌شده (تغییر مقادیر)
                  </span>
                )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[10px] text-stone-500 dark:text-slate-400">
              {node.description && node.description !== node.title && (
                <span className="truncate max-w-[280px]">{node.description}</span>
              )}
              {activeProjectObj?.contractType === "LUMP_SUM" && (
                <>
                  {nodeTargetDate && (
                    <span className="font-mono tabular-nums text-stone-600 dark:text-slate-300 font-bold">
                      تاریخ هدف: {nodeTargetDate}
                    </span>
                  )}
                  {milestoneCond && (
                    <span className="text-amber-700 dark:text-amber-400 font-bold">
                      {nodeTargetDate ? "· " : ""}شرط آزادسازی: {milestoneCond}
                    </span>
                  )}
                </>
              )}
              {activeProjectObj?.contractType === "COST_PLUS" && costPlusFeeInfo && (
                <>
                  {costPlusFeeInfo.costCategory && (
                    <span className="text-stone-600 dark:text-slate-300 font-bold">
                      دسته: {costPlusFeeInfo.costCategory}
                    </span>
                  )}
                  {costPlusFeeInfo.isFeeExempt ? (
                    <span className="text-sky-700 dark:text-sky-400 font-bold">
                      {costPlusFeeInfo.costCategory ? "· " : ""}معاف از کارمزد (۰٪)
                    </span>
                  ) : (
                    <span className="text-indigo-700 dark:text-indigo-400 font-bold font-mono tabular-nums">
                      {costPlusFeeInfo.costCategory ? "· " : ""}حق‌الزحمه: {costPlusFeeInfo.feePercent}٪ (+{formatAmount(costPlusFeeInfo.feeAmount)}) · جمع:{" "}
                      {formatAmount(costPlusFeeInfo.totalWithFee)} {activeCurrency}
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
        </td>

        {/* 4. Unit & Quantity */}
        <td className="py-3 px-3 text-center border-l border-[#ece5d8]/50 dark:border-slate-800">
          <div className="font-mono tabular-nums font-black text-stone-800 dark:text-slate-200 text-xs">
            {Number(node.quantity || 0) > 0
              ? Number(node.quantity).toLocaleString("fa-IR")
              : "—"}
          </div>
          <div className="text-[10px] font-bold text-stone-400 dark:text-slate-500 mt-0.5">
            {node.unit || "پروژه"}
          </div>
        </td>

        {/* 5. Weight Percent */}
        <td className="py-3 px-4 text-center border-l border-[#ece5d8]/50 dark:border-slate-800">
          <div className="font-mono tabular-nums font-black text-stone-900 dark:text-white text-xs">
            {Number(node.weightPercent || 0).toFixed(2)}٪
          </div>
          <div className="w-full h-1 bg-stone-100 dark:bg-slate-800 rounded-full overflow-hidden mt-1.5">
            <div
              className="h-full bg-amber-500 rounded-full"
              style={{ width: `${Math.min(100, Math.max(0, Number(node.weightPercent || 0)))}%` }}
            />
          </div>
        </td>

        {/* 6. Unit Price / Cost-Plus Management Fee */}
        <td className="py-3 px-4 text-left border-l border-[#ece5d8]/50 dark:border-slate-800">
          {isCostPlusContract && costPlusFeeInfo && !hasChildren ? (
            <>
              <div
                className={`font-mono tabular-nums font-bold text-xs ${
                  costPlusFeeInfo.isFeeExempt
                    ? "text-sky-700 dark:text-sky-400"
                    : "text-indigo-700 dark:text-indigo-400"
                }`}
              >
                {costPlusFeeInfo.isFeeExempt
                  ? "معاف (۰٪)"
                  : `+${formatAmount(costPlusFeeInfo.feeAmount)}`}
              </div>
              {!costPlusFeeInfo.isFeeExempt && (
                <div className="text-[10px] font-mono tabular-nums font-bold text-stone-400 dark:text-slate-500 mt-0.5">
                  نرخ کارمزد: {costPlusFeeInfo.feePercent}٪
                </div>
              )}
            </>
          ) : (
            <div className="font-mono tabular-nums font-bold text-stone-700 dark:text-slate-300 text-xs">
              {hasChildren ? "—" : formatAmount(Number(node.unitPrice || aggBudget))}
            </div>
          )}
          {!hasChildren && varDelta !== 0 && (
            <div
              className={`text-[10px] font-mono tabular-nums font-bold mt-0.5 ${
                varDelta > 0 ? "text-emerald-600" : "text-rose-600"
              }`}
            >
              تغییر: {varDelta > 0 ? "+" : ""}
              {formatAmount(varDelta)}
            </div>
          )}
        </td>

        {/* 7. Baseline Budget (BAC) / Target Direct Cost */}
        <td className="py-3 px-4 text-left border-l border-[#ece5d8]/50 dark:border-slate-800 bg-[#faf8f4]/40 dark:bg-slate-800/20">
          <div className="font-mono tabular-nums font-black text-stone-950 dark:text-white text-sm">
            {formatAmount(aggBudget)}
          </div>
          {isCostPlusContract && costPlusFeeInfo && !hasChildren && !costPlusFeeInfo.isFeeExempt ? (
            <div className="text-[9.5px] font-mono tabular-nums font-bold text-indigo-700 dark:text-indigo-400 mt-0.5">
              با کارمزد: {formatAmount(costPlusFeeInfo.totalWithFee)}
            </div>
          ) : (
            <div className="text-[9px] font-bold text-stone-400 dark:text-slate-500 mt-0.5">
              {activeCurrency}
            </div>
          )}
        </td>

        {/* 8. Realized Earned Value (EV) & Remaining (ETC) */}
        <td className="py-3 px-4 border-l border-[#ece5d8]/50 dark:border-slate-800">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-bold">
              <span className="font-mono tabular-nums font-black text-emerald-700 dark:text-emerald-400">
                {formatAmount(earnedVal)}
              </span>
              <span className="font-mono tabular-nums font-black text-stone-700 dark:text-slate-300">
                {realizedPct.toFixed(1)}٪
              </span>
            </div>
            <div className="w-full h-1.5 bg-stone-100 dark:bg-slate-800 rounded-full overflow-hidden border border-stone-200/60 dark:border-slate-700">
              <div
                className={`h-full transition-all duration-300 ${
                  realizedPct >= 99.9
                    ? "bg-emerald-500"
                    : realizedPct > 0
                      ? "bg-amber-500"
                      : "bg-stone-300 dark:bg-slate-700"
                }`}
                style={{ width: `${Math.min(100, realizedPct)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[9px] text-stone-400 dark:text-slate-500 font-bold">
              <span>مانده ETC:</span>
              <span className="font-mono tabular-nums text-stone-600 dark:text-slate-400">
                {formatAmount(etcVal)}
              </span>
            </div>
          </div>
        </td>

        {/* 9. Status */}
        <td className="py-3 px-3 text-center border-l border-[#ece5d8]/50 dark:border-slate-800">
          <span
            className={`inline-block px-2 py-0.5 rounded-lg text-[10px] font-black border whitespace-nowrap ${statusColorClass}`}
          >
            {statusLabel}
          </span>
        </td>

        {/* 10. Actions */}
        <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => setDetailModalNodeId(node.id)}
            className="p-1.5 text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-slate-800 rounded-lg transition-all cursor-pointer"
            title="مشاهده شناسنامه کامل و کنترل هزینه"
          >
            <Eye size={15} />
          </button>
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-6 pb-8 text-right" dir="rtl">
      {toast && (
        <div
          className={`fixed bottom-6 left-6 z-[200] flex items-center gap-3 px-5 py-3.5 rounded-2xl shadow-2xl border font-bold text-xs animate-slideUp ${
            toast.type === "error"
              ? "bg-rose-600 text-white border-rose-500"
              : toast.type === "success"
                ? "bg-emerald-600 text-white border-emerald-500"
                : "bg-stone-900 text-white border-stone-700"
          }`}
        >
          {toast.type === "error" ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Standalone Project Selector Bar (only when rendered outside TechnicalOffice) */}
      {!selectedProjectId && (
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row justify-between items-center gap-4 no-print">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 bg-stone-900 dark:bg-slate-800 rounded-xl flex items-center justify-center text-[#ffc745]">
              <Layers size={22} />
            </div>
            <div>
              <h2 className="text-base font-black text-stone-900 dark:text-white">
                برآورد و ساختار مبنا
              </h2>
              <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
                مرجع سلسله‌مراتبی بودجه پیمان، تراز اوزان و کنترل پیشرفت مالی
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 bg-[#faf8f4] dark:bg-slate-800 px-3 py-2 rounded-xl border border-stone-200 dark:border-slate-700">
            <Building2 size={16} className="text-amber-600 shrink-0" />
            <select
              value={currentProjId}
              onChange={(e) => {
                const val = e.target.value;
                setCurrentProjId(val);
                localStorage.setItem("hamyar_selected_project_id", val);
                window.dispatchEvent(new CustomEvent("project-changed", { detail: { projectId: val } }));
              }}
              className="bg-transparent text-xs font-black text-stone-900 dark:text-white outline-none cursor-pointer"
            >
              {projectsList
                .filter(
                  (p) =>
                    ["CBS", "LUMP_SUM", "COST_PLUS"].includes(
                      String(p.contractType || "").toUpperCase(),
                    ) && SystemAdminService.canUserAccessProject(p.id, currentUser),
                )
                .map((p) => (
                  <option key={p.id} value={p.id} className="bg-white dark:bg-slate-900 text-stone-900 dark:text-white">
                    {p.title} ({p.contractNumber || "پروژه"})
                  </option>
                ))}
            </select>
          </div>
        </div>
      )}

      {!hasProjectAccess ? (
        <div className="bg-white dark:bg-slate-900 p-10 rounded-3xl border border-rose-200/80 dark:border-rose-900/60 shadow-xs text-center space-y-3">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center border border-rose-200/70 dark:border-rose-800/60">
            <Lock size={26} />
          </div>
          <h3 className="text-base font-black text-stone-900 dark:text-white">
            دسترسی به ساختار مبنای این قرارداد مجاز نیست
          </h3>
          <p className="text-xs font-bold text-stone-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            حساب کاربری شما مجوز مشاهده یا دریافت خروجی از برآورد و ساختار مبنای قرارداد انتخاب‌شده را ندارد.
          </p>
        </div>
      ) : (
      <>
      {/* Row 1: Standard 4-Card Estimate KPI Strip (Matching Unit-Price Estimate) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 no-print">
        {/* Card 1: Total Baseline Budget (BAC) */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
              {activeProjectObj?.contractType === "COST_PLUS"
                ? "جمع کل تعهد مبنا (مستقیم + کارمزد)"
                : "جمع کل برآورد ساختار مبنا"}
            </span>
            <div className="w-9 h-9 rounded-xl bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 flex items-center justify-center">
              <Calculator size={18} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-xl font-black text-stone-900 dark:text-white font-mono tabular-nums tracking-tight">
              {formatAmount(
                activeProjectObj?.contractType === "COST_PLUS" && cbsAnalytics.costPlusSummary
                  ? cbsAnalytics.costPlusSummary.totalCommitmentWithFee
                  : cbsAnalytics.totalBudgetCalculated,
              )}{" "}
              <span className="text-[11px] font-bold text-stone-400 font-sans">
                {activeCurrency}
              </span>
            </div>
            {activeProjectObj?.contractType === "COST_PLUS" && cbsAnalytics.costPlusSummary ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-2 text-[10.5px] font-medium text-stone-500 dark:text-slate-400 tabular-nums">
                <span>
                  مستقیم: <strong className="font-mono text-stone-700 dark:text-slate-200">{formatAmount(cbsAnalytics.costPlusSummary.directCostTotal)}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  کارمزد: <strong className="font-mono text-indigo-700 dark:text-indigo-400">+{formatAmount(cbsAnalytics.costPlusSummary.totalManagementFee)}</strong>
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 mt-2 text-[11px] font-medium text-stone-500 dark:text-slate-400 tabular-nums">
                <span>{cbsAnalytics.leafCount.toLocaleString("fa-IR")} بسته مبنا</span>
                <span aria-hidden="true">·</span>
                <span>{rootNodes.length.toLocaleString("fa-IR")} سرفصل کلان</span>
                <span aria-hidden="true">·</span>
                <span>{cbsAnalytics.maxDepth.toLocaleString("fa-IR")} سطح</span>
              </div>
            )}
          </div>
        </div>

        {/* Card 2: Realized Earned Value (EV) & Remaining (ETC) */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
              کارکرد مصوب نهایی (EV)
            </span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <TrendingUp size={18} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-xl font-black text-emerald-700 dark:text-emerald-400 font-mono tabular-nums tracking-tight">
              {formatAmount(cbsAnalytics.totalEarnedValue)}{" "}
              <span className="text-[11px] font-bold text-stone-400 font-sans">
                {activeCurrency}
              </span>
            </div>
            <div className="w-full h-1.5 bg-stone-100 dark:bg-slate-800 rounded-full overflow-hidden mt-2">
              <div
                className="h-full bg-emerald-500 rounded-full transition-all"
                style={{ width: `${Math.min(100, cbsAnalytics.overallRealizedPct)}%` }}
              />
            </div>
            <div className="flex items-center justify-between mt-1.5 text-[10px] font-medium text-stone-500 dark:text-slate-400 tabular-nums">
              <span>پیشرفت مصوب: {cbsAnalytics.overallRealizedPct.toFixed(1)}٪</span>
              <span>مانده (ETC): {formatAmount(cbsAnalytics.totalEtc)}</span>
            </div>
            {cbsAnalytics.inProgressEarnedValue > 0 && (
              <div className="mt-1 text-[10px] font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                در جریان بررسی: {formatAmount(cbsAnalytics.inProgressEarnedValue)} ({cbsAnalytics.inProgressPct.toFixed(1)}٪)
              </div>
            )}
          </div>
        </div>

        {/* Card 3: Comparison with Initial Contract Budget & Approved Variations */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
              {activeProjectObj?.contractType === "COST_PLUS" &&
              cbsAnalytics.costPlusSummary &&
              cbsAnalytics.costPlusSummary.gmpCeiling > 0
                ? "تراز پیمان و سقف تضمینی (GMP)"
                : "تطابق با مبلغ روزآمد پیمان و تغییرات"}
            </span>
            <span
              className={`text-[11px] font-bold tabular-nums ${
                cbsAnalytics.currentContractBudget <= 0
                  ? "text-stone-400"
                  : Math.abs(cbsAnalytics.budgetDiff) <= 1000
                    ? "text-emerald-600 dark:text-emerald-400"
                    : cbsAnalytics.budgetDiff > 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-amber-600 dark:text-amber-400"
              }`}
            >
              {cbsAnalytics.currentContractBudget > 0
                ? `${cbsAnalytics.budgetMatchPct.toFixed(1)}٪ از سقف جاری`
                : "مبلغ پیمان ثبت نشده"}
            </span>
          </div>
          <div className="mt-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11px] text-stone-400 font-medium">
                {cbsAnalytics.currentContractBudget !== cbsAnalytics.initialContractBudget
                  ? "مبلغ روزآمد پیمان:"
                  : "مبلغ اولیه پیمان:"}
              </span>
              <span className="text-sm font-black text-stone-800 dark:text-slate-200 font-mono tabular-nums">
                {formatAmount(cbsAnalytics.currentContractBudget)}{" "}
                <span className="text-[10px] font-normal text-stone-400 font-sans">
                  {activeCurrency}
                </span>
              </span>
            </div>
            <div className="w-full h-1.5 bg-stone-100 dark:bg-slate-800 rounded-full overflow-hidden mt-2">
              <div
                className={`h-full rounded-full transition-all ${
                  Math.abs(cbsAnalytics.budgetDiff) <= 1000
                    ? "bg-emerald-500"
                    : cbsAnalytics.budgetDiff > 0
                      ? "bg-rose-500"
                      : "bg-amber-500"
                }`}
                style={{
                  width: `${Math.min(100, Math.max(0, cbsAnalytics.budgetMatchPct))}%`,
                }}
              />
            </div>
            <div className="flex items-center justify-between mt-1.5 text-[10px] text-stone-500 dark:text-slate-400 tabular-nums">
              <span>اختلاف برآورد و پیمان:</span>
              <span
                className={`font-mono font-bold ${
                  Math.abs(cbsAnalytics.budgetDiff) <= 1000
                    ? "text-emerald-600 dark:text-emerald-400"
                    : cbsAnalytics.budgetDiff > 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-amber-600 dark:text-amber-400"
                }`}
              >
                {cbsAnalytics.budgetDiff > 0 ? "+" : ""}
                {formatAmount(cbsAnalytics.budgetDiff)}
              </span>
            </div>
            {activeProjectObj?.contractType === "COST_PLUS" &&
              cbsAnalytics.costPlusSummary &&
              cbsAnalytics.costPlusSummary.gmpCeiling > 0 && (
                <div className="flex items-center justify-between mt-1 text-[10px] text-indigo-700 dark:text-indigo-400 font-bold tabular-nums">
                  <span>سقف GMP ({cbsAnalytics.costPlusSummary.gmpUtilizationPct.toFixed(1)}٪):</span>
                  <span className="font-mono">
                    {formatAmount(cbsAnalytics.costPlusSummary.gmpCeiling)} (حاشیه:{" "}
                    {formatAmount(cbsAnalytics.costPlusSummary.gmpHeadroom)})
                  </span>
                </div>
              )}
          </div>
        </div>

        {/* Card 4: Weight Balance & Structural Mix */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-stone-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
              تراز وزنی و ترکیب ساختار شکست
            </span>
            <span
              className={`text-[11px] font-bold font-mono tabular-nums ${
                Math.abs(cbsAnalytics.totalWeightCoefficients - 100) < 0.01
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400"
              }`}
            >
              وزن کل: {cbsAnalytics.totalWeightCoefficients.toFixed(2)}٪
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
            <div className="p-2 rounded-xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200/60 dark:border-slate-700/60">
              <span className="block text-[10px] text-stone-500 dark:text-slate-400">
                {activeProjectObj?.contractType === "COST_PLUS" ? "معاف از کارمزد" : "سرفصل‌ها"}
              </span>
              <span className="text-xs font-black text-stone-900 dark:text-white font-mono tabular-nums">
                {activeProjectObj?.contractType === "COST_PLUS" && cbsAnalytics.costPlusSummary
                  ? `${cbsAnalytics.costPlusSummary.exemptNodesCount.toLocaleString("fa-IR")} بخش`
                  : `${cbsAnalytics.parentNodesCount.toLocaleString("fa-IR")} گره`}
              </span>
            </div>
            <div className="p-2 rounded-xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-800/50">
              <span className="block text-[10px] text-amber-700 dark:text-amber-400">
                {activeProjectObj?.contractType === "LUMP_SUM"
                  ? "مراحل پرداخت"
                  : activeProjectObj?.contractType === "COST_PLUS"
                    ? "بخش‌های هزینه"
                    : "بسته‌های اجرایی"}
              </span>
              <span className="text-xs font-black text-amber-900 dark:text-amber-300 font-mono tabular-nums">
                {cbsAnalytics.leafCount.toLocaleString("fa-IR")} ردیف
              </span>
            </div>
            <div className="p-2 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/50">
              {activeProjectObj?.contractType === "LUMP_SUM" ? (
                <>
                  <span className="block text-[10px] text-emerald-700 dark:text-emerald-400">مراحل مصوب</span>
                  <span className="text-xs font-black text-emerald-900 dark:text-emerald-300 font-mono tabular-nums">
                    {cbsAnalytics.completedMilestonesCount.toLocaleString("fa-IR")} مرحله
                  </span>
                </>
              ) : activeProjectObj?.contractType === "COST_PLUS" && cbsAnalytics.costPlusSummary ? (
                <>
                  <span className="block text-[10px] text-emerald-700 dark:text-emerald-400">نرخ مؤثر کارمزد</span>
                  <span className="text-xs font-black text-emerald-900 dark:text-emerald-300 font-mono tabular-nums">
                    {cbsAnalytics.costPlusSummary.effectiveFeePercent.toFixed(2)}٪
                  </span>
                </>
              ) : (
                <>
                  <span className="block text-[10px] text-emerald-700 dark:text-emerald-400">تغییر مقادیر مصوب</span>
                  <span className="text-xs font-black text-emerald-900 dark:text-emerald-300 font-mono tabular-nums">
                    {approvedVariationsStats.count.toLocaleString("fa-IR")} ابلاغ
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Row 1.5: Contractual & Legal Governance Terms Strip (LUMP_SUM / COST_PLUS) */}
      {(isLumpSumContract || isCostPlusContract) && activeProjectObj && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 px-5 py-3.5 shadow-2xs no-print">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-black text-stone-800 dark:text-slate-200">
              <div className="w-7 h-7 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200/70 dark:border-amber-800/50 flex items-center justify-center shrink-0">
                <Scale size={14} />
              </div>
              <span>
                {isLumpSumContract
                  ? "شرایط حقوقی و قراردادی سرجمع (Lump Sum)"
                  : "ضوابط حقوقی و مالی مدیریت پیمان (Cost Plus)"}
              </span>
            </div>

            {isLumpSumContract && (() => {
              const ls = activeProjectObj.lumpSumTerms;
              const basisLabel =
                ls?.variationValuationBasis === "CONTRACT_BREAKDOWN"
                  ? "آنالیز و تفکیک پیمان"
                  : ls?.variationValuationBasis === "AGREED_INVOICE"
                    ? "توافق‌نامه و فاکتور"
                    : "فهرست‌بهای مبنا";
              const adjLabel =
                ls?.adjustmentType === "INDEX_BASED"
                  ? "تعدیل شاخصی"
                  : ls?.adjustmentType === "FORMULA_BASED"
                    ? "تعدیل فرمولی"
                    : "مقطوع (بدون تعدیل)";
              return (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-bold text-stone-600 dark:text-slate-300">
                  <span>
                    مبنای تغییرات:{" "}
                    <strong className="text-stone-900 dark:text-white">
                      {basisLabel}
                      {ls?.variationReferencePriceList ? ` (${ls.variationReferencePriceList})` : ""}
                    </strong>
                  </span>
                  <span className="text-stone-300 dark:text-slate-700" aria-hidden="true">|</span>
                  <span className="font-mono tabular-nums">
                    سقف تغییرات:{" "}
                    <strong className="text-amber-700 dark:text-amber-400">
                      ±{Number(ls?.maxVariationCeilingPercent ?? 10)}٪
                    </strong>
                  </span>
                  <span className="text-stone-300 dark:text-slate-700" aria-hidden="true">|</span>
                  <span className="font-mono tabular-nums">
                    ضریب تغییرات:{" "}
                    <strong className="text-stone-900 dark:text-white">
                      {Number(ls?.variationCoefficient ?? 1)} ({Number(ls?.variationPlusMinusPercent ?? 0)}٪)
                    </strong>
                  </span>
                  <span className="text-stone-300 dark:text-slate-700" aria-hidden="true">|</span>
                  <span>
                    تعدیل: <strong className="text-stone-900 dark:text-white">{adjLabel}</strong>
                  </span>
                </div>
              );
            })()}

            {isCostPlusContract && (() => {
              const cp = activeProjectObj.costPlusTerms;
              const feeModelDesc =
                cp?.feeModel === "TIERED_BY_CATEGORY"
                  ? `طبقه‌بندی‌شده (مصالح ${cp.materialsFeePercent ?? 0}٪ · دستمزد ${cp.laborSubcontractorFeePercent ?? 0}٪ · ماشین‌آلات ${cp.machineryEquipmentFeePercent ?? 0}٪)`
                  : cp?.feeModel === "FIXED_FEE_PLUS_PERCENT"
                    ? `ثابت ماهانه ${formatAmount(Number(cp.fixedMonthlyFeeAmount || 0))} ${activeCurrency} + ${cp.baseManagementFeePercent ?? cbsAnalytics.baseFeePercent}٪`
                    : `درصدی یکنواخت (${cp?.baseManagementFeePercent ?? cbsAnalytics.baseFeePercent}٪)`;
              return (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-bold text-stone-600 dark:text-slate-300">
                  <span>
                    مدل حق‌الزحمه:{" "}
                    <strong className="text-indigo-700 dark:text-indigo-400">{feeModelDesc}</strong>
                  </span>
                  {Number(cp?.revolvingFundAmount || 0) > 0 && (
                    <>
                      <span className="text-stone-300 dark:text-slate-700" aria-hidden="true">|</span>
                      <span className="font-mono tabular-nums">
                        تنخواه گردان:{" "}
                        <strong className="text-stone-900 dark:text-white">
                          {formatAmount(Number(cp?.revolvingFundAmount || 0))} {activeCurrency} (شارژ در {Number(cp?.revolvingFundReplenishPercent ?? 70)}٪)
                        </strong>
                      </span>
                    </>
                  )}
                  <span className="text-stone-300 dark:text-slate-700" aria-hidden="true">|</span>
                  <span>
                    مبنای کسور:{" "}
                    <strong className="text-stone-900 dark:text-white">
                      {cp?.deductionsOnFeeOnly ? "صرفاً بر حق‌الزحمه" : "کل صورت‌هزینه و حق‌الزحمه"}
                    </strong>
                  </span>
                </div>
              );
            })()}
          </div>

          {isLumpSumContract && activeProjectObj.lumpSumTerms?.milestonePaymentPolicy && (
            <div className="mt-2 pt-2 border-t border-stone-100 dark:border-slate-800 text-[11px] font-bold text-stone-500 dark:text-slate-400">
              ضابطه پرداخت مراحل:{" "}
              <span className="text-stone-700 dark:text-slate-300">
                {activeProjectObj.lumpSumTerms.milestonePaymentPolicy}
              </span>
            </div>
          )}
          {isCostPlusContract &&
            (activeProjectObj.costPlusTerms?.reimbursableCostsPolicy ||
              activeProjectObj.costPlusTerms?.nonReimbursableCostsPolicy) && (
              <div className="mt-2 pt-2 border-t border-stone-100 dark:border-slate-800 flex flex-wrap gap-x-6 gap-y-1 text-[11px] font-bold text-stone-500 dark:text-slate-400">
                {activeProjectObj.costPlusTerms?.reimbursableCostsPolicy && (
                  <span>
                    هزینه‌های قابل بازپرداخت:{" "}
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {activeProjectObj.costPlusTerms.reimbursableCostsPolicy}
                    </span>
                  </span>
                )}
                {activeProjectObj.costPlusTerms?.nonReimbursableCostsPolicy && (
                  <span>
                    غیرقابل بازپرداخت:{" "}
                    <span className="text-rose-700 dark:text-rose-400">
                      {activeProjectObj.costPlusTerms.nonReimbursableCostsPolicy}
                    </span>
                  </span>
                )}
              </div>
            )}
        </div>
      )}

      {/* Row 2: Main Estimate-Style Table Workspace */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/90 dark:border-slate-800 shadow-xs overflow-hidden min-h-[550px] flex flex-col no-print">
        {/* Primary Toolbar (matching Unit-Price Estimate) */}
        <div className="p-5 md:p-6 border-b border-stone-200/80 dark:border-slate-800 flex flex-col xl:flex-row justify-between items-center gap-4 bg-[#faf8f4]/40 dark:bg-slate-900/50">
          <div className="flex flex-col md:flex-row items-center gap-3 w-full xl:w-auto">
            <div className="relative w-full md:w-72">
              <Search
                className="absolute right-4 top-1/2 -translate-y-1/2 text-stone-400"
                size={18}
              />
              <input
                type="text"
                placeholder={contractUiMeta.searchPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-white dark:bg-slate-800 pr-11 pl-4 py-2.5 rounded-xl text-xs font-bold outline-none border border-stone-200 dark:border-slate-700 focus:border-stone-500 text-stone-800 dark:text-white transition-all shadow-2xs"
              />
            </div>

            <div className="flex items-center gap-1 bg-stone-100/90 dark:bg-slate-800 p-1 rounded-xl border border-stone-200/70 dark:border-slate-700">
              <span className="text-[10px] font-bold text-stone-500 dark:text-slate-400 px-2 flex items-center gap-1 whitespace-nowrap">
                <FolderKanban size={13} /> نمایش:
              </span>
              {[
                { id: "ALL", label: contractUiMeta.allScopeLabel },
                ...(hasHierarchicalStructure ? [{ id: "HEADERS", label: "سرفصل‌ها" }] : []),
                { id: "LEAVES", label: contractUiMeta.leavesScopeLabel },
                { id: "WITH_EV", label: "دارای کارکرد" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setNodeScopeFilter(t.id as any)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    nodeScopeFilter === t.id
                      ? "bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-2xs"
                      : "text-stone-600 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center md:justify-end gap-2.5 w-full xl:w-auto flex-1">
            <button
              type="button"
              onClick={() => setIsPrintModalOpen(true)}
              className="shrink-0 flex items-center justify-center gap-2 bg-stone-900 dark:bg-white text-white dark:text-stone-900 px-4 py-2.5 rounded-xl text-xs font-black hover:bg-stone-800 dark:hover:bg-stone-100 transition-all shadow-xs whitespace-nowrap cursor-pointer"
            >
              <Printer size={16} /> چاپ رسمی ساختار مبنا
            </button>

            <button
              type="button"
              onClick={handleExportCbsExcel}
              className="shrink-0 flex items-center justify-center gap-2 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 px-4 py-2.5 rounded-xl text-xs font-bold hover:bg-emerald-600 hover:text-white transition-all shadow-2xs whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet size={16} /> خروجی اکسل
            </button>
          </div>
        </div>

        {/* Secondary Filter & Root-Chapter Grouping Bar (matching Unit-Price Estimate) */}
        <div className="px-5 py-3 bg-stone-50/70 dark:bg-slate-800/40 border-b border-stone-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] font-bold text-stone-500 dark:text-slate-400">
            {contractUiMeta.countSummaryLabel}{" "}
            <strong className="text-stone-800 dark:text-slate-200 font-mono tabular-nums">
              {currentProjectNodes.length.toLocaleString("fa-IR")}
            </strong>
          </div>

          {/* Right Controls: Status Filter + Grouping Toggle + Expand/Collapse */}
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-[11px] font-bold text-stone-700 dark:text-slate-200 outline-none"
            >
              <option value="ALL">همه وضعیت‌ها</option>
              <option value="ACTIVE_FROZEN">فعال و منجمد مبنا</option>
              <option value="FROZEN">فقط منجمد مبنا</option>
              <option value="ACTIVE">فقط فعال</option>
              <option value="DRAFT">پیش‌نویس</option>
              <option value="DEACTIVATED">غیرفعال</option>
            </select>

            {hasHierarchicalStructure && (
              <button
                type="button"
                onClick={() => setGroupByRootChapter((prev) => !prev)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  effectiveGroupByRootChapter
                    ? "bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-800"
                    : "bg-white dark:bg-slate-800 text-stone-600 dark:text-slate-300 border-stone-200 dark:border-slate-700"
                }`}
              >
                <Layers size={14} />
                <span>{effectiveGroupByRootChapter ? "گروه‌بندی سرفصلی: فعال" : "نمایش مسطح یکپارچه"}</span>
              </button>
            )}

            {effectiveGroupByRootChapter && rootNodes.length > 0 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={expandAllChapters}
                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-white dark:bg-slate-800 text-stone-600 dark:text-slate-300 border border-stone-200 dark:border-slate-700 hover:bg-stone-100 whitespace-nowrap cursor-pointer"
                >
                  باز کردن همه
                </button>
                <button
                  type="button"
                  onClick={collapseAllChapters}
                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-white dark:bg-slate-800 text-stone-600 dark:text-slate-300 border border-stone-200 dark:border-slate-700 hover:bg-stone-100 whitespace-nowrap cursor-pointer"
                >
                  بستن همه
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Baseline Governance Notice Strip + Quick Tab Navigation */}
        <div className="px-5 py-2.5 bg-[#faf8f4] dark:bg-slate-900 border-b border-stone-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <Lock size={14} className="text-amber-600 shrink-0" />
            <span>
              ساختار مبنا قفل و مرجع کنترل پیمان است؛ تغییر شرح، مقادیر، وزن یا بودجه صرفاً از طریق{" "}
              <strong className="text-stone-900 dark:text-white">مدیریت قراردادها</strong> یا گردش کار{" "}
              <strong className="text-amber-700 dark:text-amber-400">تغییر مقادیر پیمان</strong> اعمال می‌شود.
            </span>
          </div>
          {onNavigateTab ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onNavigateTab("statements")}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-[10.5px] font-bold text-stone-700 dark:text-slate-200 hover:border-amber-400 hover:text-amber-800 dark:hover:text-amber-300 transition-colors cursor-pointer"
              >
                <FileText size={12} />
                <span>صورت‌وضعیت‌ها</span>
                <ArrowUpLeft size={11} />
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab("variation")}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-[10.5px] font-bold text-stone-700 dark:text-slate-200 hover:border-amber-400 hover:text-amber-800 dark:hover:text-amber-300 transition-colors cursor-pointer"
              >
                <Scale size={12} />
                <span>تغییر مقادیر و الحاقیه</span>
                <ArrowUpLeft size={11} />
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab("discrepancy")}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-stone-200 dark:border-slate-700 text-[10.5px] font-bold text-stone-700 dark:text-slate-200 hover:border-amber-400 hover:text-amber-800 dark:hover:text-amber-300 transition-colors cursor-pointer"
              >
                <GitCompare size={12} />
                <span>تحلیل مغایرت</span>
                <ArrowUpLeft size={11} />
              </button>
            </div>
          ) : (
            <span className="text-[10px] font-mono tabular-nums text-stone-400">
              کلیک روی هر ردیف جهت مشاهده شناسنامه کنترل هزینه و پیشرفت
            </span>
          )}
        </div>

        {/* Main Data Table */}
        <div className="flex-1 overflow-x-auto">
          <table className="w-full text-right text-xs border-collapse">
            <thead>
              <tr className="text-stone-500 dark:text-slate-400 font-black border-b border-[#e5ded0] dark:border-slate-800 bg-[#faf8f4] dark:bg-slate-800/60 text-[11px]">
                <th className="py-3.5 px-3 w-12 text-center border-l border-[#ece5d8]/60 dark:border-slate-800">
                  ردیف
                </th>
                <th className="py-3.5 px-4 w-36 border-l border-[#ece5d8]/60 dark:border-slate-800">
                  {contractUiMeta.codeColHeader}
                </th>
                <th className="py-3.5 px-4 min-w-[260px] border-l border-[#ece5d8]/60 dark:border-slate-800">
                  {contractUiMeta.titleColHeader}
                </th>
                <th className="py-3.5 px-3 w-28 text-center border-l border-[#ece5d8]/60 dark:border-slate-800">
                  واحد و مقدار
                </th>
                <th className="py-3.5 px-4 w-28 text-center border-l border-[#ece5d8]/60 dark:border-slate-800">
                  {contractUiMeta.weightColHeader}
                </th>
                <th className="py-3.5 px-4 w-36 text-left border-l border-[#ece5d8]/60 dark:border-slate-800">
                  {contractUiMeta.unitPriceColHeader}
                </th>
                <th className="py-3.5 px-4 w-40 text-left border-l border-[#ece5d8]/60 dark:border-slate-800">
                  {contractUiMeta.budgetColHeader}
                </th>
                <th className="py-3.5 px-4 w-48 text-center border-l border-[#ece5d8]/60 dark:border-slate-800">
                  {contractUiMeta.evColHeader}
                </th>
                <th className="py-3.5 px-3 w-28 text-center border-l border-[#ece5d8]/60 dark:border-slate-800">
                  وضعیت
                </th>
                <th className="py-3.5 px-3 w-20 text-center">جزئیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ece5d8]/70 dark:divide-slate-800/80">
              {filteredNodes.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-20 text-center">
                    <div className="flex flex-col items-center gap-3 text-stone-400">
                      <div className="w-14 h-14 bg-stone-100 dark:bg-slate-800 rounded-2xl flex items-center justify-center text-stone-400 border border-stone-200 dark:border-slate-700">
                        <Layers size={28} />
                      </div>
                      <p className="font-black text-sm text-stone-700 dark:text-slate-300">
                        {currentProjectNodes.length === 0
                          ? "ساختار شکست مبنا برای این قرارداد هنوز بارگذاری یا تعریف نشده است"
                          : "هیچ گره یا بسته کاری با فیلترهای انتخابی یافت نشد"}
                      </p>
                      <p className="text-[11px] font-bold text-stone-400 max-w-md">
                        {currentProjectNodes.length === 0
                          ? "ساختار شکست هزینه در بخش «مدیریت قراردادها» تعریف و به صورت خودکار با دفتر فنی همگام‌سازی می‌شود."
                          : "عبارت جستجو یا فیلترهای سرفصل و وضعیت را تغییر دهید."}
                      </p>
                      {currentProjectNodes.length === 0 && canSyncOrModifyCbs && (
                        <button
                          type="button"
                          onClick={() => syncFromContractManagement(true)}
                          className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 text-[#ffc745] text-xs font-black hover:bg-stone-800 transition-all cursor-pointer"
                        >
                          <RefreshCw size={14} />
                          <span>همگام‌سازی مجدد از مشخصات قرارداد</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : !effectiveGroupByRootChapter ? (
                filteredNodes.map((node, idx) => renderEstimateTableRow(node, idx))
              ) : (
                (() => {
                  const hasSearchOrScope =
                    searchQuery.trim() !== "" || nodeScopeFilter !== "ALL" || statusFilter !== "ALL";
                  const visibleRootIds = Array.from(
                    new Set(filteredNodes.map((n) => getRootAncestorId(n))),
                  );

                  let runningIdx = 0;

                  return visibleRootIds.map((rootId) => {
                    const rootNode = currentProjectNodes.find((n) => n.id === rootId);
                    if (!rootNode) return null;
                    const groupItems = filteredNodes.filter(
                      (n) => getRootAncestorId(n) === rootId && n.id !== rootId,
                    );
                    const includeRootItself = filteredNodes.some((n) => n.id === rootId);
                    const rootHasAnyDescendants = (childrenMap.get(rootId)?.length || 0) > 0;
                    // Prevent duplicate header + row rendering for standalone leaf root nodes
                    if (!rootHasAnyDescendants && includeRootItself) {
                      return renderEstimateTableRow(rootNode, runningIdx++);
                    }
                    const isCollapsed = !hasSearchOrScope && !!collapsedRootChapters[rootId];
                    const rootBudget = getAggregatedBudget(rootId, currentProjectNodes);
                    const rootEvPct = getRealizedProgressPercent(rootId, currentProjectNodes);
                    const rootEvAmt = Math.round((rootBudget * rootEvPct) / 100);
                    const sharePct =
                      cbsAnalytics.totalBudgetCalculated > 0
                        ? (rootBudget / cbsAnalytics.totalBudgetCalculated) * 100
                        : Number(rootNode.weightPercent || 0);

                    return (
                      <React.Fragment key={`cbs-root-${rootId}`}>
                        <tr
                          onClick={() =>
                            setCollapsedRootChapters((prev) => ({
                              ...prev,
                              [rootId]: !prev[rootId],
                            }))
                          }
                          className="bg-stone-100/90 dark:bg-slate-800/80 hover:bg-stone-200/70 dark:hover:bg-slate-800 cursor-pointer border-y border-[#dcd3c2] dark:border-slate-700 transition-colors"
                        >
                          <td colSpan={6} className="py-2.5 px-4">
                            <div className="flex flex-wrap items-center gap-3">
                              <div className="w-6 h-6 rounded-lg bg-stone-900 dark:bg-slate-700 text-[#ffc745] flex items-center justify-center shrink-0">
                                {isCollapsed ? <ChevronLeft size={14} /> : <ChevronDown size={14} />}
                              </div>
                              <span className="font-mono font-black text-xs text-stone-900 dark:text-white bg-white dark:bg-slate-900 px-2 py-0.5 rounded-md border border-[#e5ded0] dark:border-slate-700">
                                {rootNode.code}
                              </span>
                              <span className="font-black text-stone-900 dark:text-white text-xs">
                                {rootNode.title}
                              </span>
                              <div className="flex items-center gap-2 text-[11px] font-bold text-stone-500 dark:text-slate-400">
                                <span>{groupItems.length.toLocaleString("fa-IR")} زیرمجموعه</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  وزن مبنا: {Number(rootNode.weightPercent || 0).toFixed(2)}٪
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  سهم ریالی: {sharePct.toFixed(1)}٪
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-left border-r border-[#dcd3c2] dark:border-slate-700 bg-amber-50/50 dark:bg-amber-950/20">
                            <div className="text-[9px] font-bold text-amber-800 dark:text-amber-400">
                              جمع سرفصل کلان
                            </div>
                            <div className="font-mono tabular-nums font-black text-stone-950 dark:text-white text-xs">
                              {formatAmount(rootBudget)}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 border-r border-[#dcd3c2] dark:border-slate-700">
                            <div className="flex items-center justify-between text-[10px] font-black">
                              <span className="text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                                {formatAmount(rootEvAmt)}
                              </span>
                              <span className="text-stone-700 dark:text-slate-300 font-mono tabular-nums">
                                {rootEvPct.toFixed(1)}٪
                              </span>
                            </div>
                          </td>
                          <td colSpan={2} className="py-2.5 px-3 text-center">
                            <div className="flex items-center justify-center gap-2">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDetailModalNodeId(rootNode.id);
                                }}
                                className="p-1 text-stone-500 hover:text-stone-900 dark:hover:text-white hover:bg-white dark:hover:bg-slate-700 rounded-md transition-colors cursor-pointer"
                                title="مشاهده شناسنامه سرفصل کلان"
                              >
                                <Eye size={14} />
                              </button>
                              <span className="text-[10px] font-bold text-stone-400">
                                {isCollapsed ? "باز کردن" : "بستن"}
                              </span>
                            </div>
                          </td>
                        </tr>
                        {!isCollapsed &&
                          groupItems.map((child) => renderEstimateTableRow(child, runningIdx++))}
                      </React.Fragment>
                    );
                  });
                })()
              )}
            </tbody>

            {filteredNodes.length > 0 && (
              <tfoot>
                <tr className="bg-stone-900 text-white border-t-2 border-amber-500 sticky bottom-0 z-10 shadow-lg">
                  <td colSpan={4} className="py-3.5 px-4 text-right">
                    <div className="flex items-center gap-3">
                      <Sigma size={18} className="text-[#ffc745]" />
                      <span className="font-black text-xs">
                        {contractUiMeta.footerTitle} ({filteredNodes.length.toLocaleString("fa-IR")} ردیف)
                      </span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-center border-r border-stone-800">
                    <span className="text-[10px] font-bold text-stone-400 block">جمع وزن</span>
                    <span className="font-mono tabular-nums font-black text-[#ffc745] text-xs">
                      {visibleSummaryTotals.weightSum.toFixed(2)}٪
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-left border-r border-stone-800">
                    {isCostPlusContract ? (
                      <>
                        <div className="text-[9px] font-bold text-indigo-300">
                          کارمزد ({visibleSummaryTotals.costPlusEffectiveFeePct.toFixed(2)}٪)
                        </div>
                        <div className="font-mono tabular-nums font-black text-indigo-200 text-xs">
                          +{formatAmount(visibleSummaryTotals.costPlusFeeSum)}
                        </div>
                      </>
                    ) : (
                      <span className="text-[10px] font-bold text-stone-400">واحد: {activeCurrency}</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-left border-r border-stone-800 bg-white/5">
                    <div className="text-[9px] font-bold text-[#ffc745]">
                      {contractUiMeta.footerBudgetLabel}
                    </div>
                    <div className="font-mono tabular-nums font-black text-[#ffc745] text-sm">
                      {formatAmount(visibleSummaryTotals.budgetSum)}
                    </div>
                    {isCostPlusContract && visibleSummaryTotals.costPlusFeeSum > 0 && (
                      <div className="text-[9.5px] font-mono tabular-nums text-indigo-200 mt-0.5">
                        با کارمزد: {formatAmount(visibleSummaryTotals.budgetSum + visibleSummaryTotals.costPlusFeeSum)}
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-center border-r border-stone-800">
                    <div className="text-[9px] font-bold text-emerald-300">
                      محقق‌شده: {visibleSummaryTotals.avgPct.toFixed(1)}٪ ({formatAmount(visibleSummaryTotals.evSum)})
                    </div>
                    <div className="font-mono tabular-nums text-[10px] text-stone-300 mt-0.5">
                      مانده: {formatAmount(visibleSummaryTotals.etcSum)}
                    </div>
                  </td>
                  <td colSpan={2} className="py-3.5 px-4 text-center border-r border-stone-800">
                    <span className="text-[10px] font-bold text-stone-300 tabular-nums">
                      تطابق با پیمان:{" "}
                      {cbsAnalytics.currentContractBudget > 0
                        ? `${cbsAnalytics.budgetMatchPct.toFixed(1)}٪`
                        : "—"}
                    </span>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* NODE DETAIL INSPECTOR MODAL (Read-Only Baseline & Cost Control) */}
      {detailNode && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-stone-900/60 backdrop-blur-sm animate-fadeIn"
            onClick={() => setDetailModalNodeId(null)}
          />
          <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-[#ece5d8] dark:border-slate-800 animate-slideUp max-h-[90vh] flex flex-col">
            <div className="p-5 bg-[#faf8f4] dark:bg-slate-800/80 border-b border-[#ece5d8] dark:border-slate-800 flex justify-between items-start gap-3">
              <div>
                <div className="flex items-center gap-2 text-[11px] font-mono font-bold text-amber-700 dark:text-amber-400">
                  <span>کد ساختار: {detailNode.code}</span>
                  <span aria-hidden="true">·</span>
                  <span>سطح {(detailNode.level + 1).toLocaleString("fa-IR")}</span>
                </div>
                <h3 className="font-black text-stone-900 dark:text-white text-base mt-1">
                  {detailNode.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailModalNodeId(null)}
                className="p-1.5 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-full text-stone-500 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto flex-1">
              {(() => {
                const aggBgt = getAggregatedBudget(detailNode.id, currentProjectNodes);
                const realPct = getRealizedProgressPercent(detailNode.id, currentProjectNodes);
                const ev = Math.round((aggBgt * realPct) / 100);
                const etc = Math.max(0, aggBgt - ev);
                const parentNode = detailNode.parentId
                  ? currentProjectNodes.find((p) => p.id === detailNode.parentId)
                  : null;
                const detailNormCode = normalizeCbsCode(detailNode.code);
                const cbsMapRow = (activeProjectObj?.cbsMapping || []).find(
                  (m: any) => normalizeCbsCode(m.cbsCode) === detailNormCode,
                );
                const wbsRow =
                  cbsMapRow ||
                  (activeProjectObj?.wbsScheduleMapping || []).find(
                    (w: any) => normalizeCbsCode(w.cbsCode) === detailNormCode,
                  );
                const milestoneCond = (detailNode as any).milestoneCondition || wbsRow?.milestoneCondition;
                const detailWbsCode = (detailNode as any).wbsCode || wbsRow?.wbsCode;
                const detailTargetDate =
                  (detailNode as any).targetDate || wbsRow?.targetDate || wbsRow?.baselineEndDate;
                const detailFeeInfo =
                  activeProjectObj?.contractType === "COST_PLUS"
                    ? resolveCostPlusNodeFeeInfo(detailNode, activeProjectObj, wbsRow, aggBgt)
                    : null;

                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-3.5 rounded-2xl bg-[#faf8f4] dark:bg-slate-800/60 border border-[#ece5d8] dark:border-slate-700">
                        <span className="text-[10px] font-bold text-stone-500 dark:text-slate-400 block">
                          {activeProjectObj?.contractType === "COST_PLUS"
                            ? "هزینه مستقیم هدف (Direct Cost)"
                            : "بودجه مصوب مبنا (BAC)"}
                        </span>
                        <span className="text-sm font-black font-mono tabular-nums text-stone-900 dark:text-white mt-1 block">
                          {formatAmount(aggBgt)} {activeCurrency}
                        </span>
                      </div>
                      <div className="p-3.5 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50">
                        <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 block">
                          ارزش کسب‌شده مصوب (EV · {realPct.toFixed(1)}٪)
                        </span>
                        <span className="text-sm font-black font-mono tabular-nums text-emerald-800 dark:text-emerald-300 mt-1 block">
                          {formatAmount(ev)} {activeCurrency}
                        </span>
                      </div>
                      <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-slate-800/40 border border-stone-200/80 dark:border-slate-700">
                        <span className="text-[10px] font-bold text-stone-500 dark:text-slate-400 block">
                          مانده تا تکمیل (ETC)
                        </span>
                        <span className="text-sm font-black font-mono tabular-nums text-stone-800 dark:text-slate-200 mt-1 block">
                          {formatAmount(etc)} {activeCurrency}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/70 dark:border-slate-700">
                        <span className="text-[10px] text-stone-400 block font-bold">واحد سنجش</span>
                        <span className="font-black text-stone-800 dark:text-slate-200 mt-0.5 block">
                          {detailNode.unit || "پروژه"}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/70 dark:border-slate-700">
                        <span className="text-[10px] text-stone-400 block font-bold">مقدار برآورد</span>
                        <span className="font-black font-mono tabular-nums text-stone-800 dark:text-slate-200 mt-0.5 block">
                          {Number(detailNode.quantity || 0).toLocaleString("fa-IR")}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/70 dark:border-slate-700">
                        <span className="text-[10px] text-stone-400 block font-bold">بهای واحد</span>
                        <span className="font-black font-mono tabular-nums text-stone-800 dark:text-slate-200 mt-0.5 block">
                          {formatAmount(Number(detailNode.unitPrice || 0))}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/70 dark:border-slate-700">
                        <span className="text-[10px] text-stone-400 block font-bold">ضریب وزن فیزیکی</span>
                        <span className="font-black font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-0.5 block">
                          {Number(detailNode.weightPercent || 0).toFixed(2)}٪
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-xl border border-stone-200/80 dark:border-slate-700 flex items-center justify-between">
                        <span className="text-stone-500 dark:text-slate-400 font-bold">سرفصل والد:</span>
                        <span className="font-black text-stone-800 dark:text-slate-200">
                          {parentNode ? `${parentNode.code} · ${parentNode.title}` : "گره ریشه (سطح اول)"}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl border border-stone-200/80 dark:border-slate-700 flex items-center justify-between">
                        <span className="text-stone-500 dark:text-slate-400 font-bold">مسئول پیگیری:</span>
                        <span className="font-black text-stone-800 dark:text-slate-200">
                          {detailNode.responsibleUser || "مدیر پروژه"}
                        </span>
                      </div>
                    </div>

                    {activeProjectObj?.contractType === "LUMP_SUM" && (
                      <div className="p-3.5 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-2xl space-y-2 text-xs font-bold">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-amber-800 dark:text-amber-300">شرط آزادسازی مرحله (Milestone):</span>
                          <span className="font-black text-amber-950 dark:text-amber-200">
                            {milestoneCond || "پیشرفت فیزیکی مستمر"}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-amber-200/70 dark:border-amber-800/50 text-[11px]">
                          <span className="text-amber-800 dark:text-amber-300">
                            کد WBS:{" "}
                            <strong className="font-mono text-amber-950 dark:text-amber-100">
                              {detailWbsCode || "ثبت نشده"}
                            </strong>
                          </span>
                          <span className="text-amber-800 dark:text-amber-300">
                            تاریخ هدف:{" "}
                            <strong className="font-mono tabular-nums text-amber-950 dark:text-amber-100">
                              {detailTargetDate || "ثبت نشده"}
                            </strong>
                          </span>
                        </div>
                      </div>
                    )}

                    {activeProjectObj?.contractType === "COST_PLUS" && detailFeeInfo && (
                      <div className="p-3.5 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 rounded-2xl space-y-2 text-xs font-bold">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-indigo-800 dark:text-indigo-300">
                            حق‌الزحمه مدیریت پیمان و سقف کل تعهد:
                          </span>
                          {detailFeeInfo.isFeeExempt ? (
                            <span className="font-black text-sky-800 dark:text-sky-300">
                              معاف از کارمزد (۰٪) · جمع تعهد: {formatAmount(detailFeeInfo.directCost)} {activeCurrency}
                            </span>
                          ) : (
                            <span className="font-mono tabular-nums font-black text-indigo-950 dark:text-indigo-200">
                              {detailFeeInfo.feePercent}٪ (+{formatAmount(detailFeeInfo.feeAmount)}) · جمع با کارمزد:{" "}
                              {formatAmount(detailFeeInfo.totalWithFee)} {activeCurrency}
                            </span>
                          )}
                        </div>
                        {detailFeeInfo.costCategory && (
                          <div className="flex items-center justify-between pt-2 border-t border-indigo-200/70 dark:border-indigo-800/50 text-[11px]">
                            <span className="text-indigo-800 dark:text-indigo-300">دسته هزینه (Cost Category):</span>
                            <span className="font-black text-indigo-950 dark:text-indigo-100">
                              {detailFeeInfo.costCategory}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {detailNode.description && (
                      <div className="space-y-1">
                        <span className="text-[11px] font-bold text-stone-500 dark:text-slate-400 block">
                          شرح عملیات تفصیلی:
                        </span>
                        <p className="p-3.5 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-stone-200/70 dark:border-slate-700 text-xs font-bold text-stone-700 dark:text-slate-300 leading-relaxed">
                          {detailNode.description}
                        </p>
                      </div>
                    )}

                    <div className="p-3.5 bg-[#faf8f4] dark:bg-slate-800/60 border border-[#e5ded0] dark:border-slate-700 rounded-2xl flex items-start gap-2.5 text-[11px] font-bold text-stone-600 dark:text-slate-300">
                      <Info size={16} className="text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        این ردیف جزء ساختار مبنای پیمان است. در صورت نیاز به افزایش، کاهش یا افزودن بسته کاری جدید، از تب «الحاقیه و تغییرات» یا بخش «مدیریت قراردادها» اقدام کنید.
                      </span>
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="p-4 bg-[#faf8f4] dark:bg-slate-800/80 border-t border-[#ece5d8] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              {onNavigateTab ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDetailModalNodeId(null);
                      onNavigateTab("variation");
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 font-bold text-xs rounded-xl hover:bg-amber-100 transition-all cursor-pointer"
                  >
                    <Scale size={14} />
                    <span>تغییر مقادیر / الحاقیه</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDetailModalNodeId(null);
                      onNavigateTab("statements");
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white dark:bg-slate-800 text-stone-700 dark:text-slate-200 border border-stone-200 dark:border-slate-700 font-bold text-xs rounded-xl hover:bg-stone-100 transition-all cursor-pointer"
                  >
                    <FileText size={14} />
                    <span>صورت‌وضعیت‌ها</span>
                  </button>
                </div>
              ) : (
                <div />
              )}
              <button
                type="button"
                onClick={() => setDetailModalNodeId(null)}
                className="px-4 py-2 bg-stone-900 dark:bg-slate-700 text-white font-bold text-xs rounded-xl hover:bg-stone-800 transition-all cursor-pointer"
              >
                بستن
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOM CONFIRMATION DIALOG MODAL */}
      {confirmDialog.isOpen && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-stone-900/60 backdrop-blur-sm animate-fadeIn"
            onClick={() => setConfirmDialog((prev) => ({ ...prev, isOpen: false }))}
          />
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl shadow-2xl overflow-hidden animate-scaleIn border border-[#ece5d8] dark:border-slate-800">
            <div className="p-5 bg-[#faf8f4] dark:bg-slate-800/80 border-b border-[#ece5d8] dark:border-slate-800 flex items-center gap-3">
              <span className="p-2 rounded-xl flex items-center justify-center bg-amber-50 dark:bg-amber-950/50 text-amber-600">
                <Info size={18} />
              </span>
              <h3 className="font-black text-stone-800 dark:text-white text-sm">
                {confirmDialog.title}
              </h3>
            </div>
            <div className="p-6">
              <p className="text-xs text-stone-600 dark:text-slate-300 font-bold leading-relaxed text-right">
                {confirmDialog.message}
              </p>
            </div>
            <div className="p-4 bg-[#faf8f4] dark:bg-slate-800/80 border-t border-[#ece5d8] dark:border-slate-800 flex justify-end gap-2">
              <button
                type="button"
                onClick={confirmDialog.onConfirm}
                className="px-5 py-2.5 bg-amber-600 hover:bg-stone-900 text-white font-black text-xs rounded-xl shadow-md cursor-pointer transition-all"
              >
                {confirmDialog.confirmText}
              </button>
              {confirmDialog.cancelText && (
                <button
                  type="button"
                  onClick={() => setConfirmDialog((prev) => ({ ...prev, isOpen: false }))}
                  className="px-4 py-2.5 bg-stone-100 dark:bg-slate-700 hover:bg-stone-200 text-stone-700 dark:text-slate-200 font-bold text-xs rounded-xl cursor-pointer"
                >
                  {confirmDialog.cancelText}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Official 3-Mode Baseline Estimate Print Studio */}
      <CbsEstimateOfficialPrintModal
        isOpen={isPrintModalOpen && hasProjectAccess}
        onClose={() => setIsPrintModalOpen(false)}
        project={activeProjectObj}
        allNodes={currentProjectNodes as any}
        visibleNodes={filteredNodes as any}
        getRealizedPct={(nodeId) => getRealizedProgressPercent(nodeId, currentProjectNodes)}
        currentVersion={currentVersionLabel}
        hasActiveFilters={Boolean(
          searchQuery.trim() !== "" ||
            nodeScopeFilter !== "ALL" ||
            statusFilter !== "ALL",
        )}
        activeFiltersSummary={[
          nodeScopeFilter !== "ALL" ? `نمایش: ${nodeScopeFilter}` : "",
          statusFilter !== "ALL" ? `وضعیت: ${statusFilter}` : "",
          searchQuery.trim() ? `جستجو: «${searchQuery.trim()}»` : "",
        ]
          .filter(Boolean)
          .join(" / ")}
      />
      </>
      )}
    </div>
  );
}
