
import { Organization, OrganizationType, SystemProject, OrgProjectAccess, SystemUser, ModuleId, UserPermission } from '../systemAdminTypes';
import { MOCK_PROJECTS } from '../constants';
import { safeSetStorage } from '../src/utils/safeStorage';
import { DatabaseBackupService } from './databaseBackupService';
import { GlobalCacheService } from './globalCacheService';

const ORG_KEY = 'system_admin_organizations';
const PROJECT_KEY = 'hamyar_projects';
const ACCESS_KEY = 'system_admin_access';
const USER_KEY = 'system_admin_users';

const isSystemInitializedOrWiped = (): boolean => {
  try {
    return (
      localStorage.getItem('system_admin_seed_initialized_v7') === 'true' ||
      localStorage.getItem('hamyar_purge_non_hr_data_v1') === 'true' ||
      Boolean(localStorage.getItem('hamyar_wipe_epoch'))
    );
  } catch {
    return false;
  }
};

const generateUserDefaultSignature = (name?: string): string => {
  const n = name || 'امضاء';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 70" width="180" height="70">
    <path d="M 20,45 Q 50,15 80,40 T 130,35 Q 155,25 165,48 Q 135,58 95,54 Q 50,58 20,45 Z" fill="none" stroke="#1e3a8a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M 35,30 Q 65,10 95,28 Q 125,46 150,22" fill="none" stroke="#2563eb" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M 45,50 C 75,62 115,62 145,46" fill="none" stroke="#1d4ed8" stroke-width="1.8" stroke-linecap="round"/>
    <text x="90" y="65" font-family="Tahoma, Arial, sans-serif" font-size="11" font-weight="bold" fill="#1e3a8a" text-anchor="middle">${n}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};

export const SystemAdminService = {
  // --- Organizations ---
  getOrganizations: (): Organization[] => {
    const cached = GlobalCacheService.getComputed<Organization[]>('sys_orgs_list', [ORG_KEY], () => {
      const rawList = GlobalCacheService.getParsed<any>(ORG_KEY, null);
      if (!Array.isArray(rawList)) return [];
      return rawList.map((o: Organization) => ({
        ...o,
        name: o.name ? o.name.replace(/\s*\((کارفرما|مشاور|پیمانکار)\)\s*$/gi, '').trim() : o.name
      }));
    });
    return cached.slice();
  },
  
  getOrganization: (id: string): Organization | undefined => {
    if (!id) return undefined;
    const byId = GlobalCacheService.getComputed<Map<string, Organization>>('sys_orgs_by_id', [ORG_KEY], () => {
      const map = new Map<string, Organization>();
      SystemAdminService.getOrganizations().forEach((o) => {
        map.set(o.id, o);
      });
      return map;
    });
    return byId.get(id);
  },

  getOrgLogo: (orgIdOrName?: string, type?: OrganizationType): string | undefined => {
    if (!orgIdOrName && !type) return undefined;
    const orgs = SystemAdminService.getOrganizations();
    const cleanQuery = (orgIdOrName || '').trim().toLowerCase();
    
    let found = orgs.find(o => o.id === orgIdOrName || (o.name && o.name.trim().toLowerCase() === cleanQuery));
    if (!found && cleanQuery) {
      found = orgs.find(o => o.name && (cleanQuery.includes(o.name.trim().toLowerCase()) || o.name.trim().toLowerCase().includes(cleanQuery)));
    }
    if (!found && type) {
      found = orgs.find(o => o.type === type);
    }
    return found?.logo;
  },

  getProjectOrgLogos: (projectIdOrProject?: any) => {
    let project: any = null;
    if (typeof projectIdOrProject === 'object' && projectIdOrProject !== null) {
      project = projectIdOrProject;
    } else if (typeof projectIdOrProject === 'string') {
      const projects = SystemAdminService.getProjects();
      project = projects.find(p => String(p.id) === String(projectIdOrProject));
    }
    
    const orgs = SystemAdminService.getOrganizations();
    const employerOrg = orgs.find(o => o.type === OrganizationType.EMPLOYER || (project?.employerName && o.name === project.employerName));
    const consultantOrg = orgs.find(o => o.type === OrganizationType.CONSULTANT || (project?.consultantName && o.name === project.consultantName));
    const contractorOrg = orgs.find(o => o.type === OrganizationType.CONTRACTOR || (project?.contractorName && o.name === project.contractorName));

    return {
      employerLogo: employerOrg?.logo,
      consultantLogo: consultantOrg?.logo,
      contractorLogo: contractorOrg?.logo,
      employerOrg,
      consultantOrg,
      contractorOrg
    };
  },

  saveOrganization: (org: Organization) => {
    const orgs = SystemAdminService.getOrganizations();
    const index = orgs.findIndex(o => o.id === org.id);
    const isNew = index < 0;
    if (index >= 0) {
      orgs[index] = org;
    } else {
      orgs.push(org);
    }
    localStorage.setItem(ORG_KEY, JSON.stringify(orgs));
    try {
      window.dispatchEvent(new Event('organizations-updated'));
      window.dispatchEvent(new Event('hamyar_request_immediate_sync'));
    } catch {}
    void DatabaseBackupService.flushPendingSync([ORG_KEY]).catch(() => {});
    
    SystemAdminService.addAuditLog({
      action: isNew ? 'CREATE_ORG' : 'UPDATE_ORG',
      details: `${isNew ? 'ایجاد' : 'ویرایش'} سازمان ${org.name} (کد: ${org.code})`,
      source: 'مدیریت سازمان‌ها',
      sourceType: 'ADMIN'
    });
  },

  deleteOrganization: (id: string) => {
    const target = SystemAdminService.getOrganization(id);
    const orgs = SystemAdminService.getOrganizations().filter(o => o.id !== id);
    localStorage.setItem(ORG_KEY, JSON.stringify(orgs));
    try {
      window.dispatchEvent(new Event('organizations-updated'));
      window.dispatchEvent(new Event('hamyar_request_immediate_sync'));
    } catch {}
    void DatabaseBackupService.flushPendingSync([ORG_KEY]).catch(() => {});

    if (target) {
      SystemAdminService.addAuditLog({
        action: 'DELETE_ORG',
        details: `حذف سازمان ${target.name} (ID: ${id})`,
        source: 'مدیریت سازمان‌ها',
        sourceType: 'ADMIN'
      });
    }
  },

  // --- Projects (Synced with Main App) ---
  getProjects: (): SystemProject[] => {
    const cached = GlobalCacheService.getComputed<SystemProject[]>(
      'sys_projects_list',
      [PROJECT_KEY, 'system_admin_seed_initialized_v7', 'hamyar_purge_non_hr_data_v1', 'hamyar_wipe_epoch'],
      () => {
        let projects: any[] = [];
        const initialized = isSystemInitializedOrWiped();
        const parsed = GlobalCacheService.getParsed<any>(PROJECT_KEY, null);
        if (Array.isArray(parsed)) {
          projects = parsed.filter(
            (p: any) =>
              p.id !== '2' &&
              !String(p.title || p.name || '').includes('تصفیه‌خانه مرکزی') &&
              !String(p.title || p.name || '').includes('تسویه خانه مرکزی') &&
              !String(p.title || p.name || '').includes('نیایش')
          );
        } else {
          projects = initialized ? [] : MOCK_PROJECTS;
        }

        return projects.map((p: any) => ({
          id: String(p.id),
          name: p.title || p.name || 'بدون عنوان',
          code: p.contractNumber || p.code || '',
          isActive: p.status !== 'ARCHIVED' && p.status !== 'DELETED',
          status: p.status || 'REGISTERED',
          employerName: p.employerName,
          consultantName: p.consultantName,
          contractorName: p.contractorName,
          employerOrgId: p.employerOrgId,
          consultantOrgId: p.consultantOrgId,
          contractorOrgId: p.contractorOrgId,
          createdByUsername: p.createdByUsername,
          createdByRole: p.createdByRole,
          createdByJobLevel: p.createdByJobLevel,
        }));
      }
    );
    return cached.slice();
  },

  canUserAssignProjectOrganizations: (user?: SystemUser | null): boolean => {
    const targetUser = user !== undefined ? user : SystemAdminService.getCurrentUser();
    const storedRole = targetUser?.role || localStorage.getItem('user_role');
    if (storedRole === 'SYSTEM_ADMIN' || targetUser?.username === 'admin' || targetUser?.id === 'admin') {
      return true;
    }
    if (!targetUser) return false;

    const userOrgId = targetUser.orgId || localStorage.getItem('user_org_id') || '';
    const userOrg = userOrgId ? SystemAdminService.getOrganization(userOrgId) : undefined;
    const isEmployerOrg = userOrg?.type === OrganizationType.EMPLOYER;
    if (!isEmployerOrg) return false;

    // Only Employer Project Manager (ORG_ADMIN / مدیر پروژه), NOT Workshop Supervisor (سرپرست کارگاه)
    const isProjectManager =
      targetUser.role === 'ORG_ADMIN' ||
      targetUser.jobLevel === 'مدیر پروژه' ||
      targetUser.jobLevel === 'مدیر ارشد سازمان' ||
      targetUser.jobTitle === 'مدیر پروژه' ||
      targetUser.jobTitle === 'مدیر ارشد سازمان';

    const isWorkshopSupervisorOnly =
      !isProjectManager &&
      (targetUser.role === 'ORG_MANAGER' ||
        targetUser.jobLevel === 'سرپرست کارگاه' ||
        targetUser.jobLevel === 'سرپرست کارگاه (مسئول پروژه)' ||
        targetUser.jobTitle === 'سرپرست کارگاه');

    return isProjectManager && !isWorkshopSupervisorOnly;
  },

  resolveProjectParticipatingOrgs: (projectOrInfo: {
    id?: string;
    employerOrgId?: string;
    consultantOrgId?: string;
    contractorOrgId?: string;
    employerName?: string;
    consultantName?: string;
    contractorName?: string;
  }): {
    employerOrg?: Organization;
    consultantOrg?: Organization;
    contractorOrg?: Organization;
  } => {
    const orgs = SystemAdminService.getOrganizations();
    const normOrgName = (name?: string) =>
      String(name || '')
        .replace(/[\u200C\u200B]/g, ' ')
        .replace(/[ي]/g, 'ی')
        .replace(/[ك]/g, 'ک')
        .replace(/\s*\((کارفرما|مشاور|پیمانکار)\)\s*$/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();

    const pIdStr = projectOrInfo.id ? String(projectOrInfo.id).trim() : '';
    const activeAccessOrgIds = pIdStr
      ? new Set(
          SystemAdminService.getAccess()
            .filter(a => String(a.projectId).trim() === pIdStr && a.isActive)
            .map(a => a.orgId)
        )
      : new Set<string>();

    const findOrgByRole = (
      type: OrganizationType,
      explicitId?: string,
      explicitName?: string
    ): Organization | undefined => {
      if (explicitId) {
        const byId = orgs.find(o => o.id === explicitId);
        if (byId) return byId;
      }
      const cleanTarget = normOrgName(explicitName);
      if (cleanTarget) {
        const byExactName = orgs.find(
          o => o.type === type && normOrgName(o.name) === cleanTarget
        );
        if (byExactName) return byExactName;
        const byAnyExact = orgs.find(o => normOrgName(o.name) === cleanTarget);
        if (byAnyExact) return byAnyExact;
      }
      if (activeAccessOrgIds.size > 0) {
        const byAccess = orgs.find(o => o.type === type && activeAccessOrgIds.has(o.id));
        if (byAccess) return byAccess;
      }
      return undefined;
    };

    return {
      employerOrg: findOrgByRole(OrganizationType.EMPLOYER, projectOrInfo.employerOrgId, projectOrInfo.employerName),
      consultantOrg: findOrgByRole(OrganizationType.CONSULTANT, projectOrInfo.consultantOrgId, projectOrInfo.consultantName),
      contractorOrg: findOrgByRole(OrganizationType.CONTRACTOR, projectOrInfo.contractorOrgId, projectOrInfo.contractorName),
    };
  },

  syncProjectParticipatingOrgs: (
    projectId: string,
    options: {
      employerOrgId?: string;
      consultantOrgId?: string;
      contractorOrgId?: string;
      employerName?: string;
      consultantName?: string;
      contractorName?: string;
      removeUnselected?: boolean;
    }
  ) => {
    const pIdStr = String(projectId || '').trim();
    if (!pIdStr) return;

    const orgs = SystemAdminService.getOrganizations();
    const normOrgName = (name?: string) =>
      String(name || '')
        .replace(/[\u200C\u200B]/g, ' ')
        .replace(/[ي]/g, 'ی')
        .replace(/[ك]/g, 'ک')
        .replace(/\s*\((کارفرما|مشاور|پیمانکار)\)\s*$/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();

    const matchOrg = (type: OrganizationType, orgId?: string, orgName?: string): Organization | undefined => {
      if (orgId) {
        const found = orgs.find(o => o.id === orgId);
        if (found) return found;
      }
      const clean = normOrgName(orgName);
      if (clean) {
        return (
          orgs.find(o => o.type === type && normOrgName(o.name) === clean) ||
          orgs.find(o => normOrgName(o.name) === clean)
        );
      }
      return undefined;
    };

    const currentUser = SystemAdminService.getCurrentUser();
    const creatorOrgId = currentUser?.orgId || localStorage.getItem('user_org_id') || '';
    const creatorOrg = creatorOrgId ? orgs.find(o => o.id === creatorOrgId) : undefined;

    const employerOrg =
      matchOrg(OrganizationType.EMPLOYER, options.employerOrgId, options.employerName) ||
      (!options.removeUnselected && creatorOrg?.type === OrganizationType.EMPLOYER ? creatorOrg : undefined);
    const consultantOrg = matchOrg(OrganizationType.CONSULTANT, options.consultantOrgId, options.consultantName);
    const contractorOrg = matchOrg(OrganizationType.CONTRACTOR, options.contractorOrgId, options.contractorName);

    const selectedOrgs = [employerOrg, consultantOrg, contractorOrg].filter(Boolean) as Organization[];
    const selectedOrgIds = new Set(selectedOrgs.map(o => o.id));

    if (!options.removeUnselected && creatorOrgId && creatorOrgId !== 'SYSTEM') {
      selectedOrgIds.add(creatorOrgId);
    }

    // 1. Grant access and sync managers/personnel for all selected participating organizations
    selectedOrgIds.forEach(orgId => {
      SystemAdminService.ensureOrgHasProjectAccess(orgId, pIdStr);
    });

    // 2. If removeUnselected is true, revoke access from organizations no longer participating in this project
    if (options.removeUnselected) {
      let accessList = SystemAdminService.getAccess();
      const removedOrgIds = new Set<string>();
      accessList = accessList.filter(a => {
        if (String(a.projectId).trim() === pIdStr && !selectedOrgIds.has(a.orgId)) {
          removedOrgIds.add(a.orgId);
          return false;
        }
        return true;
      });
      localStorage.setItem(ACCESS_KEY, JSON.stringify(accessList));

      if (removedOrgIds.size > 0) {
        try {
          const users = SystemAdminService.getUsers();
          let usersChanged = false;
          const updatedUsers = users.map(u => {
            if (removedOrgIds.has(u.orgId) && Array.isArray(u.projectIds)) {
              const nextPids = u.projectIds.filter(pid => String(pid).trim() !== pIdStr);
              if (nextPids.length !== u.projectIds.length) {
                usersChanged = true;
                return { ...u, projectIds: nextPids };
              }
            }
            return u;
          });
          if (usersChanged) {
            localStorage.setItem(USER_KEY, JSON.stringify(updatedUsers));
          }
        } catch (e) {
          console.error('Error removing deselected org users from project:', e);
        }
      }
    }

    // 3. Persist resolved org IDs & names on the project record in hamyar_projects
    try {
      const rawProjects = localStorage.getItem(PROJECT_KEY);
      if (rawProjects) {
        const list = JSON.parse(rawProjects);
        if (Array.isArray(list)) {
          const idx = list.findIndex((p: any) => String(p.id).trim() === pIdStr);
          if (idx >= 0) {
            list[idx] = {
              ...list[idx],
              employerOrgId: employerOrg?.id ?? (options.removeUnselected ? '' : list[idx].employerOrgId),
              consultantOrgId: consultantOrg?.id ?? (options.removeUnselected ? '' : list[idx].consultantOrgId),
              contractorOrgId: contractorOrg?.id ?? (options.removeUnselected ? '' : list[idx].contractorOrgId),
              employerName: options.employerName || employerOrg?.name || list[idx].employerName || '',
              consultantName: options.consultantName || consultantOrg?.name || list[idx].consultantName || '',
              contractorName: options.contractorName || contractorOrg?.name || list[idx].contractorName || '',
              updatedAt: Date.now(),
            };
            localStorage.setItem(PROJECT_KEY, JSON.stringify(list));
          }
        }
      }
    } catch (e) {
      console.error('Error updating project participating org fields:', e);
    }

    try {
      window.dispatchEvent(new Event('users-updated'));
      window.dispatchEvent(new Event('hr-personnel-updated'));
      window.dispatchEvent(new Event('storage'));
      window.dispatchEvent(new Event('hamyar_request_immediate_sync'));
    } catch {}
  },

  saveProject: (project: SystemProject & { removeUnselected?: boolean }) => {
    let projects: any[] = [];
    const initialized = isSystemInitializedOrWiped();
    try {
      const data = localStorage.getItem(PROJECT_KEY);
      if (data) projects = JSON.parse(data);
      else projects = initialized ? [] : MOCK_PROJECTS;
    } catch(e) { projects = initialized ? [] : MOCK_PROJECTS; }

    const now = Date.now();
    const pIdStr = String(project.id).trim();
    const index = projects.findIndex((p: any) => String(p.id).trim() === pIdStr);
    if (index >= 0) {
      // Update existing while preserving workflow status and full metadata
      projects[index] = {
        ...projects[index],
        title: project.name || projects[index].title,
        contractNumber: project.code ?? projects[index].contractNumber,
        status: project.status || projects[index].status || (project.isActive ? 'ACTIVE' : 'PENDING'),
        employerName: project.employerName ?? projects[index].employerName,
        consultantName: project.consultantName ?? projects[index].consultantName,
        contractorName: project.contractorName ?? projects[index].contractorName,
        employerOrgId: project.employerOrgId ?? projects[index].employerOrgId,
        consultantOrgId: project.consultantOrgId ?? projects[index].consultantOrgId,
        contractorOrgId: project.contractorOrgId ?? projects[index].contractorOrgId,
        contractType: (project as any).contractType ?? projects[index].contractType,
        updatedAt: now,
      };
    } else {
      // Create new with defaults
      const newProject = {
        id: project.id,
        title: project.name,
        contractNumber: project.code,
        status: project.status || (project.isActive ? 'ACTIVE' : 'PENDING'),
        employerName: project.employerName || '',
        consultantName: project.consultantName || '',
        contractorName: project.contractorName || '',
        employerOrgId: project.employerOrgId || '',
        consultantOrgId: project.consultantOrgId || '',
        contractorOrgId: project.contractorOrgId || '',
        startDate: '',
        endDate: '',
        siteDeliveryDate: '',
        contractType: (project as any).contractType || 'فهرست بهایی',
        priceLists: [],
        initialBudget: 0,
        resources: [],
        createdAt: now,
        updatedAt: now,
        coefficients: { regional: 1, overhead: 1.3, contractor: 1, equipment: 1, others: 1, generalCoefficients: [], chapterCoefficients: [] }
      };
      projects.push(newProject);
    }

    localStorage.setItem(PROJECT_KEY, JSON.stringify(projects));

    // Synchronize participating organizations (Employer, Consultant, Contractor) & their Project Managers
    try {
      SystemAdminService.syncProjectParticipatingOrgs(pIdStr, {
        employerOrgId: project.employerOrgId,
        consultantOrgId: project.consultantOrgId,
        contractorOrgId: project.contractorOrgId,
        employerName: project.employerName,
        consultantName: project.consultantName,
        contractorName: project.contractorName,
        removeUnselected: Boolean(project.removeUnselected),
      });
      window.dispatchEvent(new Event('projects-updated'));
    } catch (e) {
      console.error('Error syncing participating organizations for project:', e);
    }
  },

  deleteProject: (id: string) => {
    let projects: any[] = [];
    const initialized = isSystemInitializedOrWiped();
    try {
      const data = localStorage.getItem(PROJECT_KEY);
      if (data) projects = JSON.parse(data);
      else projects = initialized ? [] : MOCK_PROJECTS;
    } catch(e) { projects = initialized ? [] : MOCK_PROJECTS; }
    
    projects = projects.filter((p: any) => p.id !== id);
    localStorage.setItem(PROJECT_KEY, JSON.stringify(projects));
    void DatabaseBackupService.flushPendingSync([PROJECT_KEY]).catch(() => {});
  },

  // --- Access ---
  getAccess: (): OrgProjectAccess[] => {
    return GlobalCacheService.getParsedArray<OrgProjectAccess>(ACCESS_KEY, []);
  },

  detachOrgFromProjectBindings: (orgId: string, projectIds: string[]) => {
    const cleanOrgId = String(orgId || '').trim();
    const targetPidSet = new Set(projectIds.map((p) => String(p || '').trim()).filter(Boolean));
    if (!cleanOrgId || targetPidSet.size === 0) return;

    const clearBindings = (item: any) => {
      let mutated = false;
      const next = { ...item };
      if (String(next.employerOrgId || '').trim() === cleanOrgId) {
        next.employerOrgId = '';
        mutated = true;
      }
      if (String(next.consultantOrgId || '').trim() === cleanOrgId) {
        next.consultantOrgId = '';
        mutated = true;
      }
      if (String(next.contractorOrgId || '').trim() === cleanOrgId) {
        next.contractorOrgId = '';
        mutated = true;
      }
      if (mutated) next.updatedAt = Date.now();
      return { next, mutated };
    };

    try {
      const rawProjects = localStorage.getItem(PROJECT_KEY);
      if (rawProjects) {
        const parsed = JSON.parse(rawProjects);
        if (Array.isArray(parsed)) {
          let changed = false;
          const updated = parsed.map((p: any) => {
            if (!targetPidSet.has(String(p?.id || '').trim())) return p;
            const { next, mutated } = clearBindings(p);
            if (mutated) changed = true;
            return next;
          });
          if (changed) {
            localStorage.setItem(PROJECT_KEY, JSON.stringify(updated));
          }
        }
      }
    } catch (e) {
      console.error('Error detaching org from hamyar_projects:', e);
    }

    try {
      const rawCbs = localStorage.getItem('hamyar_cbs_contracts');
      if (rawCbs) {
        const parsed = JSON.parse(rawCbs);
        if (Array.isArray(parsed)) {
          let changed = false;
          const updated = parsed.map((c: any) => {
            if (!targetPidSet.has(String(c?.projectId || '').trim())) return c;
            const { next, mutated } = clearBindings(c);
            if (mutated) changed = true;
            return next;
          });
          if (changed) {
            localStorage.setItem('hamyar_cbs_contracts', JSON.stringify(updated));
          }
        }
      }
    } catch (e) {
      console.error('Error detaching org from hamyar_cbs_contracts:', e);
    }
  },

  saveAccess: (access: OrgProjectAccess) => {
    const list = SystemAdminService.getAccess();
    const index = list.findIndex(a => a.id === access.id);
    if (index >= 0) {
      list[index] = access;
    } else {
      list.push(access);
    }
    localStorage.setItem(ACCESS_KEY, JSON.stringify(list));
    void DatabaseBackupService.flushPendingSync([ACCESS_KEY]).catch(() => {});
  },

  saveBatchAccess: (orgId: string, projectIds: string[], isActive: boolean = true) => {
    SystemAdminService.syncOrgProjectsAccess(orgId, projectIds, isActive);
  },

  syncOrgProjectsAccess: (orgId: string, selectedProjectIds: string[], isActive: boolean = true) => {
    let list = SystemAdminService.getAccess();
    const cleanSelectedIds = Array.from(new Set(selectedProjectIds.map(p => String(p).trim()).filter(Boolean)));
    const removedProjectIds = list
      .filter(a => a.orgId === orgId && !cleanSelectedIds.includes(String(a.projectId).trim()))
      .map(a => String(a.projectId).trim());
    
    // Remove assignments for this org that are no longer in cleanSelectedIds
    list = list.filter(a => a.orgId !== orgId || cleanSelectedIds.includes(String(a.projectId).trim()));

    // For each selected projectId, update existing or create new
    cleanSelectedIds.forEach(pId => {
      const existing = list.find(a => a.orgId === orgId && String(a.projectId).trim() === pId);
      if (existing) {
        existing.isActive = isActive;
      } else {
        list.push({
          id: 'acc-' + Math.random().toString(36).substr(2, 9),
          orgId,
          projectId: pId,
          isActive
        });
      }

      if (isActive) {
        // Automatically sync managers and personnel to the newly assigned project
        SystemAdminService.ensureOrgManagersHaveProjectAccess(orgId, pId);
        SystemAdminService.syncOrgPersonnelToNewProject(orgId, pId);
      }
    });

    localStorage.setItem(ACCESS_KEY, JSON.stringify(list));

    // Keep hamyar_projects & hamyar_cbs_contracts clean when org assignments are removed
    if (removedProjectIds.length > 0) {
      SystemAdminService.detachOrgFromProjectBindings(orgId, removedProjectIds);
    }

    // Also update any users belonging to this organization if a project was removed
    try {
      const users = SystemAdminService.getUsers();
      let usersChanged = false;
      const updatedUsers = users.map(user => {
        if (user.orgId === orgId && Array.isArray(user.projectIds)) {
          const filteredUserProjects = user.projectIds.filter(pid => cleanSelectedIds.includes(String(pid).trim()));
          if (filteredUserProjects.length !== user.projectIds.length) {
            usersChanged = true;
            return { ...user, projectIds: filteredUserProjects };
          }
        }
        return user;
      });
      if (usersChanged) {
        localStorage.setItem(USER_KEY, JSON.stringify(updatedUsers));
      }
    } catch (e) {
      console.error('Error syncing user project access:', e);
    }

    SystemAdminService.addAuditLog({
      action: 'UPDATE_ACCESS',
      details: `همگام‌سازی و به‌روزرسانی تخصیص پروژه‌ها برای سازمان ${orgId} (مجموعاً ${cleanSelectedIds.length} پروژه)`,
      source: 'مدیریت دسترسی پروژه‌ها',
      sourceType: 'ADMIN'
    });

    void DatabaseBackupService.flushPendingSync([
      ACCESS_KEY,
      USER_KEY,
      PROJECT_KEY,
      'hamyar_cbs_contracts',
    ]).catch(() => {});
  },

  deleteAccess: (id: string) => {
    const current = SystemAdminService.getAccess();
    const target = current.find(a => a.id === id);
    const list = current.filter(a => a.id !== id);
    localStorage.setItem(ACCESS_KEY, JSON.stringify(list));
    if (target) {
      const targetOrgId = String(target.orgId || '').trim();
      const targetPid = String(target.projectId || '').trim();
      const stillHasOtherRecord = list.some(
        a => String(a.orgId || '').trim() === targetOrgId && String(a.projectId || '').trim() === targetPid
      );
      if (!stillHasOtherRecord && targetOrgId && targetPid) {
        SystemAdminService.detachOrgFromProjectBindings(targetOrgId, [targetPid]);
        try {
          const users = SystemAdminService.getUsers();
          let usersChanged = false;
          const updatedUsers = users.map(user => {
            if (user.orgId === targetOrgId && Array.isArray(user.projectIds)) {
              const filtered = user.projectIds.filter(pid => String(pid).trim() !== targetPid);
              if (filtered.length !== user.projectIds.length) {
                usersChanged = true;
                return { ...user, projectIds: filtered };
              }
            }
            return user;
          });
          if (usersChanged) {
            localStorage.setItem(USER_KEY, JSON.stringify(updatedUsers));
          }
        } catch (e) {
          console.error('Error cleaning user projectIds after deleteAccess:', e);
        }
      }
    }
    void DatabaseBackupService.flushPendingSync([
      ACCESS_KEY,
      USER_KEY,
      PROJECT_KEY,
      'hamyar_cbs_contracts',
    ]).catch(() => {});
  },

  // --- Rules & Gates (Phase 1 Enforcement) ---
  
  isOrgListedOnProjectRecord: (orgId: string, project: any): boolean => {
    if (!orgId || !project) return false;
    if (
      project.employerOrgId === orgId ||
      project.contractorOrgId === orgId ||
      project.consultantOrgId === orgId ||
      project.createdByOrgId === orgId
    ) {
      return true;
    }
    const resolved = SystemAdminService.resolveProjectParticipatingOrgs({
      employerOrgId: project.employerOrgId,
      consultantOrgId: project.consultantOrgId,
      contractorOrgId: project.contractorOrgId,
      employerName: project.employerName,
      consultantName: project.consultantName,
      contractorName: project.contractorName,
    });
    return (
      resolved.employerOrg?.id === orgId ||
      resolved.consultantOrg?.id === orgId ||
      resolved.contractorOrg?.id === orgId
    );
  },

  isOrgAssignedToProject: (orgId: string, projectId: string): boolean => {
    if (!orgId || !projectId) return true;
    if (orgId === 'SYSTEM') return true;

    const pId = String(projectId).trim();
    const accessList = SystemAdminService.getAccess();
    const projectAccessRecords = accessList.filter(a => String(a.projectId).trim() === pId);
    const orgRecordsForProject = projectAccessRecords.filter(a => a.orgId === orgId);

    // Explicit access record takes precedence: if deactivated (isActive: false), strictly deny access
    if (orgRecordsForProject.length > 0) {
      return orgRecordsForProject.some(a => a.isActive !== false);
    }

    const rawProjects = SystemAdminService.getProjectsRaw();
    const proj = rawProjects.find((p: any) => String(p.id).trim() === pId);
    if (proj && SystemAdminService.isOrgListedOnProjectRecord(orgId, proj)) {
      return true;
    }

    if (projectAccessRecords.length === 0) {
      return true;
    }

    return false;
  },

  getAssignedProjectsForOrg: (orgId: string): string[] => {
    if (!orgId) return [];
    const rawProjects = SystemAdminService.getProjectsRaw();
    const allProjects = rawProjects.map(p => String(p.id).trim());
    if (orgId === 'SYSTEM') return allProjects;

    const accessList = SystemAdminService.getAccess();
    
    // Explicit active vs explicitly revoked assignments for this org
    const activeAssignedSet = new Set(
      accessList
        .filter(a => a.orgId === orgId && a.isActive !== false)
        .map(a => String(a.projectId).trim())
    );
    const revokedSet = new Set(
      accessList
        .filter(a => a.orgId === orgId && a.isActive === false)
        .map(a => String(a.projectId).trim())
        .filter(pid => !activeAssignedSet.has(pid))
    );

    // Projects that directly reference this organization as Employer, Consultant, or Contractor (unless explicitly revoked)
    const participating = rawProjects
      .filter((p: any) => {
        const pid = String(p.id).trim();
        return !revokedSet.has(pid) && SystemAdminService.isOrgListedOnProjectRecord(orgId, p);
      })
      .map((p: any) => String(p.id).trim());

    // Projects with no explicit access rules set up yet in system_admin_access
    const projectsWithAccessRules = new Set(accessList.map(a => String(a.projectId).trim()));
    const unrestrictedProjects = allProjects.filter(
      pId => !projectsWithAccessRules.has(pId) && !revokedSet.has(pId)
    );

    return Array.from(new Set([...Array.from(activeAssignedSet), ...participating, ...unrestrictedProjects]))
      .filter(pid => !revokedSet.has(pid));
  },

  getProjectsRaw: (): any[] => {
    const cached = GlobalCacheService.getComputed<any[]>(
      'sys_projects_raw',
      [PROJECT_KEY, 'system_admin_seed_initialized_v7', 'hamyar_purge_non_hr_data_v1', 'hamyar_wipe_epoch'],
      () => {
        const parsed = GlobalCacheService.getParsed<any>(PROJECT_KEY, null);
        if (Array.isArray(parsed)) return parsed;
        return isSystemInitializedOrWiped() ? [] : MOCK_PROJECTS;
      }
    );
    return cached.slice();
  },

  canUserAccessProject: (projectId: string | number, user?: SystemUser | null): boolean => {
    const targetProjectId = String(projectId || '').trim();
    if (!targetProjectId) return false;

    const targetUser = user !== undefined ? user : SystemAdminService.getCurrentUser();
    
    // If no user context found, check storage role
    if (!targetUser) {
      const storedRole = localStorage.getItem('user_role');
      if (storedRole === 'SYSTEM_ADMIN') return true;
      return true; // default demo fallback
    }

    // 1. Root admin and SYSTEM_ADMIN role have full access to all projects
    if (targetUser.role === 'SYSTEM_ADMIN' || targetUser.username === 'admin' || targetUser.id === 'admin') {
      return true;
    }

    // 2. If user is ORG_ADMIN (مدیر ارشد سازمان/مدیر پروژه) or ORG_MANAGER (سرپرست کارگاه) of an org assigned to this project
    if (targetUser.orgId && (targetUser.role === 'ORG_ADMIN' || targetUser.role === 'ORG_MANAGER' || targetUser.jobLevel === 'مدیر پروژه' || targetUser.jobLevel === 'سرپرست کارگاه' || targetUser.jobTitle === 'مدیر پروژه' || targetUser.jobTitle === 'سرپرست کارگاه')) {
      const orgProjectIds = SystemAdminService.getAssignedProjectsForOrg(targetUser.orgId).map(String);
      if (orgProjectIds.includes(targetProjectId)) {
        return true;
      }
    }

    // 3. Creator check (for contract managers viewing contracts they created)
    const rawProj = SystemAdminService.getProjectsRaw().find((p: any) => String(p.id).trim() === targetProjectId);
    if (
      rawProj &&
      ((rawProj.createdByUserId && String(rawProj.createdByUserId) === String(targetUser.id)) ||
        (rawProj.createdByUsername && String(rawProj.createdByUsername) === String(targetUser.username)))
    ) {
      return true;
    }

    // 4. If user has explicit projectIds array defined
    if (targetUser.projectIds !== undefined && Array.isArray(targetUser.projectIds)) {
      const normalizedAllowed = targetUser.projectIds.map(id => String(id).trim());
      if (normalizedAllowed.includes(targetProjectId)) {
        return true;
      }
    }

    // 5. If user belongs to an org, check org projects if not explicitly restricted
    if (targetUser.orgId) {
      const orgProjectIds = SystemAdminService.getAssignedProjectsForOrg(targetUser.orgId).map(String);
      if (orgProjectIds.includes(targetProjectId) && (!targetUser.projectIds || targetUser.projectIds.length === 0)) {
        return true;
      }
    }

    // 6. Default: false for users without project access configured
    return false;
  },

  getUserAccessibleProjects: (user?: SystemUser | null): any[] => {
    const all = SystemAdminService.getProjectsRaw();
    const targetUser = user !== undefined ? user : SystemAdminService.getCurrentUser();
    return all.filter((p: any) => {
      if (p?.approvalStatus === 'PENDING_APPROVAL' || p?.approvalStatus === 'REJECTED') {
        return false;
      }
      return SystemAdminService.canUserAccessProject(p.id, targetUser);
    });
  },

  getUserAccessibleProjectIds: (user?: SystemUser | null): string[] => {
    return SystemAdminService.getUserAccessibleProjects(user).map((p: any) => String(p.id).trim());
  },

  assertOrgHasProjectAccess: (orgId: string, projectId: string) => {
    if (!orgId || !projectId || orgId === 'SYSTEM') return;
    if (!SystemAdminService.isOrgAssignedToProject(orgId, projectId)) {
      if ((import.meta as any).env.DEV) {
        console.error(`[Access Denied] Org ${orgId} does not have access to Project ${projectId}`);
      }
      throw new Error('سازمان شما به این پروژه دسترسی ندارد.');
    }
  },

  ensureOrgHasProjectAccess: (orgId: string, projectId: string) => {
    if (!orgId || !projectId || orgId === 'SYSTEM') return;
    const pId = String(projectId).trim();
    const accessList = SystemAdminService.getAccess();
    const existing = accessList.find(a => a.orgId === orgId && String(a.projectId).trim() === pId);
    if (existing) {
      if (!existing.isActive) {
        existing.isActive = true;
        localStorage.setItem(ACCESS_KEY, JSON.stringify(accessList));
      }
    } else {
      accessList.push({
        id: 'acc-' + Math.random().toString(36).substr(2, 9),
        orgId,
        projectId: pId,
        isActive: true
      });
      localStorage.setItem(ACCESS_KEY, JSON.stringify(accessList));
    }

    // Ensure managers have this project assigned and existing personnel are synced to this project
    SystemAdminService.ensureOrgManagersHaveProjectAccess(orgId, pId);
    SystemAdminService.syncOrgPersonnelToNewProject(orgId, pId);
  },

  ensureOrgManagersHaveProjectAccess: (orgId: string, projectId: string) => {
    if (!orgId || !projectId || orgId === 'SYSTEM') return;
    try {
      const users = SystemAdminService.getUsers();
      const targetPId = String(projectId).trim();
      let usersChanged = false;

      const updatedUsers = users.map(u => {
        if (u.orgId === orgId) {
          const isManager = u.role === 'ORG_ADMIN' || u.role === 'ORG_MANAGER' ||
                            u.jobLevel === 'مدیر پروژه' || u.jobLevel === 'سرپرست کارگاه' ||
                            u.jobTitle === 'مدیر پروژه' || u.jobTitle === 'سرپرست کارگاه';
          if (isManager && Array.isArray(u.projectIds)) {
            const normalizedPids = u.projectIds.map(String);
            if (!normalizedPids.includes(targetPId)) {
              usersChanged = true;
              return {
                ...u,
                projectIds: [...normalizedPids, targetPId]
              };
            }
          }
        }
        return u;
      });

      if (usersChanged) {
        localStorage.setItem(USER_KEY, JSON.stringify(updatedUsers));
      }
    } catch (e) {
      console.error('Error ensuring org managers have project access:', e);
    }
  },

  syncOrgPersonnelToNewProject: (orgId: string, projectId: string) => {
    if (!orgId || !projectId || orgId === 'SYSTEM') return;
    try {
      const data = localStorage.getItem('hamyar_hr_personnel');
      if (!data) return;
      let list: any[] = JSON.parse(data);
      let changed = false;
      const targetPId = String(projectId).trim();

      list = list.map(p => {
        if (p.orgId === orgId) {
          const currentPids = (p.projectIds && p.projectIds.length > 0)
            ? p.projectIds.map(String)
            : (p.projectId ? [String(p.projectId)] : []);

          if (!currentPids.includes(targetPId)) {
            changed = true;
            return {
              ...p,
              projectId: p.projectId || targetPId,
              projectIds: Array.from(new Set([...currentPids, targetPId]))
            };
          }
        }
        return p;
      });

      if (changed) {
        localStorage.setItem('hamyar_hr_personnel', JSON.stringify(list));
      }
    } catch (e) {
      console.error('Error syncing personnel to new project in SystemAdminService:', e);
    }
  },

  // --- Permissions (Phase 3A + Granular Matrix v2) ---
  normalizeModulePermission: (perm: UserPermission): UserPermission => {
    const hasAnyAction = Boolean(
      perm.canCreate ||
      perm.canEdit ||
      perm.canDelete ||
      perm.canSend ||
      perm.canApprove ||
      perm.canReject ||
      perm.canFinalApprove
    );
    // Dependency rule:
    // 1. If canView is explicitly turned off and caller didn't just enable an action, or if view is false -> keep view false & clear actions ONLY when called cleanly;
    //    Here we normalize consistently: if canView is false and NO action is true, all false. If canView is true, keep actions as booleans (with canFinalApprove => canApprove).
    const canView = Boolean(perm.canView || hasAnyAction);
    const canFinalApprove = canView && Boolean(perm.canFinalApprove);
    const canApprove = canView && Boolean(perm.canApprove || canFinalApprove);
    return {
      moduleId: perm.moduleId,
      canView,
      canCreate: canView && Boolean(perm.canCreate),
      canEdit: canView && Boolean(perm.canEdit),
      canDelete: canView && Boolean(perm.canDelete),
      canSend: canView && Boolean(perm.canSend),
      canApprove,
      canReject: canView && Boolean(perm.canReject),
      canFinalApprove,
    };
  },

  resolveModuleIdAlias: (moduleId: string): string => {
    const raw = String(moduleId || '').trim().toLowerCase();
    if (raw === 'projects') return ModuleId.PROJECT_DEFINITION;
    if (raw === 'cbs-management' || raw === 'cbs-contracts') return ModuleId.PROJECT_DEFINITION;
    if (raw.startsWith('communications')) return ModuleId.COMMUNICATIONS;
    if (raw.startsWith('finance')) return ModuleId.FINANCE_ACCOUNTING;
    if (raw === 'hr-personnel' || raw === 'org-users') return ModuleId.HR;
    return raw;
  },

  checkPermission: (userId: string, moduleId: string, action: 'view' | 'create' | 'edit' | 'delete' | 'send' | 'approve' | 'reject' | 'finalApprove'): boolean => {
    if (userId === 'admin') return true;
    
    const users = SystemAdminService.getUsers();
    const user = users.find(u => u.id === userId);
    if (!user || user.isActive === false) return false;
    
    // System Admin has full access
    if (user.role === 'SYSTEM_ADMIN') return true;

    const resolvedModuleId = SystemAdminService.resolveModuleIdAlias(moduleId);

    // HR module access restricted ONLY to Project Managers, Workshop Supervisors, and System Admin
    if (resolvedModuleId === ModuleId.HR || resolvedModuleId === 'hr') {
      return SystemAdminService.canUserAccessHR(user);
    }

    // Enforce Employer's Project Manager / Workshop Supervisor / System Admin rule for Project creation, editing and deletion
    const userOrg = SystemAdminService.getOrganization(user.orgId);
    const isEmployer = userOrg?.type === OrganizationType.EMPLOYER;
    const isEmployerProjectManager = isEmployer &&
      (user.role === 'ORG_ADMIN' || user.jobLevel === 'مدیر پروژه' || user.jobLevel === 'مدیر ارشد سازمان' || user.jobTitle === 'مدیر پروژه' || user.jobTitle === 'مدیر ارشد سازمان');
    const isEmployerWorkshopSupervisor = isEmployer &&
      (user.role === 'ORG_MANAGER' || user.jobLevel === 'سرپرست کارگاه' || user.jobLevel === 'سرپرست کارگاه (مسئول پروژه)' || user.jobTitle === 'سرپرست کارگاه');

    if (resolvedModuleId === ModuleId.PROJECT_DEFINITION && (action === 'create' || action === 'edit' || action === 'delete')) {
      if (isEmployerProjectManager) return true;
      if (!isEmployerWorkshopSupervisor) return false;
      // If Employer Workshop Supervisor has an explicit matrix entry disabling create/edit/delete, respect it
      const explicitProjPerm = user.permissions?.find(p => p.moduleId === ModuleId.PROJECT_DEFINITION);
      if (explicitProjPerm) {
        if (!explicitProjPerm.canView) return false;
        if (action === 'create') return explicitProjPerm.canCreate ?? true;
        if (action === 'edit') return explicitProjPerm.canEdit ?? true;
        if (action === 'delete') return explicitProjPerm.canDelete ?? true;
      }
      return true;
    }
    
    // Org Admin has full access to their org's scope (except project creation handled above)
    if (user.role === 'ORG_ADMIN') return true;

    const effectivePermissions = (user.permissions && user.permissions.length > 0)
      ? user.permissions
      : SystemAdminService.getStandardPermissions(user.jobLevel || '', user.role, user.department);

    let permission = effectivePermissions.find(p => String(p.moduleId) === resolvedModuleId);
    if (!permission && resolvedModuleId === ModuleId.CBS_STATEMENTS) {
      permission = effectivePermissions.find(p => p.moduleId === ModuleId.TECHNICAL_OFFICE);
    }
    // Backward compatibility: if user's saved permission list predates DCC_ARCHIVE or FINANCE_ACCOUNTING, fall back to their role/dept standard
    if (!permission && (resolvedModuleId === ModuleId.DCC_ARCHIVE || resolvedModuleId === ModuleId.FINANCE_ACCOUNTING)) {
      const stdPerm = SystemAdminService.getStandardPermissions(user.jobLevel || '', user.role, user.department)
        .find(p => p.moduleId === resolvedModuleId);
      if (stdPerm) permission = stdPerm;
    }
    if (!permission) {
      // Dashboard remains accessible by default if omitted from legacy records; all other modules deny by default
      return resolvedModuleId === ModuleId.DASHBOARD && action === 'view';
    }

    if (!permission.canView) return false;

    if (action === 'view') return Boolean(permission.canView);
    if (action === 'create') return Boolean(permission.canCreate);
    if (action === 'edit') return Boolean(permission.canEdit);
    if (action === 'delete') return permission.canDelete !== undefined ? Boolean(permission.canDelete) : Boolean(permission.canEdit);
    if (action === 'send') return Boolean(permission.canSend);
    if (action === 'approve') return Boolean(permission.canApprove);
    if (action === 'reject') return permission.canReject !== undefined ? Boolean(permission.canReject) : Boolean(permission.canApprove);
    if (action === 'finalApprove') return permission.canFinalApprove !== undefined ? Boolean(permission.canFinalApprove) : (user.role === 'ORG_MANAGER' ? Boolean(permission.canApprove) : false);
    
    return false;
  },

  canUserAccessHR: (user?: SystemUser | null): boolean => {
    const targetUser = user !== undefined ? user : SystemAdminService.getCurrentUser();
    if (!targetUser) {
      const storedRole = localStorage.getItem('user_role');
      return storedRole === 'SYSTEM_ADMIN' || storedRole === 'ORG_ADMIN' || storedRole === 'ORG_MANAGER';
    }

    // System Admin has full access
    if (targetUser.role === 'SYSTEM_ADMIN') {
      return true;
    }

    // Project Manager (ORG_ADMIN) and Workshop Supervisor (ORG_MANAGER)
    if (targetUser.role === 'ORG_ADMIN' || targetUser.role === 'ORG_MANAGER') {
      return true;
    }

    const jobLevel = (targetUser.jobLevel || '').trim();
    const jobTitle = (targetUser.jobTitle || '').trim();

    // Specific job level or job title matches for Project Manager and Workshop Supervisor
    if (jobLevel === 'مدیر پروژه' || jobLevel === 'مدیر ارشد سازمان' || jobLevel === 'سرپرست کارگاه' || jobLevel === 'سرپرست کارگاه (مسئول پروژه)') {
      return true;
    }

    if (jobTitle === 'مدیر پروژه' || jobTitle === 'سرپرست کارگاه') {
      return true;
    }

    return false;
  },

  assertPermission: (userId: string, moduleId: string, action: 'view' | 'create' | 'edit' | 'delete' | 'send' | 'approve' | 'reject' | 'finalApprove') => {
      if (!SystemAdminService.checkPermission(userId, moduleId, action)) {
          if (moduleId === 'project-definition' && (action === 'create' || action === 'edit' || action === 'delete')) {
               throw new Error('این عملیات فقط برای مدیر کل سیستم یا مدیر پروژه کارفرما امکان‌پذیر است.');
          }
          const actionLabels: Record<string, string> = {
              view: 'مشاهده',
              create: 'ایجاد',
              edit: 'ویرایش',
              delete: 'حذف',
              send: 'ارسال',
              approve: 'تایید',
              reject: 'رد/عودت',
              finalApprove: 'تایید نهایی'
          };
          throw new Error(`شما دسترسی ${actionLabels[action] || action} در این بخش را ندارید.`);
      }
  },

  getDepartmentPrimaryModules: (department?: string): ModuleId[] | null => {
    const dept = (department || '').replace(/[\u200C\u200B]/g, ' ').trim();
    if (!dept) return null;

    if (dept.includes('دفتر فنی') || dept.includes('متره') || dept.includes('برآورد') || dept.includes('پیمان')) {
      return [ModuleId.TECHNICAL_OFFICE, ModuleId.CBS_STATEMENTS, ModuleId.FINANCE_ACCOUNTING, ModuleId.COMMUNICATIONS, ModuleId.DCC_ARCHIVE];
    }
    if (dept.includes('اجرا') || dept.includes('کارگاه') || dept.includes('عملیات')) {
      return [ModuleId.EXECUTION, ModuleId.COMMUNICATIONS, ModuleId.DCC_ARCHIVE];
    }
    if (dept.includes('کنترل کیفیت') || dept.toUpperCase().includes('QC') || dept.includes('کیفیت')) {
      return [ModuleId.QUALITY_CONTROL, ModuleId.COMMUNICATIONS, ModuleId.DCC_ARCHIVE];
    }
    if (dept.includes('برنامه') || dept.includes('کنترل پروژه')) {
      return [ModuleId.PLANNING, ModuleId.FINANCE_ACCOUNTING, ModuleId.COMMUNICATIONS, ModuleId.DCC_ARCHIVE];
    }
    if (dept.includes('ایمنی') || dept.includes('بهداشت') || dept.toUpperCase().includes('HSE') || dept.includes('محیط زیست')) {
      return [ModuleId.HSE, ModuleId.COMMUNICATIONS, ModuleId.DCC_ARCHIVE];
    }
    if (dept.includes('دبیرخانه') || dept.includes('اداری') || dept.includes('مالی') || dept.includes('حسابداری') || dept.includes('مکاتبات') || dept.includes('بازرگانی')) {
      return [ModuleId.FINANCE_ACCOUNTING, ModuleId.COMMUNICATIONS, ModuleId.DCC_ARCHIVE, ModuleId.CBS_STATEMENTS];
    }
    if (dept.includes('مدیریت')) {
      return [
        ModuleId.TECHNICAL_OFFICE,
        ModuleId.CBS_STATEMENTS,
        ModuleId.FINANCE_ACCOUNTING,
        ModuleId.EXECUTION,
        ModuleId.QUALITY_CONTROL,
        ModuleId.PLANNING,
        ModuleId.HSE,
        ModuleId.COMMUNICATIONS,
        ModuleId.DCC_ARCHIVE,
      ];
    }
    return null;
  },

  getStandardPermissions: (jobLevel: string, role: string, department?: string): UserPermission[] => {
    const normalizedJobLevel = (jobLevel || '').trim() === 'سرپرست کارگاه (مسئول پروژه)' ? 'سرپرست کارگاه' : (jobLevel || '').trim();
    const modules = [
      ModuleId.DASHBOARD,
      ModuleId.PROJECT_DEFINITION,
      ModuleId.TECHNICAL_OFFICE,
      ModuleId.CBS_STATEMENTS,
      ModuleId.FINANCE_ACCOUNTING,
      ModuleId.EXECUTION,
      ModuleId.QUALITY_CONTROL,
      ModuleId.PLANNING,
      ModuleId.HSE,
      ModuleId.HR,
      ModuleId.COMMUNICATIONS,
      ModuleId.DCC_ARCHIVE
    ];

    const primaryModules = (role === 'ORG_USER' || role === 'USER')
      ? SystemAdminService.getDepartmentPrimaryModules(department)
      : null;

    return modules.map(moduleId => {
       let canView = true;
       let canCreate = false;
       let canEdit = false;
       let canDelete = false;
       let canSend = false;
       let canApprove = false;
       let canReject = false;
       let canFinalApprove = false;

       if (role === 'SYSTEM_ADMIN') {
         return {
           moduleId,
           canView: true,
           canCreate: true,
           canEdit: true,
           canDelete: true,
           canSend: true,
           canApprove: true,
           canReject: true,
           canFinalApprove: true
         };
       }

       if (role === 'ORG_ADMIN' || normalizedJobLevel === 'مدیر پروژه' || normalizedJobLevel === 'مدیر ارشد سازمان') {
         canCreate = true;
         canEdit = true;
         canDelete = true;
         canSend = true;
         canApprove = true;
         canReject = true;
         canFinalApprove = true;
       } else if (role === 'ORG_MANAGER' || normalizedJobLevel === 'سرپرست کارگاه') {
         canCreate = true;
         canEdit = true;
         canDelete = true;
         canSend = true;
         canApprove = true;
         canReject = true;
         canFinalApprove = true;
       } else if (normalizedJobLevel === 'سرپرست واحد') {
         const isPrimary = !primaryModules || primaryModules.includes(moduleId);
         canCreate = isPrimary;
         canEdit = isPrimary;
         canDelete = isPrimary;
         canSend = isPrimary;
         canApprove = isPrimary;
         canReject = isPrimary;
         canFinalApprove = false;
       } else {
         // Expert (کارشناس) / Senior Expert (کارشناس ارشد) / Technician (تکنسین)
         const isPrimary = !primaryModules || primaryModules.includes(moduleId);
         const isTechnician = normalizedJobLevel === 'تکنسین';
         canCreate = isPrimary;
         canEdit = isPrimary;
         canDelete = isPrimary && !isTechnician;
         canSend = isPrimary;
         canApprove = false;
         canReject = isPrimary;
         canFinalApprove = false;
       }

       if (moduleId === ModuleId.DASHBOARD) {
         canCreate = false;
         canEdit = false;
         canDelete = false;
         canSend = false;
         canApprove = false;
         canReject = false;
         canFinalApprove = false;
       }

       // Project definition module restrict non-pm/non-supervisor from modification
       if (moduleId === ModuleId.PROJECT_DEFINITION) {
         if (normalizedJobLevel !== 'مدیر پروژه' && normalizedJobLevel !== 'مدیر ارشد سازمان' && normalizedJobLevel !== 'سرپرست کارگاه' && role !== 'ORG_ADMIN' && role !== 'ORG_MANAGER') {
           canCreate = false;
           canEdit = false;
           canDelete = false;
           canSend = false;
           canApprove = false;
           canReject = false;
           canFinalApprove = false;
         }
       }

       // HR module is visible ONLY to Project Managers and Workshop Supervisors (and System Admin)
       if (moduleId === ModuleId.HR) {
         const isAllowedHR = role === 'SYSTEM_ADMIN' || role === 'ORG_ADMIN' || role === 'ORG_MANAGER' ||
           normalizedJobLevel === 'مدیر پروژه' || normalizedJobLevel === 'مدیر ارشد سازمان' || normalizedJobLevel === 'سرپرست کارگاه';
         canView = isAllowedHR;
         canCreate = isAllowedHR;
         canEdit = isAllowedHR;
         canDelete = isAllowedHR;
         canSend = isAllowedHR;
         canApprove = isAllowedHR;
         canReject = isAllowedHR;
         canFinalApprove = isAllowedHR && (role === 'SYSTEM_ADMIN' || role === 'ORG_ADMIN');
       }

       return {
         moduleId,
         canView,
         canCreate,
         canEdit,
         canDelete,
         canSend,
         canApprove,
         canReject,
         canFinalApprove
       };
    });
  },

  getPermissionPreset: (
    preset: 'SMART_DEFAULT' | 'VIEW_ONLY' | 'OPERATOR' | 'APPROVER' | 'FULL_ACCESS',
    jobLevel: string,
    role: string,
    department?: string
  ): UserPermission[] => {
    if (preset === 'SMART_DEFAULT') {
      return SystemAdminService.getStandardPermissions(jobLevel, role, department);
    }

    const base = SystemAdminService.getStandardPermissions(jobLevel, role, department);
    const primaryModules = SystemAdminService.getDepartmentPrimaryModules(department);
    const isAllowedHR = SystemAdminService.canUserAccessHR({ role, jobLevel } as SystemUser);

    return base.map((p) => {
      if (p.moduleId === ModuleId.HR && !isAllowedHR) {
        return {
          moduleId: p.moduleId,
          canView: false,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          canSend: false,
          canApprove: false,
          canReject: false,
          canFinalApprove: false,
        };
      }
      if (p.moduleId === ModuleId.DASHBOARD) {
        return { ...p, canView: true };
      }

      if (preset === 'VIEW_ONLY') {
        return {
          moduleId: p.moduleId,
          canView: true,
          canCreate: false,
          canEdit: false,
          canDelete: false,
          canSend: false,
          canApprove: false,
          canReject: false,
          canFinalApprove: false,
        };
      }

      if (preset === 'OPERATOR') {
        const isTarget = !primaryModules || primaryModules.includes(p.moduleId);
        const allowMod = p.moduleId === ModuleId.PROJECT_DEFINITION ? false : isTarget;
        return {
          moduleId: p.moduleId,
          canView: true,
          canCreate: allowMod,
          canEdit: allowMod,
          canDelete: false,
          canSend: allowMod,
          canApprove: false,
          canReject: false,
          canFinalApprove: false,
        };
      }

      if (preset === 'APPROVER') {
        const allowProjectMod = p.moduleId === ModuleId.PROJECT_DEFINITION
          ? (role === 'ORG_ADMIN' || role === 'ORG_MANAGER')
          : true;
        return {
          moduleId: p.moduleId,
          canView: true,
          canCreate: allowProjectMod,
          canEdit: allowProjectMod,
          canDelete: allowProjectMod,
          canSend: allowProjectMod,
          canApprove: allowProjectMod,
          canReject: allowProjectMod,
          canFinalApprove: role === 'ORG_ADMIN' || role === 'ORG_MANAGER',
        };
      }

      // FULL_ACCESS
      const allowFullProj = p.moduleId === ModuleId.PROJECT_DEFINITION
        ? (role === 'SYSTEM_ADMIN' || role === 'ORG_ADMIN' || role === 'ORG_MANAGER')
        : true;
      return {
        moduleId: p.moduleId,
        canView: true,
        canCreate: allowFullProj,
        canEdit: allowFullProj,
        canDelete: allowFullProj,
        canSend: allowFullProj,
        canApprove: allowFullProj,
        canReject: allowFullProj,
        canFinalApprove: allowFullProj,
      };
    });
  },

  getUserPermissionSummary: (user: SystemUser): {
    visibleCount: number;
    totalCount: number;
    editableCount: number;
    approveCount: number;
    finalApproveCount: number;
    modeLabel: string;
  } => {
    const checkModules = [
      ModuleId.DASHBOARD,
      ModuleId.PROJECT_DEFINITION,
      ModuleId.TECHNICAL_OFFICE,
      ModuleId.CBS_STATEMENTS,
      ModuleId.EXECUTION,
      ModuleId.QUALITY_CONTROL,
      ModuleId.PLANNING,
      ModuleId.HSE,
      ModuleId.HR,
      ModuleId.COMMUNICATIONS,
      ModuleId.DCC_ARCHIVE,
    ];

    let visibleCount = 0;
    let editableCount = 0;
    let approveCount = 0;
    let finalApproveCount = 0;

    checkModules.forEach((mod) => {
      if (SystemAdminService.checkPermission(user.id, mod, 'view')) visibleCount++;
      if (
        SystemAdminService.checkPermission(user.id, mod, 'create') ||
        SystemAdminService.checkPermission(user.id, mod, 'edit')
      ) {
        editableCount++;
      }
      if (SystemAdminService.checkPermission(user.id, mod, 'approve')) approveCount++;
      if (SystemAdminService.checkPermission(user.id, mod, 'finalApprove')) finalApproveCount++;
    });

    let modeLabel = 'سفارشی';
    if (user.role === 'SYSTEM_ADMIN' || user.role === 'ORG_ADMIN') {
      modeLabel = 'دسترسی کامل مدیریتی';
    } else if (finalApproveCount > 0) {
      modeLabel = 'دارای تایید نهایی';
    } else if (approveCount > 0) {
      modeLabel = 'تاییدکننده عملیات';
    } else if (editableCount === 0 && visibleCount > 0) {
      modeLabel = 'فقط مشاهده (ناظر)';
    } else if (editableCount > 0) {
      modeLabel = 'ثبت و ارسال عملیاتی';
    }

    return {
      visibleCount,
      totalCount: checkModules.length,
      editableCount,
      approveCount,
      finalApproveCount,
      modeLabel,
    };
  },

  // --- Users (Org Admins) ---
  getUsers: (): SystemUser[] => {
    const cached = GlobalCacheService.getComputed<SystemUser[]>(
      'sys_users_synced',
      [USER_KEY, 'hamyar_deleted_accounts', 'hamyar_hr_personnel'],
      () => {
        try {
          const parsedRaw = GlobalCacheService.getParsed<any>(USER_KEY, []);
          let users: SystemUser[] = Array.isArray(parsedRaw) ? parsedRaw.map((u: any) => ({ ...u })) : [];
          let modified = false;

          // Filter out permanently deleted accounts (timestamp-aware tombstones)
          try {
            const deletedList = GlobalCacheService.getParsed<any>('hamyar_deleted_accounts', []);
            if (Array.isArray(deletedList) && deletedList.length > 0) {
              const initialCount = users.length;
              users = users.filter(u => {
                const uId = String(u.id || '').trim();
                const uName = (u.username || '').trim().toLowerCase();
                const uUpdatedAt = Number((u as any)?.updatedAt || 0);
                const matchedTombstone = deletedList.find((d: any) =>
                  (d?.id && String(d.id).trim() === uId) ||
                  (d?.username && String(d.username).trim().toLowerCase() === uName)
                );
                if (!matchedTombstone) return true;
                return uUpdatedAt > Number(matchedTombstone.deletedAt || 0);
              });
              if (users.length !== initialCount) {
                modified = true;
              }
            }
          } catch (e) {}

          // Deduplicate ghost / duplicate records with the exact same username
          const seenUsernames = new Map<string, number>();
          const dedupedUsers: SystemUser[] = [];
          users.forEach(u => {
            if (!u.username) return;
            const uNameLower = u.username.trim().toLowerCase();
            if (uNameLower === 'admin') {
              if (!seenUsernames.has('admin')) {
                seenUsernames.set('admin', dedupedUsers.length);
                dedupedUsers.push(u);
              }
              return;
            }
            if (seenUsernames.has(uNameLower)) {
              modified = true;
              const existingIdx = seenUsernames.get(uNameLower)!;
              // Prefer user with linked personnelId or active user
              if (!dedupedUsers[existingIdx].personnelId && u.personnelId) {
                dedupedUsers[existingIdx] = u;
              }
            } else {
              seenUsernames.set(uNameLower, dedupedUsers.length);
              dedupedUsers.push(u);
            }
          });
          users = dedupedUsers;

          // Read HR records for authoritative synchronization (using cached parsed list + O(1) lookup maps)
          const hrParsed = GlobalCacheService.getParsed<any>('hamyar_hr_personnel', []);
          const hrList: any[] = Array.isArray(hrParsed) ? hrParsed : [];

          const norm = (s?: string) => (s || '').replace(/[\u200C\u200B]/g, ' ').trim().toLowerCase();
          const hrById = new Map<string, any>();
          const hrByUserId = new Map<string, any>();
          const hrByCode = new Map<string, any>();
          const hrByOrgName = new Map<string, any>();
          const hrByName = new Map<string, any>();

          for (const p of hrList) {
            if (!p) continue;
            if (p.id && !hrById.has(p.id)) hrById.set(p.id, p);
            if (p.userId && !hrByUserId.has(p.userId)) hrByUserId.set(p.userId, p);
            if (p.personnelCode && !hrByCode.has(p.personnelCode)) hrByCode.set(p.personnelCode, p);
            if (p.fullName) {
              const n = norm(p.fullName);
              if (n) {
                if (p.orgId && !hrByOrgName.has(`${p.orgId}::${n}`)) hrByOrgName.set(`${p.orgId}::${n}`, p);
                if (!hrByName.has(n)) hrByName.set(n, p);
              }
            }
          }

          users.forEach(u => {
            // Authoritative synchronization with linked HR record
            if (hrList.length > 0 && u.orgId !== 'SYSTEM' && u.role !== 'SYSTEM_ADMIN') {
              const cleanCode = (u.username || '').replace(/^user_/i, '').trim();
              const uNormName = u.fullName ? norm(u.fullName) : '';
              const matched =
                (u.personnelId ? hrById.get(u.personnelId) : undefined) ??
                (u.id ? hrByUserId.get(u.id) : undefined) ??
                (u.username ? hrByCode.get(u.username) ?? hrByCode.get(cleanCode) : undefined) ??
                (uNormName && u.orgId ? hrByOrgName.get(`${u.orgId}::${uNormName}`) : undefined) ??
                (uNormName ? hrByName.get(uNormName) : undefined);
              if (matched) {
                if (!u.personnelId) {
                  u.personnelId = matched.id;
                  modified = true;
                }
                if (matched.orgId && u.orgId !== matched.orgId) {
                  u.orgId = matched.orgId;
                  modified = true;
                }
                if (matched.jobLevel && u.jobLevel !== matched.jobLevel) {
                  u.jobLevel = matched.jobLevel;
                  modified = true;
                }
                if (matched.jobTitle && u.jobTitle !== matched.jobTitle) {
                  u.jobTitle = matched.jobTitle;
                  modified = true;
                }
                if (matched.department && u.department !== matched.department) {
                  u.department = matched.department;
                  modified = true;
                }
                if ((matched.photo || undefined) !== (u.avatar || undefined)) {
                  u.avatar = matched.photo;
                  modified = true;
                }
                if (matched.signature && u.signature !== matched.signature) {
                  u.signature = matched.signature;
                  modified = true;
                }
              }
            }

            if ((u.jobLevel || '').trim() === 'سرپرست کارگاه (مسئول پروژه)') {
              u.jobLevel = 'سرپرست کارگاه';
              modified = true;
            }

            if (!u.signature) {
              u.signature = generateUserDefaultSignature(u.fullName || u.username);
              modified = true;
            }

            if (u.password || u.securityCode) {
              (u as any).hasPassword = Boolean(u.password || (u as any).hasPassword);
              (u as any).hasSecurityCode = Boolean(u.securityCode || (u as any).hasSecurityCode);
              u.password = '';
              u.securityCode = '';
              modified = true;
            }
          });
          if (modified && users.length > 0) {
            try {
              localStorage.setItem(USER_KEY, JSON.stringify(users));
            } catch (e) {}
          }
          return users;
        } catch (e) {
          console.warn('Error reading users from storage:', e);
          return [];
        }
      }
    );
    return cached.slice();
  },

  getCurrentUser: (): SystemUser | null => {
    const cached = GlobalCacheService.getComputed<SystemUser | null>(
      'sys_current_user',
      [USER_KEY, 'hamyar_deleted_accounts', 'hamyar_hr_personnel'],
      () => {
        try {
          const username = sessionStorage.getItem('current_username') || localStorage.getItem('current_username');
          if (!username) return null;
          if (username === 'admin') {
            return {
              id: 'admin',
              username: 'admin',
              fullName: 'مدیر سیستم',
              role: 'SYSTEM_ADMIN',
              isActive: true,
              orgId: 'SYSTEM',
              jobLevel: 'مدیر ارشد سازمان',
              jobTitle: 'مدیر کل سامانه',
              password: '',
              projectIds: [],
              permissions: [],
              signature: generateUserDefaultSignature('مدیر سیستم')
            };
          }
          // Check if user is in deleted accounts blacklist
          try {
            const deletedList = GlobalCacheService.getParsed<any>('hamyar_deleted_accounts', []);
            if (Array.isArray(deletedList) && deletedList.some((d: any) => (d.username || '').toLowerCase() === username.trim().toLowerCase())) {
              return null;
            }
          } catch {}

          const users = SystemAdminService.getUsers();
          const user = users.find(u => u.username.trim().toLowerCase() === username.trim().toLowerCase()) || null;
          if (!user || user.isActive === false) return null;
          const resolvedUser: SystemUser = { ...user };
          if (resolvedUser.orgId && resolvedUser.orgId !== 'SYSTEM') {
            const storedOrg = sessionStorage.getItem('user_org_id') || localStorage.getItem('user_org_id');
            if (storedOrg !== resolvedUser.orgId) {
              try {
                localStorage.setItem('user_org_id', resolvedUser.orgId);
                sessionStorage.setItem('user_org_id', resolvedUser.orgId);
              } catch {}
            }
          }
          if ((resolvedUser.jobLevel || '').trim() === 'سرپرست کارگاه (مسئول پروژه)') {
            resolvedUser.jobLevel = 'سرپرست کارگاه';
          }
          if (!resolvedUser.signature) {
            resolvedUser.signature = generateUserDefaultSignature(resolvedUser.fullName || resolvedUser.username);
          }
          return resolvedUser;
        } catch (e) {
          console.warn('Error reading current user from storage:', e);
          return null;
        }
      },
      ['current_username', 'user_org_id', 'user_role']
    );
    return cached ? { ...cached } : null;
  },

  saveUser: (user: SystemUser) => {
    // 0. Pre-sync with HR Personnel if linked
    try {
      const hrData = localStorage.getItem('hamyar_hr_personnel');
      if (hrData) {
        const hrList = JSON.parse(hrData);
        const norm = (s?: string) => (s || '').replace(/[\u200C\u200B]/g, ' ').trim().toLowerCase();
        const cleanCode = (user.username || '').replace(/^user_/i, '').trim();
        const matchedPersonnel =
          (user.personnelId ? hrList.find((p: any) => p.id === user.personnelId) : undefined) ??
          (user.id ? hrList.find((p: any) => p.userId && p.userId === user.id) : undefined) ??
          (user.username ? hrList.find((p: any) => p.personnelCode && (p.personnelCode === user.username || p.personnelCode === cleanCode)) : undefined) ??
          (user.fullName ? hrList.find((p: any) => p.fullName && norm(p.fullName) === norm(user.fullName) && (!user.orgId || p.orgId === user.orgId)) : undefined) ??
          (user.fullName ? hrList.find((p: any) => p.fullName && norm(p.fullName) === norm(user.fullName)) : undefined);
        if (matchedPersonnel) {
          if (!user.personnelId) user.personnelId = matchedPersonnel.id;
          // Strictly force user orgId to match the personnel's organization
          if (matchedPersonnel.orgId) {
            user.orgId = matchedPersonnel.orgId;
          }
          user.fullName = matchedPersonnel.fullName;
          user.jobLevel = matchedPersonnel.jobLevel;
          user.jobTitle = matchedPersonnel.jobTitle || '';
          user.department = matchedPersonnel.department || '';
          user.avatar = matchedPersonnel.photo;
          if (matchedPersonnel.signature) {
            user.signature = matchedPersonnel.signature;
          }
          if ((!user.projectIds || user.projectIds.length === 0) && matchedPersonnel.projectIds?.length > 0) {
            user.projectIds = matchedPersonnel.projectIds.map(String);
          }
        }
      }
    } catch (e) {}

    if ((user.jobLevel || '').trim() === 'سرپرست کارگاه (مسئول پروژه)') {
      user = { ...user, jobLevel: 'سرپرست کارگاه' };
    }

    const users = SystemAdminService.getUsers();
    const index = users.findIndex(u => u.id === user.id);
    const isNewUser = index < 0;
    
    // 1. Validate Organization
    const orgs = SystemAdminService.getOrganizations();
    const targetOrg = orgs.find(o => o.id === user.orgId);
    if (!targetOrg) {
      throw new Error('سازمان انتخاب شده وجود ندارد.');
    }
    if (!targetOrg.isActive) {
      throw new Error('سازمان انتخاب شده غیرفعال است. امکان ساخت کاربر برای سازمان غیرفعال وجود ندارد.');
    }

    // 1.1 Validate Mandatory Linkage to HR Personnel (Only required when creating a NEW user)
    if (user.orgId !== 'SYSTEM' && user.role !== 'SYSTEM_ADMIN') {
      if (isNewUser && !user.personnelId) {
        throw new Error('تعریف کاربر جدید بدون انتساب به پرسنل ثبت‌شده در منابع انسانی مجاز نیست. لطفاً ابتدا پرسنل را در بخش کارگزینی ثبت کنید.');
      }
      if (user.personnelId) {
        try {
          const hrData = localStorage.getItem('hamyar_hr_personnel');
          const hrList = hrData ? JSON.parse(hrData) : [];
          const matchedPersonnel = hrList.find((p: any) => p.id === user.personnelId);
          if (matchedPersonnel) {
            // Ensure accurate synchronization of user profile with HR record
            user.fullName = matchedPersonnel.fullName;
            user.jobLevel = matchedPersonnel.jobLevel;
            user.jobTitle = matchedPersonnel.jobTitle || '';
            user.department = matchedPersonnel.department || '';
            user.avatar = matchedPersonnel.photo;
            if (matchedPersonnel.orgId) {
              user.orgId = matchedPersonnel.orgId;
            }
            if (matchedPersonnel.signature) {
              user.signature = matchedPersonnel.signature;
            }
          } else if (isNewUser) {
            throw new Error('پرسنل متناظر در پرونده‌های کارگزینی منابع انسانی یافت نشد.');
          }
        } catch (err: any) {
          if (err.message && err.message.includes('کارگزینی')) throw err;
        }
      }
    }

    // 2. Validate Unique Username
    const targetUsername = user.username.trim().toLowerCase();
    const existingUser = users.find(u => u.username.trim().toLowerCase() === targetUsername && String(u.id) !== String(user.id));
    if (existingUser) {
      if (existingUser.username.toLowerCase() === 'admin') {
        throw new Error('نام کاربری admin برای مدیر کل سیستم رزرو شده است و قابل استفاده نمی‌باشد.');
      }

      let hrPersonnelList: any[] = [];
      try {
        const hrData = localStorage.getItem('hamyar_hr_personnel');
        if (hrData) hrPersonnelList = JSON.parse(hrData);
      } catch {}
      
      // Case A: The account belongs to the exact personnel record being registered or linked
      const isForCurrentPersonnel = user.personnelId && (
        existingUser.personnelId === user.personnelId ||
        hrPersonnelList.some(p => p.id === user.personnelId && (
          p.userId === existingUser.id || 
          (p.personnelCode && p.personnelCode.trim().toLowerCase() === targetUsername)
        ))
      );

      if (isForCurrentPersonnel) {
        // Reuse and update this user account
        user.id = existingUser.id;
      } else {
        // Case B: Check if ANY OTHER active employee in HR is currently using this account
        const otherActivePersonnel = hrPersonnelList.find(p => 
          p.id !== user.personnelId && 
          p.employmentStatus === 'ACTIVE' && 
          (p.id === existingUser.personnelId || p.userId === existingUser.id)
        );

        // Check if existingUser was recorded in deleted accounts blacklist
        let isMarkedDeleted = false;
        try {
          const delRaw = localStorage.getItem('hamyar_deleted_accounts');
          if (delRaw) {
            const delList = JSON.parse(delRaw);
            if (Array.isArray(delList)) {
              isMarkedDeleted = delList.some((d: any) => 
                (d.username || '').toLowerCase() === targetUsername || 
                String(d.id || '') === String(existingUser.id)
              );
            }
          }
        } catch {}

        if (!otherActivePersonnel || isMarkedDeleted || !existingUser.isActive) {
          // The old account is an orphaned record, marked deleted, inactive, or not bound to any active employee.
          // Clean it up so the new account can freely take this username!
          const purgeIdx = users.findIndex(u => String(u.id) === String(existingUser.id));
          if (purgeIdx >= 0) {
            users.splice(purgeIdx, 1);
          }
        } else {
          throw new Error(`این نام کاربری قبلاً برای «${otherActivePersonnel.fullName || existingUser.fullName}» در سامانه ثبت شده است.`);
        }
      }
    }

    // 3. Validate ORG_ADMIN uniqueness per org and project
    if (user.role === 'ORG_ADMIN') {
      const userProjectIds = (user.projectIds || []).map(String);
      const existingOrgAdmin = users.find(u => {
        if (u.id === user.id || u.orgId !== user.orgId || u.role !== 'ORG_ADMIN' || !u.isActive) return false;
        const uProjects = (u.projectIds || []).map(String);
        if (userProjectIds.length === 0 && uProjects.length === 0) return true;
        if (userProjectIds.length > 0 && uProjects.length > 0) {
          return userProjectIds.some(pid => uProjects.includes(pid));
        }
        return false;
      });
      if (existingOrgAdmin) {
        const matchingPid = userProjectIds.find(pid => (existingOrgAdmin.projectIds || []).map(String).includes(pid));
        const projName = matchingPid ? SystemAdminService.getProjects().find(p => String(p.id) === String(matchingPid))?.name : '';
        throw new Error(`برای این سازمان${projName ? ` در پروژه «${projName}»` : ''} قبلاً کاربر «${existingOrgAdmin.fullName}» به عنوان مدیر پروژه (ادمین سازمان) ثبت شده است. برای هر پروژه در هر سازمان تنها یک مدیر پروژه مجاز است.`);
      }
    }

    const currentUserRole = SystemAdminService.getCurrentUser()?.role || localStorage.getItem('user_role');
    const currentUserObj = SystemAdminService.getCurrentUser();

    // 3.1 Validate ORG_MANAGER (سرپرست کارگاه) uniqueness per org (Only 1 Workshop Supervisor allowed per organization, bypassed for SYSTEM_ADMIN)
    const isTargetWorkshopSupervisor =
      user.role === 'ORG_MANAGER' ||
      user.jobLevel === 'سرپرست کارگاه' ||
      user.jobLevel === 'سرپرست کارگاه (مسئول پروژه)';

    if (isTargetWorkshopSupervisor && currentUserRole !== 'SYSTEM_ADMIN') {
      const existingWorkshopSupervisor = users.find(u => {
        if (String(u.id) === String(user.id) || u.orgId !== user.orgId || !u.isActive) return false;
        return u.role === 'ORG_MANAGER' || u.jobLevel === 'سرپرست کارگاه' || u.jobLevel === 'سرپرست کارگاه (مسئول پروژه)';
      });

      if (existingWorkshopSupervisor) {
        // Check if existingWorkshopSupervisor is only an unlinked built-in seed account (e.g., peyman/ahmad/reza) without an HR dossier
        let hrPersonnelList: any[] = [];
        try {
          const hrRaw = localStorage.getItem('hamyar_hr_personnel');
          if (hrRaw) hrPersonnelList = JSON.parse(hrRaw);
        } catch {}

        const isLinkedToHR = Boolean(
          (existingWorkshopSupervisor.personnelId && hrPersonnelList.some((p: any) => p.id === existingWorkshopSupervisor.personnelId)) ||
          hrPersonnelList.some((p: any) => p.userId === existingWorkshopSupervisor.id)
        );
        const isUnlinkedSeedSupervisor =
          !isLinkedToHR && ['peyman', 'ahmad', 'reza'].includes(String(existingWorkshopSupervisor.id));

        if (isUnlinkedSeedSupervisor && user.personnelId) {
          // Automatically deactivate the unlinked demo seed supervisor so the Project Manager's real HR-registered supervisor can be activated
          existingWorkshopSupervisor.isActive = false;
        } else {
          throw new Error(`برای این سازمان قبلاً کاربر «${existingWorkshopSupervisor.fullName || existingWorkshopSupervisor.username}» به عنوان سرپرست کارگاه ثبت شده است. مدیر پروژه حداکثر می‌تواند یک سرپرست کارگاه تعریف نماید.`);
        }
      }
    }

    // 3.2 Restrict Workshop Supervisor from modifying their own account or senior accounts
    const isCurrentUserProjectManager =
      currentUserRole === 'SYSTEM_ADMIN' ||
      currentUserRole === 'ORG_ADMIN' ||
      currentUserObj?.jobLevel === 'مدیر پروژه' ||
      currentUserObj?.jobLevel === 'مدیر ارشد سازمان' ||
      currentUserObj?.jobTitle === 'مدیر پروژه' ||
      currentUserObj?.jobTitle === 'مدیر ارشد سازمان';

    const isWorkshopSupervisor =
      !isCurrentUserProjectManager && (
        currentUserRole === 'ORG_MANAGER' ||
        currentUserObj?.jobLevel === 'سرپرست کارگاه' ||
        currentUserObj?.jobLevel === 'سرپرست کارگاه (مسئول پروژه)' ||
        currentUserObj?.jobTitle === 'سرپرست کارگاه'
      );

    if (isWorkshopSupervisor && currentUserRole !== 'SYSTEM_ADMIN') {
      if (user.id === currentUserObj?.id || user.username.trim().toLowerCase() === currentUserObj?.username.trim().toLowerCase()) {
        throw new Error('سرپرست کارگاه مجاز به ویرایش یا تغییر حساب کاربری خود نمی‌باشد.');
      }
      if (user.role === 'ORG_ADMIN' || user.jobLevel === 'مدیر پروژه' || user.jobLevel === 'مدیر ارشد سازمان') {
        throw new Error('سرپرست کارگاه مجاز به ویرایش حساب کاربری مدیر پروژه نمی‌باشد.');
      }
      if (user.role === 'ORG_MANAGER' || user.jobLevel === 'سرپرست کارگاه' || user.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') {
        throw new Error('تعریف یا تغییر نقش سرپرست کارگاه فقط در اختیار مدیر پروژه یا مدیر کل سیستم است.');
      }
    }

    // Restrict editing or creating ORG_ADMIN user accounts to SYSTEM_ADMIN
    const currentIndex = users.findIndex(u => String(u.id) === String(user.id));
    if ((currentIndex >= 0 && users[currentIndex].role === 'ORG_ADMIN') || (currentIndex < 0 && user.role === 'ORG_ADMIN')) {
      if (currentUserRole !== 'SYSTEM_ADMIN') {
        throw new Error('تعریف، ویرایش یا تغییر دسترسی‌های کاربر مدیر ارشد سازمان (مدیر پروژه) فقط توسط مدیر کل سیستم امکان‌پذیر است.');
      }
    }

    const isStatusUpdateOnly = currentIndex >= 0 && users[currentIndex].role === user.role && JSON.stringify(users[currentIndex].projectIds) === JSON.stringify(user.projectIds);

    if (user.role !== 'SYSTEM_ADMIN' && !isStatusUpdateOnly) {
        if (user.projectIds && user.projectIds.length > 0) {
            for (const projectId of user.projectIds) {
                const canManagerAssign = isCurrentUserProjectManager ||
                                        currentUserRole === 'ORG_MANAGER' ||
                                        SystemAdminService.canUserAccessProject(projectId, currentUserObj);

                if (canManagerAssign) {
                    // Automatically ensure organization has access to this project
                    SystemAdminService.ensureOrgHasProjectAccess(user.orgId, projectId);
                } else {
                    try {
                        SystemAdminService.assertOrgHasProjectAccess(user.orgId, projectId);
                    } catch (e) {
                        throw new Error(`پروژه انتخاب شده (ID: ${projectId}) به این سازمان تخصیص داده نشده است.`);
                    }
                }
            }
        } else {
            const orgAvailableProjects = SystemAdminService.getAssignedProjectsForOrg(user.orgId);
            if (user.role === 'ORG_MANAGER' && orgAvailableProjects.length > 0) {
                // Auto-assign organization's projects to Workshop Supervisor if none selected
                user.projectIds = orgAvailableProjects.map(String);
            } else if ((user.role === 'ORG_USER' || user.role === 'USER') && orgAvailableProjects.length > 0) {
                // Require at least one project ONLY when projects actually exist for this organization
                throw new Error('انتخاب حداقل یک پروژه برای کاربر الزامی است.');
            }
        }
    }

    // Normalize permissions so dependencies (view/approve/finalApprove) remain consistent
    if (Array.isArray(user.permissions) && user.permissions.length > 0) {
      user = {
        ...user,
        permissions: user.permissions.map((p) => SystemAdminService.normalizeModulePermission(p)),
      };
    }

    const prevIdx = users.findIndex(u => String(u.id) === String(user.id));
    const prevRecord = prevIdx >= 0 ? users[prevIdx] : undefined;
    const hadSecCode = Boolean(
      (user.securityCode && String(user.securityCode).trim() !== '') ||
      (user as any).hasSecurityCode ||
      (prevRecord as any)?.hasSecurityCode
    );
    user = {
      ...user,
      password: '',
      securityCode: '',
      updatedAt: Date.now()
    };
    (user as any).hasPassword = true;
    if (hadSecCode) {
      (user as any).hasSecurityCode = true;
    }

    // Recompute index safely after any deduplication/purge above
    const finalIndex = users.findIndex(u => String(u.id) === String(user.id));
    const previousUserSnapshot = finalIndex >= 0 ? users[finalIndex] : undefined;
    if (finalIndex >= 0) {
      users[finalIndex] = user;
    } else {
      users.push(user);
    }
    safeSetStorage(USER_KEY, users);

    // Remove from deleted accounts blacklist if re-registered
    try {
      const delRaw = localStorage.getItem('hamyar_deleted_accounts');
      if (delRaw) {
        const delList = JSON.parse(delRaw);
        if (Array.isArray(delList)) {
          const updatedDelList = delList.filter((d: any) => (d.username || '').toLowerCase() !== targetUsername && String(d.id || '') !== String(user.id));
          localStorage.setItem('hamyar_deleted_accounts', JSON.stringify(updatedDelList));
        }
      }
    } catch (e) {}

    // Sync with HR Personnel bidirectionally if linked
    if (user.personnelId || user.id) {
      try {
        const hrData = localStorage.getItem('hamyar_hr_personnel');
        if (hrData) {
          const hrList = JSON.parse(hrData);
          if (Array.isArray(hrList)) {
            let hrChanged = false;
            hrList.forEach((p: any) => {
              if (user.personnelId && p.userId === user.id && p.id !== user.personnelId) {
                p.userId = undefined;
                hrChanged = true;
              }
              if (p.id === user.personnelId || (!user.personnelId && user.id && p.userId === user.id)) {
                p.userId = user.id;
                if (user.projectIds && user.projectIds.length > 0) {
                  const currentPids = (p.projectIds && p.projectIds.length > 0) ? p.projectIds.map(String) : (p.projectId ? [String(p.projectId)] : []);
                  const merged = Array.from(new Set([...currentPids, ...user.projectIds.map(String)]));
                  p.projectIds = merged;
                  if (!p.projectId && merged.length > 0) p.projectId = merged[0];
                }
                hrChanged = true;
              }
            });
            if (hrChanged) {
              safeSetStorage('hamyar_hr_personnel', hrList);
            }
          }
        }
      } catch (e) {
        console.warn('Could not link user to HR personnel record:', e);
      }
    }

    try {
      window.dispatchEvent(new Event('user-changed'));
      window.dispatchEvent(new Event('users-updated'));
      window.dispatchEvent(new Event('hr-personnel-updated'));
      window.dispatchEvent(new Event('hamyar_request_immediate_sync'));
    } catch (e) {}
    void DatabaseBackupService.flushPendingSync([
      USER_KEY,
      'hamyar_hr_personnel',
      'hamyar_deleted_accounts',
      ACCESS_KEY
    ]).catch(() => {});

    SystemAdminService.addAuditLog({
      action: isNewUser ? 'CREATE_USER' : 'UPDATE_USER',
      details: `${isNewUser ? 'تعریف کاربر جدید' : 'به‌روزرسانی اطلاعات کاربر'} ${user.fullName || user.username} (${user.username})`,
      source: 'مدیریت کاربران سیستم',
      sourceType: 'ADMIN'
    });

    // Record granular permission matrix changes when permissions are updated
    try {
      const prevPerms = previousUserSnapshot?.permissions || [];
      const nextPerms = user.permissions || [];
      if (previousUserSnapshot && JSON.stringify(prevPerms) !== JSON.stringify(nextPerms)) {
        const permLabels: Record<string, string> = {
          canView: 'مشاهده',
          canCreate: 'ایجاد',
          canEdit: 'ویرایش',
          canDelete: 'حذف',
          canSend: 'ارسال',
          canApprove: 'تایید',
          canReject: 'رد/عودت',
          canFinalApprove: 'تایید نهایی',
        };
        const changedModules: string[] = [];
        const allModuleIds = Array.from(new Set([
          ...prevPerms.map(p => p.moduleId),
          ...nextPerms.map(p => p.moduleId),
        ]));
        allModuleIds.forEach((mId) => {
          const prevP = prevPerms.find(p => p.moduleId === mId);
          const nextP = nextPerms.find(p => p.moduleId === mId);
          const diffs: string[] = [];
          Object.keys(permLabels).forEach((k) => {
            const oldVal = Boolean((prevP as any)?.[k]);
            const newVal = Boolean((nextP as any)?.[k]);
            if (oldVal !== newVal) {
              diffs.push(`${permLabels[k]}:${newVal ? 'فعال' : 'غیرفعال'}`);
            }
          });
          if (diffs.length > 0) {
            changedModules.push(`${mId} (${diffs.join('، ')})`);
          }
        });
        if (changedModules.length > 0) {
          SystemAdminService.addAuditLog({
            action: 'PERMISSION_MATRIX_UPDATE',
            details: `تغییر ماتریس دسترسی کاربر ${user.fullName || user.username} (${user.username}) — ${changedModules.slice(0, 4).join(' | ')}${changedModules.length > 4 ? ` و ${changedModules.length - 4} ماژول دیگر` : ''}`,
            source: 'ماتریس ریز دسترسی',
            sourceType: 'PERMISSION'
          });
        }
      }
    } catch {}
  },

  getUsersByOrg: (orgId: string): SystemUser[] => {
    return SystemAdminService.getUsers().filter(u => u.orgId === orgId);
  },

  getUsersDetailed: (): Array<{user: SystemUser, org?: Organization}> => {
    const users = SystemAdminService.getUsers();
    const orgs = SystemAdminService.getOrganizations();
    return users.map(user => ({
      user,
      org: orgs.find(o => o.id === user.orgId)
    }));
  },

  deleteUser: (id: string, options?: { deletePersonnel?: boolean; skipPersonnelUnlink?: boolean }) => {
    const users = SystemAdminService.getUsers();
    const target = users.find(u => String(u.id) === String(id) || u.username.trim().toLowerCase() === String(id).trim().toLowerCase());
    
    if (!target) {
        // Even if not found by exact id, filter any user matching id as username or id
        const cleanUsers = users.filter(u => String(u.id) !== String(id) && u.username.trim().toLowerCase() !== String(id).trim().toLowerCase());
        localStorage.setItem(USER_KEY, JSON.stringify(cleanUsers));
        return;
    }

    if (target.username.toLowerCase() === 'admin') {
        throw new Error('حذف مدیر سیستم مجاز نیست');
    }

    const currentUser = SystemAdminService.getCurrentUser();
    const currentUserRole = currentUser?.role || localStorage.getItem('user_role');

    const targetId = String(target.id);
    const targetUsername = target.username.trim().toLowerCase();

    // Prevent self-deletion
    if (targetId === currentUser?.id || targetUsername === currentUser?.username.trim().toLowerCase()) {
        throw new Error('حذف حساب کاربری خودتان امکان‌پذیر نمی‌باشد.');
    }

    if (target.role === 'ORG_ADMIN') {
        if (currentUserRole !== 'SYSTEM_ADMIN') {
            throw new Error('حذف کاربر مدیر ارشد سازمان (مدیر پروژه) فقط توسط مدیر کل سیستم امکان‌پذیر است.');
        }
    }

    // Workshop Supervisor restrictions
    const isWorkshopSupervisor = currentUserRole === 'ORG_MANAGER' || 
      currentUser?.jobLevel === 'سرپرست کارگاه' || currentUser?.jobLevel === 'سرپرست کارگاه (مسئول پروژه)' ||
      currentUser?.jobTitle === 'سرپرست کارگاه';

    if (isWorkshopSupervisor && currentUserRole !== 'SYSTEM_ADMIN') {
      if (target.role === 'ORG_MANAGER' || target.jobLevel === 'سرپرست کارگاه' || target.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') {
        throw new Error('حذف حساب سرپرست کارگاه فقط در اختیار مدیر پروژه یا مدیر کل سیستم است.');
      }
    }

    // Remove ALL records matching this user ID or username
    const nextUsers = users.filter(u => 
      String(u.id) !== targetId && 
      String(u.id) !== String(id) && 
      u.username.trim().toLowerCase() !== targetUsername &&
      u.username.trim().toLowerCase() !== String(id).trim().toLowerCase()
    );
    localStorage.setItem(USER_KEY, JSON.stringify(nextUsers));

    // Record in deleted accounts blacklist BEFORE touching HR (deduped by id/username)
    try {
      const deletedRaw = localStorage.getItem('hamyar_deleted_accounts');
      const deletedList: any[] = deletedRaw ? JSON.parse(deletedRaw) : [];
      const filteredDel = (Array.isArray(deletedList) ? deletedList : []).filter(
        d => String(d?.id || '') !== targetId && (d?.username || '').toLowerCase() !== targetUsername
      );
      filteredDel.push({
        id: targetId,
        username: targetUsername,
        deletedAt: Date.now()
      });
      localStorage.setItem('hamyar_deleted_accounts', JSON.stringify(filteredDel.slice(-500)));
    } catch (e) {}

    // Either delete linked HR Personnel cleanly (and record personnel tombstone) OR unlink userId
    let alsoDeletedPersonnel = false;
    if (!options?.skipPersonnelUnlink) {
      try {
        const hrData = localStorage.getItem('hamyar_hr_personnel');
        if (hrData) {
          const hrList: any[] = JSON.parse(hrData);
          if (Array.isArray(hrList)) {
            const isLinkedMatch = (p: any) =>
              String(p.userId) === targetId ||
              String(p.userId) === String(id) ||
              (target.personnelId && String(p.id) === String(target.personnelId)) ||
              (p.personnelCode && p.personnelCode.toLowerCase() === targetUsername);

            if (options?.deletePersonnel) {
              const toRemove = hrList.filter(isLinkedMatch);
              if (toRemove.length > 0) {
                const delPersRaw = localStorage.getItem('hamyar_deleted_personnel');
                const delPersList: any[] = delPersRaw ? JSON.parse(delPersRaw) : [];
                const nowTs = Date.now();
                toRemove.forEach((p: any) => {
                  delPersList.push({
                    id: String(p.id),
                    personnelCode: String(p.personnelCode || ''),
                    nationalCode: String(p.nationalCode || ''),
                    fullName: p.fullName,
                    deletedAt: nowTs
                  });
                });
                localStorage.setItem('hamyar_deleted_personnel', JSON.stringify(delPersList.slice(-500)));
                const remainingHr = hrList.filter(p => !isLinkedMatch(p));
                localStorage.setItem('hamyar_hr_personnel', JSON.stringify(remainingHr));
                alsoDeletedPersonnel = true;
              }
            } else {
              let hrChanged = false;
              hrList.forEach((p: any) => {
                if (isLinkedMatch(p)) {
                  p.userId = undefined;
                  hrChanged = true;
                }
              });
              if (hrChanged) {
                localStorage.setItem('hamyar_hr_personnel', JSON.stringify(hrList));
              }
            }
          }
        }
      } catch (e) {}
    }

    // TERMINATE ACTIVE SESSION IMMEDIATELY IF LOGGED IN
    const curUsername = (localStorage.getItem('current_username') || sessionStorage.getItem('current_username') || '').trim().toLowerCase();
    if (curUsername === targetUsername || curUsername === targetId) {
      localStorage.removeItem('hamyar_session');
      localStorage.removeItem('hamyar_session_token');
      localStorage.removeItem('current_username');
      localStorage.removeItem('user_role');
      localStorage.removeItem('user_org_id');
      sessionStorage.clear();
      localStorage.setItem('login_error', 'حساب کاربری شما توسط مدیر سازمان حذف شده است و دسترسی شما به سامانه مسدود گردید.');
      window.dispatchEvent(new CustomEvent('hamyar_force_logout', { detail: { reason: 'حساب کاربری حذف گردید.' } }));
    }

    // Dispatch global events for real-time reactivity + immediate server sync
    window.dispatchEvent(new CustomEvent('hamyar_user_deleted', { detail: { id: targetId, username: targetUsername } }));
    window.dispatchEvent(new Event('users-updated'));
    window.dispatchEvent(new Event('hr-personnel-updated'));
    window.dispatchEvent(new Event('user-changed'));
    window.dispatchEvent(new Event('hamyar_request_immediate_sync'));
    void DatabaseBackupService.flushPendingSync([
      USER_KEY,
      'hamyar_hr_personnel',
      'hamyar_deleted_accounts',
      'hamyar_deleted_personnel'
    ]).catch(() => {});

    SystemAdminService.addAuditLog({
      action: 'DELETE_USER',
      details: `حذف حساب کاربری ${target.fullName || target.username} (${target.username})${alsoDeletedPersonnel ? ' به همراه حذف پرونده پرسنلی متناظر' : ''} و مسدودسازی کلیه دسترسی‌ها`,
      source: 'مدیریت کاربران سیستم',
      sourceType: 'ADMIN'
    });
  },

  deleteAllUsers: (orgId?: string) => {
    const currentUser = SystemAdminService.getCurrentUser();
    const currentUserRole = currentUser?.role || localStorage.getItem('user_role');
    if (currentUserRole !== 'SYSTEM_ADMIN') {
      throw new Error('حذف کلیه کاربران فقط توسط مدیر کل سیستم امکان‌پذیر است.');
    }

    const currentUsername = currentUser?.username || localStorage.getItem('current_username') || 'admin';
    const users = SystemAdminService.getUsers();

    let remainingUsers: SystemUser[] = [];
    let removedUsers: SystemUser[] = [];

    if (orgId && orgId !== 'ALL') {
      remainingUsers = users.filter(u => {
        if (u.username === 'admin' || u.username === currentUsername) return true;
        return u.orgId !== orgId;
      });
      removedUsers = users.filter(u => u.username !== 'admin' && u.username !== currentUsername && u.orgId === orgId);
    } else {
      remainingUsers = users.filter(u => u.username === 'admin' || u.username === currentUsername);
      removedUsers = users.filter(u => u.username !== 'admin' && u.username !== currentUsername);
    }

    // Record deleted accounts tombstones
    try {
      const deletedRaw = localStorage.getItem('hamyar_deleted_accounts');
      const deletedList: any[] = deletedRaw ? JSON.parse(deletedRaw) : [];
      const nowTs = Date.now();
      removedUsers.forEach(u => {
        deletedList.push({
          id: String(u.id),
          username: (u.username || '').trim().toLowerCase(),
          deletedAt: nowTs
        });
      });
      localStorage.setItem('hamyar_deleted_accounts', JSON.stringify(deletedList.slice(-500)));
    } catch {}

    localStorage.setItem(USER_KEY, JSON.stringify(remainingUsers));

    // Unlink HR Personnel
    try {
      const hrData = localStorage.getItem('hamyar_hr_personnel');
      if (hrData) {
        const hrList = JSON.parse(hrData);
        const remainingUserIds = new Set(remainingUsers.map(u => u.id));
        hrList.forEach((p: any) => {
          if (p.userId && !remainingUserIds.has(p.userId)) {
            p.userId = undefined;
          }
        });
        localStorage.setItem('hamyar_hr_personnel', JSON.stringify(hrList));
      }
    } catch (e) {}

    try {
      window.dispatchEvent(new Event('users-updated'));
      window.dispatchEvent(new Event('hr-personnel-updated'));
      window.dispatchEvent(new Event('hamyar_request_immediate_sync'));
    } catch {}
    void DatabaseBackupService.flushPendingSync([
      USER_KEY,
      'hamyar_hr_personnel',
      'hamyar_deleted_accounts'
    ]).catch(() => {});

    SystemAdminService.addAuditLog({
      action: 'DELETE_ALL_USERS',
      details: orgId && orgId !== 'ALL'
        ? `حذف تمامی کاربران سازمان (ID: ${orgId}) توسط مدیر کل سیستم`
        : 'حذف تمامی کاربران ایجادشده در سامانه توسط مدیر کل سیستم',
      source: 'مدیریت کاربران',
      sourceType: 'SYSTEM'
    });
  },

  changePassword: async (_username: string, oldPass: string, newPass: string): Promise<void> => {
      if (!oldPass || !newPass) {
          throw new Error('رمز عبور فعلی و رمز عبور جدید الزامی هستند.');
      }
      if (newPass.length < 6) {
          throw new Error('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.');
      }
      const res = await DatabaseBackupService.changePasswordOnServer(oldPass, newPass);
      if (!res.success) {
          throw new Error(res.error || 'خطا در تغییر رمز عبور.');
      }
  },

  resetPassword: async (targetUserId: string, newPass: string, adminRole: string, adminOrgId?: string): Promise<void> => {
      const users = SystemAdminService.getUsers();
      const targetUser = users.find(u => u.id === targetUserId);

      if (!targetUser) {
          throw new Error('کاربر مورد نظر یافت نشد.');
      }

      if (adminRole === 'SYSTEM_ADMIN') {
          // System Admin can reset anyone
      } else if (adminRole === 'ORG_ADMIN' || adminRole === 'ORG_MANAGER') {
          if (targetUser.role === 'ORG_ADMIN' || targetUser.role === 'SYSTEM_ADMIN') {
              throw new Error('تغییر رمز عبور کاربر مدیر ارشد سازمان فقط توسط مدیر کل سیستم امکان‌پذیر است.');
          }
          if (targetUser.orgId !== adminOrgId) {
              throw new Error('شما مجاز به تغییر رمز عبور این کاربر نیستید.');
          }
          if (adminRole === 'ORG_MANAGER' && targetUser.role !== 'ORG_USER' && targetUser.jobLevel !== 'سرپرست واحد') {
              throw new Error('شما مجاز به تغییر رمز عبور این کاربر نیستید.');
          }
      } else {
          throw new Error('شما دسترسی لازم برای این عملیات را ندارید.');
      }

      const res = await DatabaseBackupService.resetPasswordOnServer(targetUser.id, targetUser.username, newPass);
      if (!res.success) {
          throw new Error(res.error || 'خطا در تغییر رمز عبور کاربر.');
      }
  },

  verifyAndResetPassword: async (username: string, fullName: string, securityCode: string, newPass: string): Promise<void> => {
      const res = await DatabaseBackupService.forgotPasswordOnServer(username, fullName, securityCode, newPass);
      if (!res.success) {
          throw new Error(res.error || 'مشخصات وارد شده یا کد امنیتی نادرست است.');
      }
  },

  // --- Seed Data ---
  seedData: () => {
    const SEED_FLAG_KEY = 'system_admin_seed_initialized_v7';
    if (isSystemInitializedOrWiped() || localStorage.getItem(SEED_FLAG_KEY)) {
      if ((import.meta as any).env.DEV) {
        console.log('[SystemAdminService] Seed v7 already initialized or system wiped. Skipping.');
      }
      return;
    }

    if ((import.meta as any).env.DEV) {
      console.log('[SystemAdminService] Initializing seed data v7...');
    }

    if (!localStorage.getItem(ORG_KEY)) {
      localStorage.setItem(ORG_KEY, JSON.stringify([]));
    }

    if (!localStorage.getItem(PROJECT_KEY)) {
      localStorage.setItem(PROJECT_KEY, JSON.stringify([]));
    }

    if (!localStorage.getItem(ACCESS_KEY)) {
      localStorage.setItem(ACCESS_KEY, JSON.stringify([]));
    }

    // Seed ONLY the root system administrator if no user store exists yet (never resurrect legacy demo accounts)
    if (!localStorage.getItem(USER_KEY)) {
      const users: SystemUser[] = [
        {
          id: 'admin',
          username: 'admin',
          fullName: 'مدیر کل سیستم',
          orgId: 'SYSTEM',
          isActive: true,
          role: 'SYSTEM_ADMIN',
          password: ''
        }
      ];
      localStorage.setItem(USER_KEY, JSON.stringify(users));
    }

    if (!localStorage.getItem('hamyar_system_audit_logs')) {
      localStorage.setItem('hamyar_system_audit_logs', JSON.stringify([]));
    }

    localStorage.setItem(SEED_FLAG_KEY, 'true');
  },

  // --- Audit Logging Methods ---
  addAuditLog: (log: { user?: string; action: string; details: string; source?: string; sourceType?: string; date?: string }) => {
    try {
      const raw = localStorage.getItem('hamyar_system_audit_logs');
      let existing: any[] = [];
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            existing = parsed;
          }
        } catch (e) {
          existing = [];
        }
      }
      
      const activeUsername = log.user || localStorage.getItem('current_username') || 'admin';
      const currentDateStr = log.date || (new Date().toLocaleDateString('fa-IR') + ' - ' + new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }));
      
      // Clean and truncate details to prevent megabytes being stored
      const safeDetails = typeof log.details === 'string' ? (log.details.length > 500 ? log.details.substring(0, 500) + '...' : log.details) : String(log.details || '');

      const newEntry = {
        id: 'sys_log_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        user: activeUsername,
        action: log.action || 'اقدام',
        details: safeDetails,
        date: currentDateStr,
        source: log.source || 'سیستم عمومی',
        sourceType: log.sourceType || 'GENERAL'
      };
      
      // Keep up to 100 most recent logs
      const updated = [newEntry, ...existing].slice(0, 100);

      // Quota-safe saving with progressive degradation
      try {
        localStorage.setItem('hamyar_system_audit_logs', JSON.stringify(updated));
      } catch (storageError) {
        try {
          // If quota is tight, keep 30 latest logs
          const smaller = updated.slice(0, 30);
          localStorage.setItem('hamyar_system_audit_logs', JSON.stringify(smaller));
        } catch (e2) {
          try {
            // Keep minimal 10 logs
            const minimal = updated.slice(0, 10);
            localStorage.setItem('hamyar_system_audit_logs', JSON.stringify(minimal));
          } catch (e3) {
            console.warn('Storage quota full, audit log skipped gracefully.');
          }
        }
      }
    } catch (e) {
      console.warn('Audit logging encountered a non-critical error:', e);
    }
  },

  getSystemAuditLogs: (): any[] => {
    try {
      SystemAdminService.seedData();
      const raw = localStorage.getItem('hamyar_system_audit_logs');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      
      // Auto-prune if currently bloated (> 100 logs) to release storage
      if (parsed.length > 100) {
        try {
          const trimmed = parsed.slice(0, 100);
          localStorage.setItem('hamyar_system_audit_logs', JSON.stringify(trimmed));
          return trimmed;
        } catch (e) {
          // ignore error
        }
      }
      return parsed;
    } catch (e) {
      return [];
    }
  },

  resetSeed: () => {
    if (!(import.meta as any).env.DEV) return;
    
    if (window.confirm('WARNING: This will wipe all System Admin data (Orgs, Access, Users) and reset to defaults. Are you sure?')) {
      localStorage.removeItem(ORG_KEY);
      localStorage.removeItem(ACCESS_KEY);
      localStorage.removeItem(USER_KEY);
      localStorage.removeItem('hamyar_system_audit_logs');
      localStorage.removeItem('system_admin_seed_initialized');
      
      SystemAdminService.seedData();
      window.location.reload();
    }
  }
};

