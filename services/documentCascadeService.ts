import { SystemUser } from '../systemAdminTypes';
import { SystemAdminService } from './systemAdminService';
import { NotificationService } from './notificationService';
import { GlobalCacheService } from './globalCacheService';
import { DatabaseBackupService } from './databaseBackupService';
import { PlanningV2Store } from '../src/planning/v2/planningStore';
import { getTodayShamsi, addDaysToShamsiDate } from '../utils/dateUtils';
import {
  isVariationOrderApproved,
  resolveContractItemMultipliers,
} from './financialCalculationEngine';
import { normalizeEstimateCode } from './contractEstimateService';

export interface AfterDocumentDeletedParams {
  projectId?: string;
  recordId: string;
  relatedIds?: string[];
  affectedKeys?: string[];
  eventsToDispatch?: string[];
  resyncPlanning?: boolean;
  forceContractWbs?: boolean;
}

const ALL_PROJECT_SCOPED_STORAGE_KEYS = [
  'hamyar_cbs_contracts',
  'hamyar_cbs_nodes',
  'hamyar_cbs_revisions',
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
  'hamyar_finance_bonds',
  'hamyar_finance_tax_records',
  'hamyar_finance_journals',
  'hamyar_finance_expenses',
  'system_admin_access',
  'hamyar_contract_change_requests',
  'hamyar_contract_change_audits',
];

const ALL_CASCADE_REFRESH_EVENTS = [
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
  'finance-accounting-updated',
  'dashboard-refresh',
  'storage',
];

const safeParseArray = (key: string): any[] => {
  try {
    if (typeof localStorage === 'undefined') return [];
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
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(data));
  } catch (err) {
    console.warn(`[DocumentCascadeService] Failed to write key ${key}:`, err);
  }
};

export class DocumentCascadeService {
  static isSystemAdminUser(user?: SystemUser | null): boolean {
    if (user?.role === 'SYSTEM_ADMIN') return true;
    try {
      const effective = user || SystemAdminService.getCurrentUser();
      if (!effective) return false;
      return (
        effective.role === 'SYSTEM_ADMIN' ||
        (typeof localStorage !== 'undefined' &&
          localStorage.getItem('user_role') === 'SYSTEM_ADMIN') ||
        effective.username === 'admin'
      );
    } catch {
      return false;
    }
  }

  /**
   * Standard cross-module cleanup & recalculation pipeline after deleting any document.
   */
  static afterDocumentDeleted(params: AfterDocumentDeletedParams): void {
    const {
      projectId,
      recordId,
      relatedIds = [],
      affectedKeys = [],
      eventsToDispatch = [],
      resyncPlanning = false,
      forceContractWbs = false,
    } = params;

    try {
      if (recordId) {
        NotificationService.deleteNotificationsByRecordId(recordId, relatedIds);
      }
    } catch (err) {
      console.warn('[DocumentCascadeService] Notification cleanup error:', err);
    }

    // Clean up or prune any auto-generated DCC Transmittals referencing the deleted document ID or documentNumber
    let transmittalsModified = false;
    try {
      const candidateTokens = new Set<string>(
        [recordId, ...(relatedIds || [])]
          .map((x) => String(x || '').trim())
          .filter(Boolean),
      );
      if (candidateTokens.size > 0) {
        const candidateUpper = new Set<string>(
          Array.from(candidateTokens).map((x) => x.toUpperCase()),
        );
        const strippedTokens = new Set<string>(
          Array.from(candidateTokens).map((x) =>
            x.replace(
              /^(min_|minute_|cbs_|stmt_|var_|ep_|est_|rfi_|ncr_|lab_|chk_|ptw_|inc_|env_|hse_rep_|hse_plan_|hse_ncr_|hse_cert_|dc_|lc_|pr_|snp_|daily_|let_|mtg_|dwg_|adj_|mrs_|miv_|mrv_|subc_|replan_)/,
              '',
            ),
          ),
        );

        const trnList = safeParseArray('hamyar_dcc_transmittals');
        if (trnList.length > 0) {
          const nextTrnList: any[] = [];
          for (const tr of trnList) {
            if (!tr || typeof tr !== 'object') continue;
            if (projectId && tr.projectId && String(tr.projectId) !== String(projectId)) {
              nextTrnList.push(tr);
              continue;
            }
            const docIds: string[] = Array.isArray(tr.documentIds) ? tr.documentIds.map(String) : [];
            const docNums: string[] = Array.isArray(tr.documentNumbers) ? tr.documentNumbers.map(String) : [];

            const nextIds = docIds.filter(
              (id) => !candidateTokens.has(id) && !strippedTokens.has(id),
            );
            const nextNums = docNums.filter(
              (num) => !candidateUpper.has(String(num || '').trim().toUpperCase()),
            );

            const idRemoved = nextIds.length !== docIds.length;
            const numRemoved = nextNums.length !== docNums.length;

            if (idRemoved || numRemoved) {
              transmittalsModified = true;
              // If the transmittal had only this document, remove the orphaned transmittal completely
              if (
                (docIds.length > 0 && nextIds.length === 0) ||
                (docIds.length === 0 && docNums.length > 0 && nextNums.length === 0)
              ) {
                continue;
              }
              nextTrnList.push({
                ...tr,
                documentIds: nextIds,
                documentNumbers: nextNums,
              });
            } else {
              nextTrnList.push(tr);
            }
          }
          if (transmittalsModified) {
            safeWriteArray('hamyar_dcc_transmittals', nextTrnList);
          }
        }
      }
    } catch (err) {
      console.warn('[DocumentCascadeService] Transmittal cleanup error:', err);
    }

    const keysToInvalidate = Array.from(
      new Set(
        [
          'hamyar_notifications',
          ...(transmittalsModified ? ['hamyar_dcc_transmittals'] : []),
          ...(affectedKeys || []),
        ].filter(Boolean),
      ),
    );

    try {
      if (keysToInvalidate.length > 0) {
        GlobalCacheService.invalidateKeys(keysToInvalidate);
      }
    } catch {}

    if (resyncPlanning && projectId) {
      try {
        PlanningV2Store.syncProjectWithContractAndExecution(
          String(projectId),
          getTodayShamsi(),
          undefined,
          forceContractWbs ? { forceContractWbs: true } : undefined,
        );
      } catch (err) {
        console.warn('[DocumentCascadeService] Planning V2 resync failed:', err);
      }
    }

    try {
      if (keysToInvalidate.length > 0) {
        DatabaseBackupService.triggerDebouncedSync(60);
        void DatabaseBackupService.flushPendingSync(keysToInvalidate);
      }
    } catch {}

    if (typeof window !== 'undefined') {
      const evNames = Array.from(
        new Set([
          ...(eventsToDispatch || []),
          'dcc-documents-updated',
          'dashboard-refresh',
          'storage',
        ]),
      );
      evNames.forEach((ev) => {
        try {
          if (
            projectId &&
            (ev === 'projects-updated' ||
              ev === 'cbs-contracts-updated' ||
              ev === 'cbs-nodes-updated' ||
              ev === 'cbs-statements-updated' ||
              ev === 'wbs-updated')
          ) {
            window.dispatchEvent(new CustomEvent(ev, { detail: { projectId: String(projectId) } }));
          } else {
            window.dispatchEvent(new Event(ev));
          }
        } catch {}
      });
    }
  }

  /**
   * Cascade cleanup when deleting an entire project/contract from Contracts/Projects module.
   */
  static deleteProjectCascade(projectId: string): void {
    const targetId = String(projectId || '').trim();
    if (!targetId) return;

    const affectedKeys: string[] = ['hamyar_projects', 'system_admin_projects'];

    // 1. Remove from hamyar_projects & system_admin_projects
    ['hamyar_projects', 'system_admin_projects'].forEach((projKey) => {
      const list = safeParseArray(projKey);
      if (list.length > 0) {
        const next = list.filter((p: any) => String(p?.id || '').trim() !== targetId);
        if (next.length !== list.length) {
          safeWriteArray(projKey, next);
        }
      }
    });

    // 2. Purge project-scoped records from all module storage keys
    ALL_PROJECT_SCOPED_STORAGE_KEYS.forEach((key) => {
      const list = safeParseArray(key);
      if (list.length === 0) return;
      const next = list.filter((item: any) => String(item?.projectId || '').trim() !== targetId);
      if (next.length !== list.length) {
        safeWriteArray(key, next);
        affectedKeys.push(key);
      }
    });

    // 3. Remove Planning V2 project workspace
    const v2Key = `hamyar_planning_v2_${targetId}`;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(v2Key);
      }
      affectedKeys.push(v2Key);
    } catch {}

    // 4. Clean selected project pointer if pointing to deleted project
    try {
      if (
        typeof localStorage !== 'undefined' &&
        String(localStorage.getItem('hamyar_selected_project_id') || '').trim() === targetId
      ) {
        const remainingProjects = safeParseArray('hamyar_projects');
        if (remainingProjects.length > 0 && remainingProjects[0]?.id) {
          localStorage.setItem('hamyar_selected_project_id', String(remainingProjects[0].id));
        } else {
          localStorage.removeItem('hamyar_selected_project_id');
        }
      }
    } catch {}

    // 5. Tombstone all project notifications
    try {
      NotificationService.deleteNotificationsByProjectId(targetId);
      affectedKeys.push('hamyar_notifications');
    } catch {}

    // 6. Invalidate GlobalCacheService & flush pending DB sync
    try {
      GlobalCacheService.invalidateKeys(affectedKeys);
      DatabaseBackupService.triggerDebouncedSync(50);
      void DatabaseBackupService.flushPendingSync(affectedKeys);
    } catch {}

    // 7. Broadcast refresh across every module and Dashboard
    if (typeof window !== 'undefined') {
      ALL_CASCADE_REFRESH_EVENTS.forEach((ev) => {
        try {
          window.dispatchEvent(new Event(ev));
        } catch {}
      });
    }
  }

  /**
   * When a QC Lab Test is deleted:
   * - Resets linked MRS items' qcStatus to PENDING_LAB & clears testSheetNo (unless another Lab Test still covers that MRS item)
   * - Unlinks sourceLabTestNumber on any QC NCRs if force-deleted by SYSTEM_ADMIN
   */
  static cascadeOnQcLabTestDeleted(projectId: string, labTest: any): void {
    if (!labTest) return;
    const pId = String(projectId || labTest.projectId || '').trim();
    const testNum = String(labTest.testNumber || '').trim();
    const mrsSerial = String(labTest.linkedMrsSerial || '').trim();
    const mrsItemId = String(labTest.linkedMrsItemId || '').trim();
    const affectedKeys = ['hamyar_qc_lab_tests'];
    const eventsToDispatch = ['qc-updated'];

    // Check remaining lab tests to see if MRS item should revert to PENDING_LAB
    if (mrsSerial) {
      const remainingLabs = safeParseArray('hamyar_qc_lab_tests').filter(
        (l: any) =>
          String(l?.id || '') !== String(labTest.id || '') &&
          String(l?.projectId || '') === pId &&
          String(l?.linkedMrsSerial || '').trim() === mrsSerial &&
          (!mrsItemId || !l?.linkedMrsItemId || String(l.linkedMrsItemId) === mrsItemId),
      );
      if (remainingLabs.length === 0) {
        const mrsList = safeParseArray('hamyar_mrs');
        let changed = false;
        const nextMrs = mrsList.map((mrs: any) => {
          if (String(mrs?.projectId || '') !== pId || String(mrs?.serialNumber || '').trim() !== mrsSerial) {
            return mrs;
          }
          const nextItems = (Array.isArray(mrs.items) ? mrs.items : []).map((it: any) => {
            const matchById = mrsItemId && mrsItemId !== '__ALL__' ? String(it.id) === mrsItemId : true;
            const matchBySheet = !testNum || !it.testSheetNo || String(it.testSheetNo).trim() === testNum;
            if (matchById && matchBySheet) {
              changed = true;
              return {
                ...it,
                qcStatus: 'PENDING_LAB',
                testSheetNo: undefined,
              };
            }
            return it;
          });
          return { ...mrs, items: nextItems };
        });
        if (changed) {
          safeWriteArray('hamyar_mrs', nextMrs);
          affectedKeys.push('hamyar_mrs');
          eventsToDispatch.push('mrs-updated', 'materials-updated', 'hamyar-materials-extra-updated');
        }
      }
    }

    // Unlink any NCRs that referenced this deleted Lab Test number
    if (testNum) {
      const ncrs = safeParseArray('hamyar_qc_ncrs');
      let ncrChanged = false;
      const nextNcrs = ncrs.map((n: any) => {
        if (
          String(n?.projectId || '') === pId &&
          String(n?.sourceLabTestNumber || '').trim().toLowerCase() === testNum.toLowerCase()
        ) {
          ncrChanged = true;
          return { ...n, sourceLabTestNumber: undefined };
        }
        return n;
      });
      if (ncrChanged) {
        safeWriteArray('hamyar_qc_ncrs', nextNcrs);
        affectedKeys.push('hamyar_qc_ncrs');
      }
    }

    this.afterDocumentDeleted({
      projectId: pId,
      recordId: String(labTest.id || ''),
      relatedIds: testNum ? [testNum] : [],
      affectedKeys,
      eventsToDispatch,
      resyncPlanning: false,
    });
  }

  /**
   * When a QC RFI is deleted (e.g. forced delete by SYSTEM_ADMIN):
   * - Unlinks sourceRfiNumber on NCRs & linkedRfiNumber on Lab Tests so they are not orphaned
   */
  static cascadeOnQcRfiDeleted(projectId: string, rfi: any): void {
    if (!rfi) return;
    const pId = String(projectId || rfi.projectId || '').trim();
    const rfiNum = String(rfi.rfiNumber || '').trim();
    const affectedKeys = ['hamyar_qc_inspections'];

    if (rfiNum) {
      const ncrs = safeParseArray('hamyar_qc_ncrs');
      let ncrChanged = false;
      const nextNcrs = ncrs.map((n: any) => {
        if (
          String(n?.projectId || '') === pId &&
          String(n?.sourceRfiNumber || '').trim().toLowerCase() === rfiNum.toLowerCase()
        ) {
          ncrChanged = true;
          return { ...n, sourceRfiNumber: undefined };
        }
        return n;
      });
      if (ncrChanged) {
        safeWriteArray('hamyar_qc_ncrs', nextNcrs);
        affectedKeys.push('hamyar_qc_ncrs');
      }

      const labs = safeParseArray('hamyar_qc_lab_tests');
      let labChanged = false;
      const nextLabs = labs.map((l: any) => {
        if (
          String(l?.projectId || '') === pId &&
          String(l?.linkedRfiNumber || '').trim().toLowerCase() === rfiNum.toLowerCase()
        ) {
          labChanged = true;
          return { ...l, linkedRfiNumber: undefined };
        }
        return l;
      });
      if (labChanged) {
        safeWriteArray('hamyar_qc_lab_tests', nextLabs);
        affectedKeys.push('hamyar_qc_lab_tests');
      }
    }

    this.afterDocumentDeleted({
      projectId: pId,
      recordId: String(rfi.id || ''),
      relatedIds: rfiNum ? [rfiNum] : [],
      affectedKeys,
      eventsToDispatch: ['qc-updated'],
      resyncPlanning: false,
    });
  }

  /**
   * When an HSE Incident is deleted:
   * - Removes any auto-generated Stop Work Order NCR (`SWO-${incident.incidentNumber}`) from hamyar_hse_ncrs
   * - Resyncs Planning blockers & broadcasts cross-module refresh events
   */
  static cascadeOnHseIncidentDeleted(projectId: string, incident: any): void {
    if (!incident) return;
    const pId = String(projectId || incident.projectId || '').trim();
    const incNum = String(incident.incidentNumber || '').trim();
    const swoRef = incNum ? `SWO-${incNum}` : '';
    const relatedIds: string[] = incNum ? [incNum] : [];
    const affectedKeys = ['hamyar_hse_incidents'];

    if (swoRef) {
      const hseNcrs = safeParseArray('hamyar_hse_ncrs');
      const deletedSwoIds: string[] = [];
      const nextNcrs = hseNcrs.filter((n: any) => {
        const match = String(n?.projectId || '') === pId && String(n?.ncrNumber || '').trim() === swoRef;
        if (match && n?.id) deletedSwoIds.push(String(n.id));
        return !match;
      });
      if (deletedSwoIds.length > 0) {
        safeWriteArray('hamyar_hse_ncrs', nextNcrs);
        affectedKeys.push('hamyar_hse_ncrs');
        relatedIds.push(...deletedSwoIds, swoRef);
      }
    }

    this.afterDocumentDeleted({
      projectId: pId,
      recordId: String(incident.id || ''),
      relatedIds,
      affectedKeys,
      eventsToDispatch: [
        'hse-records-updated',
        'planning-updated',
        'wbs-updated',
        'daily-reports-updated',
        'statements-updated',
      ],
      resyncPlanning: true,
    });
  }

  /**
   * When an HSE Safe Work Permit is deleted:
   * - Unlinks linkedHsePermitId / linkedHsePermitNumber on Engineering Permits (`hamyar_permits`)
   * - Updates Planning WBS permit counts & Dashboard
   */
  static cascadeOnHsePermitDeleted(projectId: string, permit: any): void {
    if (!permit) return;
    const pId = String(projectId || permit.projectId || '').trim();
    const permitId = String(permit.id || '').trim();
    const permitNum = String(permit.permitNumber || '').trim();
    const affectedKeys = ['hamyar_hse_work_permits'];
    const eventsToDispatch = ['hse-records-updated', 'permits-updated', 'planning-updated', 'wbs-updated'];

    const engPermits = safeParseArray('hamyar_permits');
    let engChanged = false;
    const nextEng = engPermits.map((ep: any) => {
      if (
        String(ep?.projectId || '') === pId &&
        ((permitId && String(ep?.linkedHsePermitId || '').trim() === permitId) ||
          (permitNum && String(ep?.linkedHsePermitNumber || '').trim() === permitNum))
      ) {
        engChanged = true;
        return {
          ...ep,
          linkedHsePermitId: undefined,
          linkedHsePermitNumber: undefined,
        };
      }
      return ep;
    });
    if (engChanged) {
      safeWriteArray('hamyar_permits', nextEng);
      affectedKeys.push('hamyar_permits');
    }

    this.afterDocumentDeleted({
      projectId: pId,
      recordId: permitId,
      relatedIds: permitNum ? [permitNum] : [],
      affectedKeys,
      eventsToDispatch,
      resyncPlanning: true,
    });
  }

  /**
   * When an HSE Article 21 NCR / Stop Work Order is deleted:
   * - Re-evaluates Planning V2 WBS gates, Delay/EOT candidates, Statements deductions & Dashboard
   */
  static cascadeOnHseNcrDeleted(projectId: string, ncr: any): void {
    if (!ncr) return;
    const pId = String(projectId || ncr.projectId || '').trim();
    const ncrNum = String(ncr.ncrNumber || '').trim();
    this.afterDocumentDeleted({
      projectId: pId,
      recordId: String(ncr.id || ''),
      relatedIds: ncrNum ? [ncrNum] : [],
      affectedKeys: ['hamyar_hse_ncrs'],
      eventsToDispatch: ['hse-records-updated', 'planning-updated', 'wbs-updated', 'statements-updated'],
      resyncPlanning: true,
    });
  }

  /**
   * When an HSE Certificate (Article 92 / Equipment) is deleted:
   * - Removes any synchronized certificate entry inside HR Personnel (`hamyar_hr_personnel`)
   */
  static cascadeOnHseCertificateDeleted(projectId: string, cert: any): void {
    if (!cert) return;
    const pId = String(projectId || cert.projectId || '').trim();
    const certId = String(cert.id || '').trim();
    const certNum = String(cert.certNumber || '').trim();
    const affectedKeys = ['hamyar_hse_certificates'];
    const eventsToDispatch = ['hse-records-updated'];

    const personnelList = safeParseArray('hamyar_hr_personnel');
    let hrChanged = false;
    const nextPersonnel = personnelList.map((person: any) => {
      if (!Array.isArray(person?.certificates)) return person;
      const filteredCerts = person.certificates.filter(
        (c: any) =>
          String(c?.sourceHseCertId || '') !== certId &&
          String(c?.id || '') !== `hse-cert-${certId}`
      );
      if (filteredCerts.length !== person.certificates.length) {
        hrChanged = true;
        return { ...person, certificates: filteredCerts };
      }
      return person;
    });
    if (hrChanged) {
      safeWriteArray('hamyar_hr_personnel', nextPersonnel);
      affectedKeys.push('hamyar_hr_personnel');
      eventsToDispatch.push('hr-updated', 'hr-personnel-updated');
    }

    this.afterDocumentDeleted({
      projectId: pId,
      recordId: certId,
      relatedIds: certNum ? [certNum] : [],
      affectedKeys,
      eventsToDispatch,
      resyncPlanning: false,
    });
  }

  /**
   * When an MRS receipt is deleted:
   * - Clears dangling linkedMrsSerial/linkedMrsItemId references on QC lab tests
   */
  static cascadeOnMrsDeleted(projectId: string, mrs: any): void {
    if (!mrs) return;
    const pId = String(projectId || mrs.projectId || '').trim();
    const serial = String(mrs.serialNumber || '').trim();
    const affectedKeys = ['hamyar_mrs'];
    const eventsToDispatch = ['mrs-updated', 'materials-updated', 'hamyar-materials-extra-updated'];

    if (serial) {
      const labs = safeParseArray('hamyar_qc_lab_tests');
      let labChanged = false;
      const nextLabs = labs.map((l: any) => {
        if (String(l?.projectId || '') === pId && String(l?.linkedMrsSerial || '').trim() === serial) {
          labChanged = true;
          return { ...l, linkedMrsSerial: undefined, linkedMrsItemId: undefined };
        }
        return l;
      });
      if (labChanged) {
        safeWriteArray('hamyar_qc_lab_tests', nextLabs);
        affectedKeys.push('hamyar_qc_lab_tests');
        eventsToDispatch.push('qc-updated');
      }
    }

    this.afterDocumentDeleted({
      projectId: pId,
      recordId: String(mrs.id || ''),
      relatedIds: serial ? [serial] : [],
      affectedKeys,
      eventsToDispatch,
      resyncPlanning: false,
    });
  }

  /**
   * When a Variation Order is deleted in Technical Office:
   * - Removes any auto-synced ContractRevision from hamyar_projects AND hamyar_cbs_contracts (matching projectId properly!)
   * - Reverts duration extension on contract currentEndDate if the removed revision carried durationDifference
   * - Force-resyncs Planning V2 WBS/BAC
   */
  static cascadeOnVariationDeleted(projectId: string, variationId: string): void {
    const pId = String(projectId || '').trim();
    const vId = String(variationId || '').trim();
    const affectedKeys = [
      'hamyar_variations',
      'hamyar_projects',
      'hamyar_cbs_contracts',
      'hamyar_cbs_nodes',
      'hamyar_cbs_revisions',
    ];

    const storedProjs = safeParseArray('hamyar_projects');
    const targetProj = storedProjs.find((p: any) => String(p?.id || '') === pId) || null;
    if (storedProjs.length > 0) {
      let projChanged = false;
      const nextProjs = storedProjs.map((p: any) => {
        if (String(p?.id || '') !== pId) return p;
        const prevRevs = Array.isArray(p.revisions) ? p.revisions : [];
        const removed = prevRevs.filter(
          (r: any) => r?.sourceVariationId === vId || r?.id === `rev_vo_${vId}`,
        );
        if (removed.length === 0) return p;
        projChanged = true;
        const nextRevs = prevRevs.filter(
          (r: any) => r?.sourceVariationId !== vId && r?.id !== `rev_vo_${vId}`,
        );
        const removedDays = removed.reduce((s: number, r: any) => s + (Number(r?.durationDifference) || 0), 0);
        const nextEnd =
          removedDays !== 0 && p.endDate ? addDaysToShamsiDate(String(p.endDate), -removedDays) : p.endDate;
        return { ...p, revisions: nextRevs, endDate: nextEnd };
      });
      if (projChanged) {
        safeWriteArray('hamyar_projects', nextProjs);
      }
    }

    // Roll back BOQ estimate items (hamyar_estimates) mutated or inserted by the deleted Variation Order
    let estimatesChanged = false;
    const storedEsts = safeParseArray('hamyar_estimates');
    if (storedEsts.length > 0) {
      const storedVars = safeParseArray('hamyar_variations');
      const remainingFrozenVos = storedVars.filter(
        (vo: any) =>
          vo &&
          String(vo.projectId || '').trim() === pId &&
          String(vo.id || '').trim() !== vId &&
          isVariationOrderApproved(vo),
      );

      const findMatchingVoItem = (vo: any, est: any) => {
        const eCode = normalizeEstimateCode(est?.code || est?.itemCode);
        if (!eCode) return undefined;
        const ePl = String(est?.priceListId || '').trim().toLowerCase();
        const voItems = Array.isArray(vo?.items) ? vo.items : [];
        if (ePl) {
          const exact = voItems.find(
            (vi: any) =>
              normalizeEstimateCode(vi?.code) === eCode &&
              String(vi?.priceListId || '').trim().toLowerCase() === ePl,
          );
          if (exact) return exact;
        }
        return voItems.find(
          (vi: any) =>
            normalizeEstimateCode(vi?.code) === eCode &&
            (!ePl ||
              !String(vi?.priceListId || '').trim() ||
              String(vi?.priceListId || '').trim().toLowerCase() === 'all' ||
              String(vi?.priceListId || '').trim().toLowerCase() === 'default'),
        );
      };

      const projCbsNodesForEst = safeParseArray('hamyar_cbs_nodes').filter(
        (n: any) => n && (!n.projectId || String(n.projectId).trim() === pId),
      );
      const nextEsts: any[] = [];
      for (const est of storedEsts) {
        if (!est || String(est.projectId || '').trim() !== pId) {
          nextEsts.push(est);
          continue;
        }
        if (String(est.addedViaVariationId || '').trim() !== vId) {
          nextEsts.push(est);
          continue;
        }

        estimatesChanged = true;
        const isPureNewRow =
          est.isContractBaseline === false && Number(est.originalContractQty || 0) === 0;

        // Check whether any remaining frozen VO still sets a quantity for this item
        let replayQty = isPureNewRow
          ? 0
          : Number(est.originalContractQty !== undefined ? est.originalContractQty : est.quantity || 0);
        let replayVoId: string | undefined = undefined;
        let replayVoNum: string | undefined = undefined;
        let replayMatched = false;

        for (const remVo of remainingFrozenVos) {
          const vi = findMatchingVoItem(remVo, est);
          if (!vi) continue;
          const origQ = Number(vi.originalQty ?? replayQty);
          const effQ = Number(vi.employerQty ?? vi.consultantQty ?? vi.contractorQty ?? origQ);
          if (isPureNewRow ? effQ > 0 : Math.abs(effQ - origQ) > 0.0001) {
            replayQty = effQ;
            replayVoId = remVo.id;
            replayVoNum = remVo.number;
            replayMatched = true;
          }
        }

        if (isPureNewRow && !replayMatched) {
          // Remove orphaned non-baseline row added solely by the deleted VO
          continue;
        }

        const itemType = est.itemType || (String(est.code || '').includes('*') ? 'STARRED' : 'NORMAL');
        const mult =
          resolveContractItemMultipliers(
            targetProj,
            String(est.code || est.itemCode || ''),
            itemType,
            est.independentCoefficient,
            {
              priceListId: est.priceListId,
              cbsNodeId: (est as any).cbsNodeId,
              cbsNodes: projCbsNodesForEst,
            },
          ).total || 1;
        const nextTotal = Math.round(replayQty * Number(est.unitPrice || 0) * mult);

        nextEsts.push({
          ...est,
          quantity: replayQty,
          total: nextTotal,
          addedViaVariationId: replayVoId,
          addedViaVariationNumber: replayVoNum,
        });
      }

      if (estimatesChanged) {
        safeWriteArray('hamyar_estimates', nextEsts);
        affectedKeys.push('hamyar_estimates');
      }
    }

    // Roll back CBS nodes (hamyar_cbs_nodes) created or mutated by the deleted Variation Order
    let cbsNodesChanged = false;
    const storedCbsNodes = safeParseArray('hamyar_cbs_nodes');
    if (storedCbsNodes.length > 0) {
      const storedVarsForCbs = safeParseArray('hamyar_variations');
      const remainingFrozenCbsVos = storedVarsForCbs.filter(
        (vo: any) =>
          vo &&
          String(vo.projectId || '').trim() === pId &&
          String(vo.id || '').trim() !== vId &&
          isVariationOrderApproved(vo),
      );
      const normCbs = (c: unknown) =>
        String(c ?? '')
          .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
          .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
          .replace(/\s+/g, '')
          .replace(/\.+$/g, '')
          .trim();

      const nextNodes: any[] = [];
      for (const node of storedCbsNodes) {
        if (!node || String(node.projectId || '').trim() !== pId) {
          nextNodes.push(node);
          continue;
        }
        const addedByThis = String(node.addedViaVariationId || '').trim() === vId;
        const lastByThis = String(node.lastVariationId || '').trim() === vId;
        if (!addedByThis && !lastByThis) {
          nextNodes.push(node);
          continue;
        }

        const nCode = normCbs(node.code);
        const replayMatch = remainingFrozenCbsVos
          .map((vo: any) => {
            const vi = (Array.isArray(vo.items) ? vo.items : []).find(
              (item: any) => normCbs(item?.code) === nCode,
            );
            return vi ? { vo, vi } : null;
          })
          .filter(Boolean) as Array<{ vo: any; vi: any }>;

        if (addedByThis && node.isContractBaseline === false && replayMatch.length === 0) {
          cbsNodesChanged = true;
          continue;
        }

        cbsNodesChanged = true;
        if (replayMatch.length > 0) {
          const latest = replayMatch[replayMatch.length - 1];
          const vi = latest.vi;
          const up = Number(vi.unitPrice ?? node.unitPrice ?? 0);
          const q = Number(vi.employerQty ?? vi.consultantQty ?? vi.contractorQty ?? node.quantity ?? 1);
          const isLump = Boolean(vi.isLumpSumRow) || up <= 0;
          const explicitAmt = vi.employerAmount ?? vi.consultantAmount ?? vi.contractorAmount;
          const budget =
            isLump && explicitAmt !== undefined
              ? Math.max(0, Math.round(Number(explicitAmt)))
              : up > 0
                ? Math.max(0, Math.round(up * q))
                : Math.max(0, Math.round(Number(explicitAmt ?? node.budget ?? 0)));
          nextNodes.push({
            ...node,
            title: vi.description || node.title,
            description: vi.description || node.description,
            unit: vi.unit || node.unit,
            quantity: isLump ? (q > 0 ? q : 1) : q,
            unitPrice: isLump ? budget : up,
            budget,
            addedViaVariationId: addedByThis ? latest.vo.id : node.addedViaVariationId,
            lastVariationId: latest.vo.id,
          });
        } else if (node.preVariationSnapshot && typeof node.preVariationSnapshot === 'object') {
          const snap = node.preVariationSnapshot;
          const restored: any = {
            ...node,
            title: snap.title ?? node.title,
            description: snap.description ?? node.description,
            unit: snap.unit ?? node.unit,
            quantity: snap.quantity ?? node.quantity,
            unitPrice: snap.unitPrice ?? node.unitPrice,
            budget: snap.budget ?? node.budget,
            weightPercent: snap.weightPercent ?? node.weightPercent,
          };
          delete restored.lastVariationId;
          delete restored.preVariationSnapshot;
          nextNodes.push(restored);
        } else {
          const cleaned: any = { ...node };
          if (lastByThis) delete cleaned.lastVariationId;
          nextNodes.push(cleaned);
        }
      }

      if (cbsNodesChanged) {
        // Recompute leaf weights (100.00%) and roll up parent budgets bottom-up (parents with 0 children sum become 0!)
        const projNodes = nextNodes.filter((n: any) => String(n?.projectId || '').trim() === pId);
        const childrenByParent = new Map<string, any[]>();
        for (const n of projNodes) {
          if (n.parentId) {
            const pk = String(n.parentId);
            if (!childrenByParent.has(pk)) childrenByParent.set(pk, []);
            childrenByParent.get(pk)!.push(n);
          }
        }
        const leaves = projNodes.filter((n) => !(childrenByParent.get(String(n.id))?.length));
        const totalLeafBudget = leaves.reduce((s, n) => s + Math.max(0, Number(n.budget || 0)), 0);
        if (totalLeafBudget > 0) {
          let sumW = 0;
          let largest = leaves[0];
          for (const lf of leaves) {
            const b = Math.max(0, Number(lf.budget || 0));
            const w = Number(((b / totalLeafBudget) * 100).toFixed(2));
            lf.weightPercent = w;
            sumW += w;
            if (b > Math.max(0, Number(largest?.budget || 0))) largest = lf;
          }
          const diff = Number((100 - sumW).toFixed(2));
          if (largest && Math.abs(diff) > 0 && Math.abs(diff) <= 5) {
            largest.weightPercent = Number(Math.max(0, largest.weightPercent + diff).toFixed(2));
          }
        }
        for (let pass = 0; pass < 8; pass++) {
          for (const n of projNodes) {
            const kids = childrenByParent.get(String(n.id));
            if (!kids || kids.length === 0) continue;
            n.budget = Math.round(kids.reduce((s, k) => s + Math.max(0, Number(k.budget || 0)), 0));
            n.weightPercent = Number(kids.reduce((s, k) => s + Number(k.weightPercent || 0), 0).toFixed(2));
          }
        }
        safeWriteArray('hamyar_cbs_nodes', nextNodes);
      }
    }

    // Roll back CBS revisions history (hamyar_cbs_revisions) created by the deleted Variation Order
    const storedCbsRevs = safeParseArray('hamyar_cbs_revisions');
    if (storedCbsRevs.length > 0) {
      const nextCbsRevs = storedCbsRevs.filter(
        (r: any) => !(String(r?.projectId || '').trim() === pId && String(r?.sourceVariationId || '').trim() === vId),
      );
      if (nextCbsRevs.length !== storedCbsRevs.length) {
        safeWriteArray('hamyar_cbs_revisions', nextCbsRevs);
      }
    }

    const storedCbs = safeParseArray('hamyar_cbs_contracts');
    if (storedCbs.length > 0) {
      let cbsChanged = false;
      const nextCbs = storedCbs.map((c: any) => {
        if (String(c?.projectId || '') !== pId && String(c?.id || '') !== pId) return c;
        const prevRevs = Array.isArray(c.revisions) ? c.revisions : [];
        const removed = prevRevs.filter(
          (r: any) => r?.sourceVariationId === vId || r?.id === `rev_vo_${vId}`,
        );
        if (removed.length === 0) return c;
        cbsChanged = true;
        const nextRevs = prevRevs.filter(
          (r: any) => r?.sourceVariationId !== vId && r?.id !== `rev_vo_${vId}`,
        );
        const removedDays = removed.reduce((s: number, r: any) => s + (Number(r?.durationDifference) || 0), 0);
        const nextEnd =
          removedDays !== 0 && c.currentEndDate
            ? addDaysToShamsiDate(String(c.currentEndDate), -removedDays)
            : c.currentEndDate;
        const approvedDeltaSum = nextRevs.reduce((s: number, r: any) => {
          if (r && String(r.status || 'APPROVED').toUpperCase() === 'APPROVED') {
            return s + (Number(r.amountDifference) || 0);
          }
          return s;
        }, 0);
        const baseInitial = Number(c.initialAmount ?? targetProj?.initialBudget ?? 0);
        const nextCurrentAmount = Math.max(0, Math.round(baseInitial + approvedDeltaSum));
        return { ...c, revisions: nextRevs, currentEndDate: nextEnd, currentAmount: nextCurrentAmount };
      });
      if (cbsChanged) {
        safeWriteArray('hamyar_cbs_contracts', nextCbs);
      }
    }

    this.afterDocumentDeleted({
      projectId: pId,
      recordId: vId,
      relatedIds: [`rev_vo_${vId}`],
      affectedKeys,
      eventsToDispatch: [
        'variations-updated',
        ...(estimatesChanged ? ['estimates-updated'] : []),
        ...(cbsNodesChanged ? ['cbs-nodes-updated'] : []),
        'projects-updated',
        'cbs-contracts-updated',
        'wbs-updated',
      ],
      resyncPlanning: true,
      forceContractWbs: true,
    });
  }

  /**
   * When an Engineering Drawing / Submittal (`hamyar_drawings` / `hamyar_dcc_custom_docs`) is deleted:
   * - Cleans up dangling drawing/document links in Technical Office Work Permits & QC RFI inspections
   * - Dispatches drawings-updated and dcc-documents-updated
   */
  static cascadeOnDrawingDeleted(projectId: string, drawing: any): void {
    if (!drawing) return;
    const pId = String(projectId || drawing.projectId || '').trim();
    const dId = String(drawing.id || '').trim();
    const dNum = String(drawing.drawingNumber || drawing.documentNumber || '').trim();
    const affectedKeys: string[] = ['hamyar_drawings', 'hamyar_dcc_custom_docs'];
    const eventsToDispatch: string[] = ['drawings-updated', 'dcc-documents-updated'];

    // Unlink from Technical Office Work Permits
    const permits = safeParseArray('hamyar_permits');
    let permitsChanged = false;
    const nextPermits = permits.map((p: any) => {
      if (
        String(p?.projectId || '') === pId &&
        ((dId && String(p?.linkedDrawingId || '') === dId) ||
          (dNum && String(p?.linkedDrawingNumber || '') === dNum))
      ) {
        permitsChanged = true;
        return { ...p, linkedDrawingId: undefined, linkedDrawingNumber: undefined };
      }
      return p;
    });
    if (permitsChanged) {
      safeWriteArray('hamyar_permits', nextPermits);
      affectedKeys.push('hamyar_permits');
      eventsToDispatch.push('permits-updated');
    }

    // Unlink from QC RFIs
    const rfis = safeParseArray('hamyar_qc_inspections');
    let rfisChanged = false;
    const nextRfis = rfis.map((r: any) => {
      if (
        String(r?.projectId || '') === pId &&
        ((dId && String(r?.linkedDrawingId || '') === dId) ||
          (dNum && String(r?.drawingRef || r?.drawingNumber || '') === dNum))
      ) {
        rfisChanged = true;
        return { ...r, linkedDrawingId: undefined, drawingRef: undefined, drawingNumber: undefined };
      }
      return r;
    });
    if (rfisChanged) {
      safeWriteArray('hamyar_qc_inspections', nextRfis);
      affectedKeys.push('hamyar_qc_inspections');
      eventsToDispatch.push('qc-updated');
    }

    this.afterDocumentDeleted({
      projectId: pId,
      recordId: dId,
      relatedIds: dNum ? [dNum] : [],
      affectedKeys,
      eventsToDispatch,
      resyncPlanning: false,
    });
  }
}
