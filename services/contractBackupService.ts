import { Project } from '../types';
import { SystemAdminService } from './systemAdminService';
import { DocumentCascadeService } from './documentCascadeService';
import { DatabaseBackupService } from './databaseBackupService';
import { GlobalCacheService } from './globalCacheService';
import { getTodayShamsi } from '../utils/dateUtils';

export const CONTRACT_SCOPED_STORAGE_KEYS: string[] = [
  'hamyar_cbs_contracts',
  'hamyar_cbs_nodes',
  'hamyar_estimates',
  'hamyar_minutes',
  'hamyar_metres',
  'hamyar_statements',
  'hamyar_cbs_statements',
  'hamyar_variations',
  'hamyar_permits',
  'hamyar_mrs',
  'hamyar_mivs',
  'hamyar_mrvs',
  'hamyar_stocktaking',
  'hamyar_adjustments',
  'hamyar_daily_reports',
  'hamyar_qc_inspections',
  'hamyar_qc_ncrs',
  'hamyar_qc_lab_tests',
  'hamyar_qc_checklists',
  'hamyar_hse_work_permits',
  'hamyar_hse_incidents',
  'hamyar_hse_environmental',
  'hamyar_hse_periodic_reports',
  'hamyar_hse_plans',
  'hamyar_hse_ncrs',
  'hamyar_hse_certificates',
  'hamyar_planning_activities',
  'hamyar_project_baselines',
  'hamyar_planning_reports',
  'hamyar_planning_delays',
  'hamyar_periodic_plans',
  'hamyar_progress_trackings',
  'hamyar_delay_claims',
  'delay_claims_list',
  'hamyar_loss_claims',
  'loss_claims_list',
  'hamyar_official_letters',
  'hamyar_communications_letters',
  'hamyar_communications_meetings',
  'hamyar_meetings',
  'hamyar_communications_chats',
  'hamyar_communications_conversations_v2',
  'hamyar_communications_messages_v2',
  'hamyar_drawings',
  'hamyar_dcc_documents',
  'hamyar_dcc_custom_docs',
  'hamyar_dcc_transmittals',
  'hamyar_project_replans',
  'hamyar_contract_change_requests',
  'hamyar_contract_change_audits',
];

const REFRESH_EVENTS: string[] = [
  'projects-updated',
  'cbs-contracts-updated',
  'cbs-nodes-updated',
  'cbs-statements-updated',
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
  'messages-updated',
  'dcc-documents-updated',
  'drawings-updated',
  'wbs-updated',
  'contract-governance-updated',
  'dashboard-refresh',
  'storage',
];

const MODULE_SUMMARY_GROUPS: { id: string; label: string; keys: string[] }[] = [
  {
    id: 'wbs_boq',
    label: 'برآورد، ساختار شکست (WBS/CBS) و برنامه‌ریزی',
    keys: ['hamyar_cbs_contracts', 'hamyar_cbs_nodes', 'hamyar_estimates', 'hamyar_planning_activities', 'hamyar_project_baselines', 'hamyar_project_replans'],
  },
  {
    id: 'statements',
    label: 'صورت‌وضعیت‌ها، تعدیل و صورت‌مجالس',
    keys: ['hamyar_cbs_statements', 'hamyar_statements', 'hamyar_adjustments', 'hamyar_variations', 'hamyar_minutes', 'hamyar_metres'],
  },
  {
    id: 'execution',
    label: 'گزارش‌های روزانه و مجوزهای کارگاهی',
    keys: ['hamyar_daily_reports', 'hamyar_permits', 'hamyar_planning_reports', 'hamyar_planning_delays', 'hamyar_periodic_plans', 'hamyar_progress_trackings'],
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
    label: 'مکاتبات، نقشه‌ها، DCC و ادعاها',
    keys: [
      'hamyar_official_letters', 'hamyar_communications_letters', 'hamyar_communications_meetings',
      'hamyar_meetings', 'hamyar_communications_chats', 'hamyar_communications_conversations_v2',
      'hamyar_communications_messages_v2', 'hamyar_drawings', 'hamyar_dcc_documents',
      'hamyar_dcc_custom_docs', 'hamyar_dcc_transmittals', 'hamyar_delay_claims',
      'delay_claims_list', 'hamyar_loss_claims', 'loss_claims_list',
    ],
  },
  {
    id: 'governance',
    label: 'حاکمیت تغییرات، درخواست‌های ویرایش و تاریخچه حسابرسی',
    keys: ['hamyar_contract_change_requests', 'hamyar_contract_change_audits'],
  },
];

export interface ContractBackupBundle {
  project: Project;
  adminProject?: Record<string, any> | null;
  planningV2Workspace?: any;
  moduleRecords: Record<string, any[]>;
}

export interface ContractBackupPackage {
  format: 'HAMYAR_CONTRACT_BACKUP';
  schemaVersion: string;
  packageType: 'SINGLE_CONTRACT' | 'ALL_CONTRACTS';
  exportedAt: number;
  exportedShamsiDate: string;
  exportedBy: string;
  checksum: string;
  contracts: ContractBackupBundle[];
}

export interface ContractImportPreviewItem {
  projectId: string;
  title: string;
  contractNumber: string;
  contractType: string;
  totalModuleRecords: number;
  hasPlanningV2: boolean;
  breakdown: { id: string; label: string; count: number }[];
  conflictType: 'NONE' | 'SAME_ID' | 'SAME_NUMBER';
  existingTitle?: string;
}

export interface ContractBackupValidationResult {
  ok: boolean;
  error?: string;
  pkg?: ContractBackupPackage;
  items?: ContractImportPreviewItem[];
  hasAnyConflict?: boolean;
}

export type ContractConflictMode = 'OVERWRITE' | 'CLONE_NEW';

const canonicalizeJson = (value: any): any => {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => canonicalizeJson(item));
  const sorted: Record<string, any> = {};
  for (const k of Object.keys(value).sort()) {
    if (value[k] !== undefined) {
      sorted[k] = canonicalizeJson(value[k]);
    }
  }
  return sorted;
};

// Pure-JS SHA-256 fallback for HTTP LAN environments where crypto.subtle is unavailable
const sha256FallbackHex = (input: string): string => {
  const bytes = new TextEncoder().encode(input);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) W[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
      const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H).map((x) => x.toString(16).padStart(8, '0')).join('');
};

const computeSha256Hex = async (text: string): Promise<string> => {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
      const buf = new TextEncoder().encode(text);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {}
  return sha256FallbackHex(text);
};

const safeReadArray = (key: string): any[] => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw === 'undefined' || raw === 'null') return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const safeWriteArray = (key: string, data: any[]): void => {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (err) {
    console.warn(`[ContractBackupService] Failed writing ${key}:`, err);
  }
};

const extractRecordProjectId = (rec: any): string =>
  String(rec?.projectId ?? rec?.contractId ?? rec?.project_id ?? '').trim();

const assertSystemAdmin = () => {
  const user = SystemAdminService.getCurrentUser();
  if (!DocumentCascadeService.isSystemAdminUser(user)) {
    throw new Error('دسترسی غیرمجاز: پشتیبان‌گیری و بازیابی قراردادها فقط برای مدیر کل سیستم مجاز است.');
  }
  return user;
};

const buildBundleForProject = (project: Project): ContractBackupBundle => {
  const pid = String(project.id).trim();
  const adminProjects = safeReadArray('system_admin_projects');
  const adminProject = adminProjects.find((ap: any) => String(ap?.id || '').trim() === pid) || null;

  let planningV2Workspace: any = null;
  try {
    const v2Raw = localStorage.getItem(`hamyar_planning_v2_${pid}`);
    if (v2Raw && v2Raw !== 'undefined' && v2Raw !== 'null') {
      planningV2Workspace = JSON.parse(v2Raw);
    }
  } catch {}

  const moduleRecords: Record<string, any[]> = {};
  for (const key of CONTRACT_SCOPED_STORAGE_KEYS) {
    const allRows = safeReadArray(key);
    if (allRows.length === 0) continue;
    const matched = allRows.filter((item) => extractRecordProjectId(item) === pid);
    if (matched.length > 0) {
      moduleRecords[key] = matched;
    }
  }

  return {
    project,
    adminProject,
    planningV2Workspace,
    moduleRecords,
  };
};

const triggerJsonDownload = (data: ContractBackupPackage, fileName: string) => {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

const sanitizeFileToken = (raw: string): string =>
  String(raw || 'contract')
    .trim()
    .replace(/[^a-zA-Z0-9\u0600-\u06FF_-]+/g, '_')
    .slice(0, 48) || 'contract';

const remapClonedProjectRecords = (
  bundle: ContractBackupBundle,
  newProjectId: string,
  hasNumberCollision: boolean,
  hasTitleCollision: boolean
): {
  project: Project;
  adminProject: Record<string, any> | null;
  planningV2Workspace: any;
  moduleRecords: Record<string, any[]>;
} => {
  const suffix = Math.floor(100 + Math.random() * 900);
  const clonedProject: Project = {
    ...JSON.parse(JSON.stringify(bundle.project)),
    id: newProjectId,
    title: hasTitleCollision ? `${bundle.project.title} (نسخه بازیابی‌شده)` : bundle.project.title,
    contractNumber:
      hasNumberCollision && bundle.project.contractNumber
        ? `${bundle.project.contractNumber}-R${suffix}`
        : bundle.project.contractNumber,
    updatedAt: Date.now(),
  };

  const clonedAdmin = bundle.adminProject
    ? {
        ...JSON.parse(JSON.stringify(bundle.adminProject)),
        id: newProjectId,
        title: clonedProject.title,
        contractNumber: clonedProject.contractNumber,
        updatedAt: Date.now(),
      }
    : null;

  let clonedV2: any = null;
  if (bundle.planningV2Workspace) {
    clonedV2 = JSON.parse(JSON.stringify(bundle.planningV2Workspace));
    if (clonedV2 && typeof clonedV2 === 'object') {
      if ('projectId' in clonedV2) clonedV2.projectId = newProjectId;
      if (clonedV2.meta && typeof clonedV2.meta === 'object' && 'projectId' in clonedV2.meta) {
        clonedV2.meta.projectId = newProjectId;
      }
    }
  }

  // Build CBS node ID remap table so parentId and cbs_statements.values[].cbsId stay coherent
  const cbsNodeIdMap = new Map<string, string>();
  const rawCbsNodes = bundle.moduleRecords['hamyar_cbs_nodes'] || [];
  rawCbsNodes.forEach((n: any, idx: number) => {
    if (n?.id) {
      cbsNodeIdMap.set(String(n.id), `${newProjectId}_node_${idx}_${suffix}`);
    }
  });

  const remappedModules: Record<string, any[]> = {};
  for (const [key, records] of Object.entries(bundle.moduleRecords || {})) {
    if (!Array.isArray(records) || records.length === 0) continue;
    remappedModules[key] = records.map((rec: any, idx: number) => {
      const copy = JSON.parse(JSON.stringify(rec));
      if (copy && typeof copy === 'object') {
        if ('projectId' in copy || (!('contractId' in copy) && !('project_id' in copy))) {
          copy.projectId = newProjectId;
        }
        if ('contractId' in copy) copy.contractId = newProjectId;
        if ('project_id' in copy) copy.project_id = newProjectId;

        if (key === 'hamyar_cbs_nodes') {
          if (copy.id && cbsNodeIdMap.has(String(copy.id))) {
            copy.id = cbsNodeIdMap.get(String(copy.id));
          }
          if (copy.parentId && cbsNodeIdMap.has(String(copy.parentId))) {
            copy.parentId = cbsNodeIdMap.get(String(copy.parentId));
          }
        } else if (key === 'hamyar_cbs_statements') {
          if (copy.id) copy.id = `${newProjectId}_cbsstmt_${idx}_${suffix}`;
          if (Array.isArray(copy.values)) {
            copy.values = copy.values.map((v: any) => ({
              ...v,
              cbsId: v?.cbsId && cbsNodeIdMap.has(String(v.cbsId)) ? cbsNodeIdMap.get(String(v.cbsId)) : v?.cbsId,
            }));
          }
        } else if (
          key === 'hamyar_contract_change_requests' ||
          key === 'hamyar_contract_change_audits'
        ) {
          if (copy.id) copy.id = `${newProjectId}_gov_${idx}_${suffix}`;
          copy.projectId = newProjectId;
          if ('contractNumber' in copy) copy.contractNumber = clonedProject.contractNumber;
          if ('projectTitle' in copy) copy.projectTitle = clonedProject.title;
          if (copy.proposedProject && typeof copy.proposedProject === 'object') {
            copy.proposedProject.id = newProjectId;
            copy.proposedProject.title = clonedProject.title;
            copy.proposedProject.contractNumber = clonedProject.contractNumber;
          }
        } else if (copy.id) {
          copy.id = `${newProjectId}_${idx}_${suffix}_${String(copy.id).slice(-8)}`;
        }
      }
      return copy;
    });
  }

  return {
    project: clonedProject,
    adminProject: clonedAdmin,
    planningV2Workspace: clonedV2,
    moduleRecords: remappedModules,
  };
};

export const ContractBackupService = {
  async exportSingleContractBackup(project: Project): Promise<{ fileName: string; totalRecords: number }> {
    const adminUser = assertSystemAdmin();
    const bundle = buildBundleForProject(project);
    const contracts = [bundle];
    const checksum = await computeSha256Hex(JSON.stringify(canonicalizeJson(contracts)));
    const todayShamsi = getTodayShamsi();

    const pkg: ContractBackupPackage = {
      format: 'HAMYAR_CONTRACT_BACKUP',
      schemaVersion: '1.0',
      packageType: 'SINGLE_CONTRACT',
      exportedAt: Date.now(),
      exportedShamsiDate: todayShamsi,
      exportedBy: adminUser?.fullName || adminUser?.username || 'مدیر کل سیستم',
      checksum,
      contracts,
    };

    const safeToken = sanitizeFileToken(project.contractNumber || project.title || project.id);
    const fileName = `پشتیبان_قرارداد_${safeToken}_${todayShamsi.replace(/\//g, '-')}.json`;
    triggerJsonDownload(pkg, fileName);

    const totalRecords = Object.values(bundle.moduleRecords).reduce((s, arr) => s + arr.length, 0);
    return { fileName, totalRecords };
  },

  async exportAllContractsBackup(projectList: Project[]): Promise<{ fileName: string; contractCount: number; totalRecords: number }> {
    const adminUser = assertSystemAdmin();
    if (!projectList || projectList.length === 0) {
      throw new Error('هیچ قراردادی برای پشتیبان‌گیری وجود ندارد.');
    }
    const contracts = projectList.map((p) => buildBundleForProject(p));
    const checksum = await computeSha256Hex(JSON.stringify(canonicalizeJson(contracts)));
    const todayShamsi = getTodayShamsi();

    const pkg: ContractBackupPackage = {
      format: 'HAMYAR_CONTRACT_BACKUP',
      schemaVersion: '1.0',
      packageType: 'ALL_CONTRACTS',
      exportedAt: Date.now(),
      exportedShamsiDate: todayShamsi,
      exportedBy: adminUser?.fullName || adminUser?.username || 'مدیر کل سیستم',
      checksum,
      contracts,
    };

    const fileName = `پشتیبان_کامل_قراردادها_${todayShamsi.replace(/\//g, '-')}.json`;
    triggerJsonDownload(pkg, fileName);

    const totalRecords = contracts.reduce(
      (sum, b) => sum + Object.values(b.moduleRecords).reduce((s, arr) => s + arr.length, 0),
      0
    );
    return { fileName, contractCount: contracts.length, totalRecords };
  },

  async parseAndValidateContractBackup(rawText: string): Promise<ContractBackupValidationResult> {
    try {
      assertSystemAdmin();
    } catch (err: any) {
      return { ok: false, error: err?.message || 'دسترسی غیرمجاز.' };
    }

    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return { ok: false, error: 'فایل انتخاب‌شده قالب JSON معتبر ندارد.' };
    }

    if (!parsed || parsed.format !== 'HAMYAR_CONTRACT_BACKUP' || !Array.isArray(parsed.contracts) || parsed.contracts.length === 0) {
      return {
        ok: false,
        error: 'این فایل یک بسته پشتیبان معتبر قراردادهای سامانه همیار نیست.',
      };
    }

    for (const bundle of parsed.contracts) {
      if (!bundle?.project?.id || !bundle?.project?.title) {
        return { ok: false, error: 'ساختار شناسنامه یکی از قراردادهای داخل فایل ناقص است.' };
      }
    }

    const expectedChecksum = String(parsed.checksum || '').trim();
    const actualChecksum = await computeSha256Hex(JSON.stringify(canonicalizeJson(parsed.contracts)));
    if (!expectedChecksum || expectedChecksum !== actualChecksum) {
      return {
        ok: false,
        error: 'امضای یکپارچگی (SHA-256) فایل پشتیبان تطابق ندارد. ممکن است فایل دستکاری یا ناقص دانلود شده باشد.',
      };
    }

    const existingProjects: Project[] = safeReadArray('hamyar_projects');
    const items: ContractImportPreviewItem[] = parsed.contracts.map((bundle: ContractBackupBundle) => {
      const proj = bundle.project;
      const modRecs = bundle.moduleRecords || {};
      const breakdown = MODULE_SUMMARY_GROUPS.map((grp) => ({
        id: grp.id,
        label: grp.label,
        count: grp.keys.reduce((s, k) => s + (Array.isArray(modRecs[k]) ? modRecs[k].length : 0), 0),
      })).filter((b) => b.count > 0);

      const totalModuleRecords = Object.values(modRecs).reduce(
        (s, arr) => s + (Array.isArray(arr) ? arr.length : 0),
        0
      );

      const sameId = existingProjects.find((p) => String(p.id).trim() === String(proj.id).trim());
      const sameNum = !sameId && proj.contractNumber
        ? existingProjects.find(
            (p) =>
              String(p.contractNumber || '').trim().toLowerCase() ===
              String(proj.contractNumber || '').trim().toLowerCase()
          )
        : undefined;

      return {
        projectId: proj.id,
        title: proj.title,
        contractNumber: proj.contractNumber || '—',
        contractType: proj.contractType || 'فهرست بهایی',
        totalModuleRecords,
        hasPlanningV2: Boolean(bundle.planningV2Workspace),
        breakdown,
        conflictType: sameId ? 'SAME_ID' : sameNum ? 'SAME_NUMBER' : 'NONE',
        existingTitle: sameId?.title || sameNum?.title,
      };
    });

    return {
      ok: true,
      pkg: parsed as ContractBackupPackage,
      items,
      hasAnyConflict: items.some((i) => i.conflictType !== 'NONE'),
    };
  },

  async importContractBackup(
    pkg: ContractBackupPackage,
    conflictMode: ContractConflictMode
  ): Promise<{ importedCount: number; totalModuleRecords: number; restoredProjectIds: string[] }> {
    assertSystemAdmin();

    // Re-verify checksum before mutating storage
    const actualChecksum = await computeSha256Hex(JSON.stringify(canonicalizeJson(pkg.contracts)));
    if (!pkg.checksum || pkg.checksum !== actualChecksum) {
      throw new Error('اعتبارسنجی نهایی امضای SHA-256 ناموفق بود. عملیات لغو شد.');
    }

    const existingProjects: Project[] = safeReadArray('hamyar_projects');
    const existingAdminProjects: any[] = safeReadArray('system_admin_projects');
    const affectedKeys = new Set<string>(['hamyar_projects', 'system_admin_projects']);
    const restoredProjectIds: string[] = [];
    let totalModuleRecords = 0;

    let nextProjects = [...existingProjects];
    let nextAdminProjects = [...existingAdminProjects];

    for (const bundle of pkg.contracts) {
      const origId = String(bundle.project.id).trim();
      const origNum = String(bundle.project.contractNumber || '').trim().toLowerCase();

      const sameIdExisting = nextProjects.find((p) => String(p.id).trim() === origId);
      const sameNumExisting = origNum
        ? nextProjects.find((p) => String(p.contractNumber || '').trim().toLowerCase() === origNum)
        : undefined;
      const hasConflict = Boolean(sameIdExisting || sameNumExisting);

      if (hasConflict && conflictMode === 'CLONE_NEW') {
        const newId = `prj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const remapped = remapClonedProjectRecords(
          bundle,
          newId,
          Boolean(sameNumExisting),
          nextProjects.some((p) => p.title === bundle.project.title)
        );
        nextProjects = [remapped.project, ...nextProjects];

        if (remapped.adminProject) {
          nextAdminProjects = [remapped.adminProject, ...nextAdminProjects];
        } else {
          nextAdminProjects = [
            {
              id: remapped.project.id,
              title: remapped.project.title,
              contractNumber: remapped.project.contractNumber,
              status: remapped.project.status,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            },
            ...nextAdminProjects,
          ];
        }

        if (remapped.planningV2Workspace) {
          const v2Key = `hamyar_planning_v2_${newId}`;
          localStorage.setItem(v2Key, JSON.stringify(remapped.planningV2Workspace));
          affectedKeys.add(v2Key);
        }

        for (const [key, records] of Object.entries(remapped.moduleRecords)) {
          if (!CONTRACT_SCOPED_STORAGE_KEYS.includes(key) || !Array.isArray(records) || records.length === 0) continue;
          const currentArr = safeReadArray(key);
          safeWriteArray(key, [...currentArr, ...records]);
          affectedKeys.add(key);
          totalModuleRecords += records.length;
        }

        restoredProjectIds.push(newId);
      } else {
        // OVERWRITE existing project with same ID (or insert fresh if no conflict)
        const targetId = sameIdExisting ? origId : sameNumExisting ? String(sameNumExisting.id).trim() : origId;
        const projToWrite: Project = {
          ...JSON.parse(JSON.stringify(bundle.project)),
          id: targetId,
          updatedAt: Date.now(),
        };

        nextProjects = [
          projToWrite,
          ...nextProjects.filter((p) => String(p.id).trim() !== targetId),
        ];

        const adminRec = bundle.adminProject
          ? { ...JSON.parse(JSON.stringify(bundle.adminProject)), id: targetId, updatedAt: Date.now() }
          : {
              id: targetId,
              title: projToWrite.title,
              contractNumber: projToWrite.contractNumber,
              status: projToWrite.status,
              updatedAt: Date.now(),
            };
        nextAdminProjects = [
          adminRec,
          ...nextAdminProjects.filter((ap: any) => String(ap?.id || '').trim() !== targetId),
        ];

        const v2Key = `hamyar_planning_v2_${targetId}`;
        if (bundle.planningV2Workspace) {
          const v2Copy = JSON.parse(JSON.stringify(bundle.planningV2Workspace));
          if (v2Copy && typeof v2Copy === 'object' && 'projectId' in v2Copy) {
            v2Copy.projectId = targetId;
          }
          localStorage.setItem(v2Key, JSON.stringify(v2Copy));
          affectedKeys.add(v2Key);
        } else if (hasConflict) {
          localStorage.removeItem(v2Key);
          affectedKeys.add(v2Key);
        }

        // Purge old module records for targetId across all scoped keys, then insert backed-up ones
        for (const key of CONTRACT_SCOPED_STORAGE_KEYS) {
          const currentArr = safeReadArray(key);
          const incomingRaw = bundle.moduleRecords?.[key];
          const incoming = Array.isArray(incomingRaw)
            ? incomingRaw.map((rec) => {
                if (targetId === origId) return rec;
                const copy = JSON.parse(JSON.stringify(rec));
                if (copy && typeof copy === 'object') {
                  if ('projectId' in copy) copy.projectId = targetId;
                  if ('contractId' in copy) copy.contractId = targetId;
                  if ('project_id' in copy) copy.project_id = targetId;
                }
                return copy;
              })
            : [];

          const filteredExisting = currentArr.filter((item) => extractRecordProjectId(item) !== targetId);
          if (filteredExisting.length !== currentArr.length || incoming.length > 0) {
            safeWriteArray(key, [...filteredExisting, ...incoming]);
            affectedKeys.add(key);
            totalModuleRecords += incoming.length;
          }
        }

        restoredProjectIds.push(targetId);
      }
    }

    safeWriteArray('hamyar_projects', nextProjects);
    safeWriteArray('system_admin_projects', nextAdminProjects);

    const affectedList = Array.from(affectedKeys);
    try {
      GlobalCacheService.invalidateKeys(affectedList);
      DatabaseBackupService.triggerDebouncedSync(50);
      void DatabaseBackupService.flushPendingSync(affectedList);
    } catch {}

    if (typeof window !== 'undefined') {
      REFRESH_EVENTS.forEach((ev) => {
        try {
          window.dispatchEvent(new Event(ev));
        } catch {}
      });
    }

    return {
      importedCount: restoredProjectIds.length,
      totalModuleRecords,
      restoredProjectIds,
    };
  },
};
