import React, { useState, useEffect, useMemo, useRef } from 'react';
import { SystemAdminService } from '../../services/systemAdminService';
import { DatabaseBackupService } from '../../services/databaseBackupService';
import { HRService, normalizeJobLevel } from '../../services/hrService';
import { SystemUser, SystemProject, ModuleId, UserPermission, Organization, OrganizationType } from '../../systemAdminTypes';
import { Personnel } from '../../types';
import { 
  Plus, 
  Edit2, 
  Trash2, 
  CheckCircle, 
  XCircle, 
  UserPlus, 
  Lock, 
  Shield, 
  Users, 
  Building2, 
  KeyRound, 
  Search, 
  UserCheck, 
  FolderKanban, 
  Sparkles, 
  CheckCircle2, 
  AlertCircle,
  ShieldCheck,
  FileText
} from 'lucide-react';
import { PermissionMatrixEditor } from '../../src/components/admin/PermissionMatrixEditor';
import DeleteModal from '../../components/DeleteModal';

export type AdminTab = 'org-details' | 'all-orgs';

interface OrgUsersProps {
  onPersonnelCreated?: () => void;
  initialAdminTab?: AdminTab;
  prefillPersonnelId?: string;
  prefillEditUserId?: string;
  prefillNonce?: number;
  onPrefillConsumed?: () => void;
  embeddedMode?: boolean;
  externalOrgId?: string;
  onExternalOrgChange?: (orgId: string) => void;
  onViewPersonnelDossier?: (personnelId: string) => void;
  onEditPersonnelDossier?: (personnelId: string) => void;
  onDataChanged?: () => void;
}

export const OrgUsers: React.FC<OrgUsersProps> = ({
  onPersonnelCreated,
  initialAdminTab,
  prefillPersonnelId,
  prefillEditUserId,
  prefillNonce,
  onPrefillConsumed,
  embeddedMode = false,
  externalOrgId,
  onExternalOrgChange,
  onViewPersonnelDossier,
  onDataChanged,
}) => {
  const [activeAdminTab, setActiveAdminTab] = useState<AdminTab>(initialAdminTab || 'org-details');
  const [users, setUsers] = useState<SystemUser[]>([]);
  const [allowedProjects, setAllowedProjects] = useState<SystemProject[]>([]);
  const [currentOrg, setCurrentOrg] = useState<Organization | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);

  useEffect(() => {
    if (initialAdminTab) {
      setActiveAdminTab(initialAdminTab);
    }
  }, [initialAdminTab]);
  
  // Search & Filter State
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Modals
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<SystemUser | null>(null);
  
  // Forms State
  const [formData, setFormData] = useState<Partial<SystemUser>>({
    username: '',
    fullName: '',
    jobLevel: '',
    jobTitle: '',
    department: '',
    role: 'ORG_USER',
    isActive: true,
    password: '',
    securityCode: '',
    projectIds: [],
    permissions: []
  });

  const [resetPassId, setResetPassId] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [deleteUserId, setDeleteUserId] = useState<string | null>(null);
  const [deleteLinkedPersonnel, setDeleteLinkedPersonnel] = useState<boolean>(false);
  const [deletePendingPersonnelId, setDeletePendingPersonnelId] = useState<string | null>(null);
  const [showAllUnassigned, setShowAllUnassigned] = useState<boolean>(false);
  const [toggleActiveUser, setToggleActiveUser] = useState<SystemUser | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const modalContainerRef = useRef<HTMLDivElement>(null);

  const showModalError = (msg: string) => {
    setModalError(msg);
    setTimeout(() => {
      modalContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }, 30);
  };
  
  const [availablePersonnel, setAvailablePersonnel] = useState<Personnel[]>([]);
  const [unassignedPersonnelList, setUnassignedPersonnelList] = useState<Personnel[]>([]);
  
  const currentUser = SystemAdminService.getCurrentUser();
  const userRole = currentUser?.role || localStorage.getItem('user_role');
  const [currentOrgId, setCurrentOrgId] = useState<string | null>(() => {
    if (userRole === 'SYSTEM_ADMIN') {
      if (externalOrgId && externalOrgId !== 'ALL') return externalOrgId;
      return 'ALL';
    }
    if (currentUser?.orgId && currentUser.orgId !== 'SYSTEM') {
      return currentUser.orgId;
    }
    return localStorage.getItem('user_org_id') || null;
  });

  const isProjectManager = userRole === 'SYSTEM_ADMIN' || userRole === 'ORG_ADMIN' ||
    currentUser?.jobLevel === 'مدیر پروژه' || currentUser?.jobLevel === 'مدیر ارشد سازمان' ||
    currentUser?.jobTitle === 'مدیر پروژه' || currentUser?.jobTitle === 'مدیر ارشد سازمان';
  const isWorkshopSupervisor = userRole === 'ORG_MANAGER' || 
    currentUser?.jobLevel === 'سرپرست کارگاه' || currentUser?.jobLevel === 'سرپرست کارگاه (مسئول پروژه)' || 
    currentUser?.jobTitle === 'سرپرست کارگاه';

  const canEditUser = (user: SystemUser): boolean => {
      // If the target user role is ORG_ADMIN (مدیر ارشد سازمان/مدیر پروژه), ONLY SYSTEM_ADMIN can edit or delete them
      if (user.role === 'ORG_ADMIN' || user.jobLevel === 'مدیر پروژه' || user.jobLevel === 'مدیر ارشد سازمان') {
          return userRole === 'SYSTEM_ADMIN';
      }

      if (userRole === 'SYSTEM_ADMIN' || userRole === 'ORG_ADMIN') return true;

      if (userRole === 'ORG_MANAGER' || currentUser?.jobLevel === 'سرپرست کارگاه' || currentUser?.jobTitle === 'سرپرست کارگاه') {
          // Workshop Supervisor CANNOT edit or delete their OWN account!
          if (user.id === currentUser?.id || (currentUser?.username && user.username.trim().toLowerCase() === currentUser.username.trim().toLowerCase())) {
            return false;
          }
          // Cannot edit another Workshop Supervisor either
          if (user.role === 'ORG_MANAGER' || user.jobLevel === 'سرپرست کارگاه' || user.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') {
            return false;
          }
          // Workshop Manager can edit OTHER users in their organization (except ORG_ADMIN / ORG_MANAGER)
          const targetUserOrgId = user.orgId || '';
          const myOrgId = currentOrgId || currentUser?.orgId || '';
          if (targetUserOrgId && myOrgId && targetUserOrgId === myOrgId) {
            return true;
          }
          return false;
      }
      return false;
  };

  useEffect(() => {
    const orgs = SystemAdminService.getOrganizations();
    setOrganizations(orgs);

    if (userRole === 'SYSTEM_ADMIN') {
      if (externalOrgId === 'ALL') {
        setCurrentOrgId('ALL');
        return;
      }
      if (externalOrgId && orgs.some(o => o.id === externalOrgId)) {
        setCurrentOrgId(externalOrgId);
        return;
      }
      if (!currentOrgId || (currentOrgId !== 'ALL' && !orgs.some(o => o.id === currentOrgId))) {
        setCurrentOrgId('ALL');
      }
      return;
    }

    if (externalOrgId && externalOrgId !== 'ALL' && orgs.some(o => o.id === externalOrgId)) {
      setCurrentOrgId(externalOrgId);
      return;
    }

    if (orgs.length > 0) {
      if (!currentOrgId || !orgs.some(o => o.id === currentOrgId)) {
        if (currentUser?.orgId && currentUser.orgId !== 'SYSTEM' && orgs.some(o => o.id === currentUser.orgId)) {
          setCurrentOrgId(currentUser.orgId);
        } else {
          setCurrentOrgId(orgs[0].id);
        }
      }
    }
  }, [userRole, externalOrgId]);

  useEffect(() => {
    if (currentOrgId) {
        loadData();
    }
  }, [currentOrgId, isModalOpen]);

  useEffect(() => {
    const handleSync = () => {
      setOrganizations(SystemAdminService.getOrganizations());
      if (currentOrgId) loadData();
    };
    window.addEventListener('hr-personnel-updated', handleSync);
    window.addEventListener('users-updated', handleSync);
    window.addEventListener('organizations-updated', handleSync);
    window.addEventListener('hamyar_remote_sync_completed', handleSync);
    return () => {
      window.removeEventListener('hr-personnel-updated', handleSync);
      window.removeEventListener('users-updated', handleSync);
      window.removeEventListener('organizations-updated', handleSync);
      window.removeEventListener('hamyar_remote_sync_completed', handleSync);
    };
  }, [currentOrgId]);

  const loadData = (overrideOrgId?: string) => {
      const targetOrgId = overrideOrgId || currentOrgId || (userRole === 'SYSTEM_ADMIN' ? 'ALL' : (currentUser?.orgId !== 'SYSTEM' ? currentUser?.orgId : organizations[0]?.id));
      if (!targetOrgId) return;
      
      const isAllOrgs = targetOrgId === 'ALL' && userRole === 'SYSTEM_ADMIN';
      if (isAllOrgs) {
        setCurrentOrg(null);
      } else {
        const org = SystemAdminService.getOrganization(targetOrgId);
        if (org) {
          setCurrentOrg(org);
        }
      }

      const orgUsers = isAllOrgs
        ? SystemAdminService.getUsers().filter(u => u.orgId !== 'SYSTEM' && u.role !== 'SYSTEM_ADMIN')
        : SystemAdminService.getUsersByOrg(targetOrgId);
      setUsers(orgUsers);
      
      // Load projects assigned to this org
      const allProjects = SystemAdminService.getProjects();
      if (userRole === 'SYSTEM_ADMIN') {
        // System Admin has full rights across all system projects
        setAllowedProjects(allProjects);
      } else {
        const userProjects = SystemAdminService.getUserAccessibleProjectIds(currentUser);
        const orgProjectIds = SystemAdminService.getAssignedProjectsForOrg(targetOrgId).map(String);
        const projectIds = Array.from(new Set([...userProjects, ...orgProjectIds]));
        let allowed = allProjects.filter(p => projectIds.includes(String(p.id)));
        if (allowed.length === 0 && allProjects.length > 0) {
          allowed = allProjects;
        }
        setAllowedProjects(allowed);
      }

      // Load personnel available for user creation
      const list = HRService.getAvailablePersonnelForUserCreation(isAllOrgs ? 'ALL' : targetOrgId, editingUser?.personnelId);
      setAvailablePersonnel(list);

      // Load active personnel for this org (or all orgs) to find unassigned ones
      const allOrgPersonnel = HRService.getPersonnelByOrg(isAllOrgs ? 'ALL' : targetOrgId);
      const assignedPersonnelIds = new Set(orgUsers.map(u => u.personnelId).filter(Boolean).map(String));
      const orgUserIds = new Set(orgUsers.map(u => String(u.id)));
      const unassigned = allOrgPersonnel.filter(p =>
        p.employmentStatus === 'ACTIVE' &&
        !assignedPersonnelIds.has(String(p.id)) &&
        !(p.userId && orgUserIds.has(String(p.userId)))
      );
      setUnassignedPersonnelList(unassigned);
  };

  // Open User creation pre-filled for a specific personnel
  const handleCreateUserForPersonnel = (p: Personnel) => {
    if ((p.jobLevel === 'مدیر پروژه' || p.jobLevel === 'مدیر ارشد سازمان') && userRole !== 'SYSTEM_ADMIN') {
      setErrorMsg('ساخت حساب کاربری برای مدیر ارشد سازمان (مدیر پروژه) فقط توسط مدیر کل سیستم امکان‌پذیر است.');
      return;
    }

    const targetOrgId = p.orgId || currentOrgId || '';
    const liveOrgUsers = targetOrgId ? SystemAdminService.getUsersByOrg(targetOrgId) : users;
    const allOrgPersonnel = targetOrgId ? HRService.getPersonnelByOrg(targetOrgId) : [];

    if (p.jobLevel === 'سرپرست کارگاه' || p.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') {
      const isProjectManagerOrAdmin = userRole === 'SYSTEM_ADMIN' || userRole === 'ORG_ADMIN' ||
        currentUser?.jobLevel === 'مدیر پروژه' || currentUser?.jobLevel === 'مدیر ارشد سازمان' ||
        currentUser?.jobTitle === 'مدیر پروژه' || currentUser?.jobTitle === 'مدیر ارشد سازمان';
      if (!isProjectManagerOrAdmin) {
        setErrorMsg('ساخت حساب کاربری برای سرپرست کارگاه فقط توسط مدیر پروژه سازمان یا مدیر کل سیستم امکان‌پذیر است.');
        return;
      }

      if (userRole !== 'SYSTEM_ADMIN') {
        const existingSup = liveOrgUsers.find(u => 
          u.orgId === targetOrgId && 
          (u.role === 'ORG_MANAGER' || u.jobLevel === 'سرپرست کارگاه' || u.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') && 
          u.isActive && 
          u.personnelId !== p.id
        );
        if (existingSup) {
          const isLinkedToHR = Boolean(
            (existingSup.personnelId && allOrgPersonnel.some(hr => hr.id === existingSup.personnelId)) ||
            allOrgPersonnel.some(hr => hr.userId === existingSup.id)
          );
          const isUnlinkedSeedSupervisor = !isLinkedToHR && ['peyman', 'ahmad', 'reza'].includes(String(existingSup.id));
          if (!isUnlinkedSeedSupervisor) {
            setErrorMsg(`برای این سازمان قبلاً کاربر «${existingSup.fullName || existingSup.username}» به عنوان سرپرست کارگاه ثبت شده است. مدیر پروژه حداکثر می‌تواند یک سرپرست کارگاه تعریف نماید.`);
            return;
          }
        }
      }
    }

    if (p.orgId && currentOrgId !== 'ALL') {
      setCurrentOrgId(p.orgId);
      loadData(p.orgId);
    }
    setEditingUser(null);
    setModalError(null);
    
    const normalizedLevel = normalizeJobLevel(p.jobLevel);
    let calculatedRole: 'ORG_ADMIN' | 'ORG_MANAGER' | 'ORG_USER' = 'ORG_USER';
    if (normalizedLevel === 'سرپرست کارگاه') calculatedRole = 'ORG_MANAGER';
    else if ((normalizedLevel === 'مدیر پروژه' || normalizedLevel === 'مدیر ارشد سازمان') && userRole === 'SYSTEM_ADMIN') calculatedRole = 'ORG_ADMIN';

    const stdPerms = SystemAdminService.getStandardPermissions(normalizedLevel, calculatedRole, p.department);

    const allProjects = SystemAdminService.getProjects();
    const orgAssignedIds = SystemAdminService.getAssignedProjectsForOrg(targetOrgId).map(String);
    const defaultProjectIds = (p.projectIds && p.projectIds.length > 0)
      ? p.projectIds.map(String)
      : (p.projectId
          ? [String(p.projectId)]
          : (allowedProjects.length > 0
              ? allowedProjects.map(proj => String(proj.id))
              : (orgAssignedIds.length > 0 ? orgAssignedIds : allProjects.map(proj => String(proj.id)))));

    setFormData({
      username: p.personnelCode ? `user_${p.personnelCode}` : `user_${p.id.slice(0, 5)}`,
      fullName: p.fullName,
      jobLevel: normalizedLevel,
      jobTitle: p.jobTitle || '',
      department: p.department || '',
      personnelId: p.id,
      role: calculatedRole,
      isActive: true,
      password: '',
      securityCode: '',
      avatar: p.photo,
      projectIds: defaultProjectIds,
      permissions: stdPerms
    });
    setIsModalOpen(true);
  };

  useEffect(() => {
    if (prefillPersonnelId) {
      const target = HRService.getPersonnelById(prefillPersonnelId);
      if (target) {
        setActiveAdminTab('org-details');
        handleCreateUserForPersonnel(target);
      }
      onPrefillConsumed?.();
      return;
    }
    if (prefillEditUserId) {
      const targetUser = SystemAdminService.getUsers().find(u => u.id === prefillEditUserId);
      if (targetUser) {
        setActiveAdminTab('org-details');
        if (targetUser.orgId && currentOrgId !== 'ALL' && targetUser.orgId !== currentOrgId) {
          setCurrentOrgId(targetUser.orgId);
        }
        handleEditUser(targetUser);
      }
      onPrefillConsumed?.();
    }
  }, [prefillPersonnelId, prefillEditUserId, prefillNonce]);

  const handleSaveUser = async (e: React.FormEvent) => {
      e.preventDefault();
      setModalError(null);

      const activePersonnelId = formData.personnelId || editingUser?.personnelId;
      let linkedPersonnel: Personnel | undefined = undefined;
      if (activePersonnelId) {
          linkedPersonnel = HRService.getPersonnelById(activePersonnelId);
      }
      
      const rawTargetOrgId = linkedPersonnel?.orgId || editingUser?.orgId || (currentOrgId !== 'ALL' ? currentOrgId : null) || (currentUser?.orgId !== 'SYSTEM' ? currentUser?.orgId : organizations[0]?.id);
      const targetOrgId = rawTargetOrgId && rawTargetOrgId !== 'ALL' ? rawTargetOrgId : organizations[0]?.id;
      if (!targetOrgId) {
          showModalError('سازمانی برای ذخیره حساب کاربری تعیین نشده است. لطفاً ابتدا یک سازمان انتخاب یا ایجاد کنید.');
          return;
      }

      // Only strictly require HR personnel linkage when creating a NEW user
      if (!editingUser) {
          if (!activePersonnelId) {
              showModalError('خطا: ایجاد کاربر جدید بدون انتساب به پرسنل ثبت‌شده در منابع انسانی مجاز نیست. لطفاً ابتدا پرسنل را در بخش کارگزینی و پرونده‌های پرسنلی ثبت کنید.');
              return;
          }

          if (!linkedPersonnel) {
              showModalError('خطا: پرونده پرسنلی انتخاب‌شده در سامانه منابع انسانی یافت نشد.');
              return;
          }
      }

      if (!formData.username || !formData.username.trim()) {
          showModalError('ورود نام کاربری (انگلیسی) الزامی است.');
          return;
      }

      if (!editingUser && (!formData.password || formData.password.trim().length < 4)) {
          showModalError('ورود رمز عبور (حداقل ۴ کاراکتر) برای کاربر جدید الزامی است.');
          return;
      }

      if (formData.role === 'ORG_ADMIN' && userRole !== 'SYSTEM_ADMIN') {
          showModalError('تعریف یا ثبت نقش مدیر پروژه (ادمین سازمان) فقط توسط مدیر کل سیستم امکان‌پذیر است.');
          return;
      }

      let targetProjectIds = (formData.projectIds || []).map(String);
      if (!editingUser && targetProjectIds.length === 0 && allowedProjects.length > 0) {
          targetProjectIds = allowedProjects.map(p => String(p.id));
      }

      const newUser: SystemUser = {
          id: editingUser ? editingUser.id : (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : 'usr-' + Math.random().toString(36).substr(2, 9)),
          username: formData.username.trim(),
          fullName: linkedPersonnel ? linkedPersonnel.fullName : (formData.fullName || editingUser?.fullName || formData.username.trim()),
          jobLevel: normalizeJobLevel(linkedPersonnel ? linkedPersonnel.jobLevel : (formData.jobLevel || editingUser?.jobLevel || '')),
          jobTitle: linkedPersonnel ? (linkedPersonnel.jobTitle || '') : (formData.jobTitle || editingUser?.jobTitle || ''),
          department: linkedPersonnel ? (linkedPersonnel.department || '') : (formData.department || editingUser?.department || ''),
          orgId: (userRole !== 'SYSTEM_ADMIN' && currentUser?.orgId && currentUser.orgId !== 'SYSTEM') ? currentUser.orgId : (linkedPersonnel ? linkedPersonnel.orgId : targetOrgId),
          personnelId: linkedPersonnel ? linkedPersonnel.id : (formData.personnelId || editingUser?.personnelId),
          role: (formData.role as any) || editingUser?.role || 'ORG_USER',
          isActive: formData.isActive !== undefined ? formData.isActive : (editingUser?.isActive !== undefined ? editingUser.isActive : true),
          password: '',
          securityCode: '',
          projectIds: targetProjectIds,
          permissions: formData.permissions || editingUser?.permissions || SystemAdminService.getStandardPermissions('', 'ORG_USER'),
          avatar: linkedPersonnel ? linkedPersonnel.photo : (formData.avatar || editingUser?.avatar),
          signature: linkedPersonnel?.signature || editingUser?.signature
      };

      if (isWorkshopSupervisor && !isProjectManager && userRole !== 'SYSTEM_ADMIN') {
          if (editingUser && (editingUser.id === currentUser?.id || editingUser.username.trim().toLowerCase() === currentUser?.username.trim().toLowerCase())) {
              showModalError('سرپرست کارگاه مجاز به ویرایش یا تغییر حساب کاربری خود نمی‌باشد.');
              return;
          }
          if (newUser.role === 'ORG_ADMIN') {
              showModalError('شما مجاز به تعیین یا تغییر نقش کاربر به مدیر ارشد سازمان (مدیر پروژه) نیستید.');
              return;
          }
          if (newUser.role === 'ORG_MANAGER' || newUser.jobLevel === 'سرپرست کارگاه' || newUser.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') {
              showModalError('تعریف یا تغییر نقش سرپرست کارگاه فقط توسط مدیر پروژه سازمان امکان‌پذیر است.');
              return;
          }
          if ((newUser.jobLevel === 'مدیر پروژه' || newUser.jobLevel === 'مدیر ارشد سازمان') && newUser.id !== currentUser?.id) {
              showModalError('شما مجاز به تعیین سمت مدیر پروژه نیستید.');
              return;
          }
          if (editingUser && !canEditUser(editingUser)) {
              showModalError('شما مجاز به ویرایش این کاربر نیستید.');
              return;
          }
      }

      // Check single Workshop Supervisor per organization (reading live users from storage)
      if ((newUser.role === 'ORG_MANAGER' || newUser.jobLevel === 'سرپرست کارگاه' || newUser.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') && userRole !== 'SYSTEM_ADMIN') {
          const liveOrgUsers = SystemAdminService.getUsersByOrg(newUser.orgId);
          const allOrgPersonnel = HRService.getPersonnelByOrg(newUser.orgId);
          const existingSup = liveOrgUsers.find(u => 
            u.orgId === newUser.orgId && 
            (u.role === 'ORG_MANAGER' || u.jobLevel === 'سرپرست کارگاه' || u.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') && 
            u.isActive && 
            String(u.id) !== String(newUser.id)
          );
          if (existingSup) {
              const isLinkedToHR = Boolean(
                (existingSup.personnelId && allOrgPersonnel.some(hr => hr.id === existingSup.personnelId)) ||
                allOrgPersonnel.some(hr => hr.userId === existingSup.id)
              );
              const isUnlinkedSeedSupervisor = !isLinkedToHR && ['peyman', 'ahmad', 'reza'].includes(String(existingSup.id));
              if (!isUnlinkedSeedSupervisor || !newUser.personnelId) {
                showModalError(`برای این سازمان قبلاً کاربر «${existingSup.fullName || existingSup.username}» به عنوان سرپرست کارگاه ثبت شده است. مدیر پروژه حداکثر می‌تواند یک سرپرست کارگاه تعریف نماید.`);
                return;
              }
          }
      }

      try {
          const credRes = await DatabaseBackupService.setUserCredentialsOnServer({
              id: newUser.id,
              username: newUser.username,
              fullName: newUser.fullName,
              role: newUser.role,
              orgId: newUser.orgId,
              isActive: newUser.isActive,
              password: formData.password?.trim() || undefined,
              securityCode: formData.securityCode?.trim() || undefined
          });
          if (!credRes.success) {
              showModalError(credRes.error || 'خطا در ثبت مشخصات امنیتی کاربر در سرور.');
              return;
          }
          SystemAdminService.saveUser(newUser);
          if (newUser.personnelId) {
              HRService.linkUserToPersonnel(newUser.personnelId, newUser.id);
          }
          setIsModalOpen(false);
          setEditingUser(null);
          setModalError(null);
          setFormData({ username: '', fullName: '', jobLevel: '', jobTitle: '', department: '', role: 'ORG_USER', isActive: true, password: '', securityCode: '', projectIds: [], permissions: SystemAdminService.getStandardPermissions('', 'ORG_USER') });
          setSuccessMsg('حساب کاربری و دسترسی‌ها با موفقیت ذخیره شد و به پرونده پرسنلی متصل گردید.');
          setTimeout(() => setSuccessMsg(null), 4000);
          onPersonnelCreated?.();
          onDataChanged?.();
          loadData(currentOrgId === 'ALL' ? 'ALL' : newUser.orgId);
      } catch (error: any) {
          showModalError(error.message || 'خطا در ذخیره حساب کاربری.');
      }
  };

  const handleEditUser = (user: SystemUser) => {
    setEditingUser(user);
    setModalError(null);
    let linkedP: Personnel | undefined;
    if (user.personnelId) {
      linkedP = HRService.getPersonnelById(user.personnelId);
    }

    const allProjects = SystemAdminService.getProjects();
    if (userRole === 'SYSTEM_ADMIN') {
      // System Admin has full rights across all system projects
      setAllowedProjects(allProjects);
    } else {
      const targetOrgId = user.orgId || currentOrgId || '';
      const userProjects = SystemAdminService.getUserAccessibleProjectIds(currentUser);
      const orgProjectIds = SystemAdminService.getAssignedProjectsForOrg(targetOrgId).map(String);
      const userProjectIds = (user.projectIds || []).map(String);
      const allowedIds = Array.from(new Set([...userProjects, ...orgProjectIds, ...userProjectIds]));
      const allowed = allProjects.filter(p => allowedIds.includes(String(p.id)));
      setAllowedProjects(allowed.length > 0 ? allowed : allProjects);
    }

    setFormData({
        ...user,
        jobLevel: normalizeJobLevel(linkedP?.jobLevel || user.jobLevel || ''),
        jobTitle: linkedP?.jobTitle || user.jobTitle || '',
        department: linkedP?.department || user.department || '',
        password: '',
        securityCode: '',
        projectIds: (user.projectIds || []).map(String),
        permissions: (user.permissions && user.permissions.length > 0)
          ? user.permissions
          : SystemAdminService.getStandardPermissions(
              linkedP?.jobLevel || user.jobLevel || '',
              user.role,
              linkedP?.department || user.department
            )
    });
    setIsModalOpen(true);
  };

  const confirmDeactivate = async () => {
      if (toggleActiveUser) {
          if (toggleActiveUser.id === currentUser?.id || toggleActiveUser.username.trim().toLowerCase() === currentUser?.username.trim().toLowerCase()) {
              setErrorMsg('امکان غیرفعال‌سازی حساب کاربری خودتان وجود ندارد.');
              return;
          }
          if (!canEditUser(toggleActiveUser)) {
              setErrorMsg('شما دسترسی لازم برای تغییر وضعیت این حساب کاربری را ندارید.');
              return;
          }
          try {
              const updatedUser = { ...toggleActiveUser, isActive: !toggleActiveUser.isActive, password: '', securityCode: '' };
              const credRes = await DatabaseBackupService.setUserCredentialsOnServer({
                  id: updatedUser.id,
                  username: updatedUser.username,
                  fullName: updatedUser.fullName,
                  role: updatedUser.role,
                  orgId: updatedUser.orgId,
                  isActive: updatedUser.isActive
              });
              if (!credRes.success) {
                  setErrorMsg(credRes.error || 'خطا در به‌روزرسانی وضعیت حساب کاربری در سرور.');
                  return;
              }
              SystemAdminService.saveUser(updatedUser);
              setToggleActiveUser(null);
              onDataChanged?.();
              loadData();
          } catch (e: any) {
              setErrorMsg(e.message);
          }
      }
  };

  const deleteTargetUser = useMemo(() => {
    if (!deleteUserId) return null;
    return users.find(u => u.id === deleteUserId) || null;
  }, [deleteUserId, users]);

  const deleteTargetLinkedPersonnel = useMemo(() => {
    if (!deleteTargetUser) return null;
    if (deleteTargetUser.personnelId) {
      const byId = HRService.getPersonnelById(deleteTargetUser.personnelId);
      if (byId) return byId;
    }
    return HRService.getPersonnelByUserId(deleteTargetUser.id) || null;
  }, [deleteTargetUser]);

  const confirmDelete = () => {
      if (deleteUserId) {
          const userToDelete = users.find(u => u.id === deleteUserId);
          if (userToDelete && (userToDelete.id === currentUser?.id || userToDelete.username.trim().toLowerCase() === currentUser?.username.trim().toLowerCase())) {
              setErrorMsg('امکان حذف حساب کاربری خودتان وجود ندارد.');
              return;
          }
          if (userToDelete && !canEditUser(userToDelete)) {
              setErrorMsg('شما دسترسی لازم برای حذف این حساب کاربری را ندارید.');
              return;
          }
          const canAlsoRemovePersonnel = Boolean(
            deleteLinkedPersonnel &&
            deleteTargetLinkedPersonnel &&
            HRService.canManagePersonnel(userRole, deleteTargetLinkedPersonnel)
          );
          try {
              SystemAdminService.deleteUser(deleteUserId, { deletePersonnel: canAlsoRemovePersonnel });
              setDeleteUserId(null);
              setDeleteLinkedPersonnel(false);
              setSuccessMsg(
                canAlsoRemovePersonnel
                  ? 'حساب کاربری به همراه پرونده پرسنلی متناظر به‌طور کامل حذف شد و از لیست انتظار خارج گردید.'
                  : 'حساب کاربری با موفقیت حذف شد و کلیه دسترسی‌های آن به سامانه مسدود گردید.'
              );
              setTimeout(() => setSuccessMsg(null), 4000);
              onDataChanged?.();
              loadData();
          } catch (e: any) {
              setErrorMsg(e.message);
          }
      }
  };

  const confirmDeletePendingPersonnel = () => {
    if (!deletePendingPersonnelId) return;
    try {
      HRService.deletePersonnel(deletePendingPersonnelId, { deleteLinkedAccount: false });
      setDeletePendingPersonnelId(null);
      setSuccessMsg('پرونده پرسنلی از کارگزینی و فهرست انتظار تخصیص حساب حذف شد.');
      setTimeout(() => setSuccessMsg(null), 3500);
      onDataChanged?.();
      loadData();
    } catch (e: any) {
      setDeletePendingPersonnelId(null);
      setErrorMsg(e.message || 'خطا در حذف پرونده پرسنلی.');
    }
  };

  const handleResetPassword = async () => {
      if (resetPassId && newPassword && currentOrgId) {
          if (newPassword.trim().length < 4) {
              setErrorMsg('رمز عبور جدید باید حداقل ۴ کاراکتر باشد.');
              return;
          }
          const target = users.find(u => u.id === resetPassId);
          if (target && !canEditUser(target)) {
              setErrorMsg('شما مجاز به تغییر رمز عبور کاربر مدیر ارشد سازمان نیستید. تنها مدیر کل سیستم مجاز به تغییر رمز این حساب است.');
              return;
          }
          try {
              await SystemAdminService.resetPassword(resetPassId, newPassword, (userRole as string) || 'ORG_ADMIN', currentOrgId);
              setSuccessMsg('رمز عبور کاربر با موفقیت تغییر یافت.');
              setTimeout(() => setSuccessMsg(null), 3500);
              setResetPassId(null);
              setNewPassword('');
          } catch (e: any) {
              setErrorMsg(e.message || 'خطا در تغییر رمز عبور.');
          }
      }
  };

  const toggleProject = (projectId: string) => {
      const currentProjects = (formData.projectIds || []).map(String);
      const targetId = String(projectId).trim();
      if (currentProjects.includes(targetId)) {
          setFormData({ ...formData, projectIds: currentProjects.filter(id => id !== targetId) });
      } else {
          setFormData({ ...formData, projectIds: [...currentProjects, targetId] });
      }
  };

  const editingPermissionAuditLogs = useMemo(() => {
    if (!editingUser) return [];
    const targetUname = (editingUser.username || '').toLowerCase();
    return SystemAdminService.getSystemAuditLogs()
      .filter(
        (l: any) =>
          l.sourceType === 'PERMISSION' &&
          typeof l.details === 'string' &&
          l.details.toLowerCase().includes(`(${targetUname})`)
      )
      .slice(0, 6);
  }, [editingUser, isModalOpen]);

  // Filtered Users List
  const filteredUsers = useMemo(() => {
    return users.filter(u => {
      const matchesSearch = 
        u.username.toLowerCase().includes(searchTerm.toLowerCase()) ||
        u.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (u.jobTitle || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (u.jobLevel || '').toLowerCase().includes(searchTerm.toLowerCase());

      const matchesRole = roleFilter === 'ALL' || u.role === roleFilter;
      const matchesStatus = statusFilter === 'ALL' || (statusFilter === 'ACTIVE' ? u.isActive : !u.isActive);

      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [users, searchTerm, roleFilter, statusFilter]);

  const getOrgTypeLabel = (type?: OrganizationType) => {
    switch (type) {
      case OrganizationType.EMPLOYER: return 'کارفرما';
      case OrganizationType.CONTRACTOR: return 'پیمانکار';
      case OrganizationType.CONSULTANT: return 'مشاور';
      default: return 'سازمان';
    }
  };

  const getOrgTypeBadge = (type?: OrganizationType) => {
    switch (type) {
      case OrganizationType.EMPLOYER: return 'bg-amber-100 text-amber-800 border-amber-300';
      case OrganizationType.CONTRACTOR: return 'bg-blue-100 text-blue-800 border-blue-300';
      case OrganizationType.CONSULTANT: return 'bg-purple-100 text-purple-800 border-purple-300';
      default: return 'bg-stone-100 text-stone-800 border-stone-300';
    }
  };

  if (!currentOrgId && userRole !== 'SYSTEM_ADMIN') {
      return <div className="p-8 text-center text-red-500 font-bold">سازمان شما مشخص نشده است. لطفا مجددا وارد شوید.</div>;
  }

  return (
    <div className="space-y-6 animate-fadeIn" dir="rtl">
      
      {/* Alert Messages */}
      {successMsg && (
        <div className="p-4 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-2xl font-bold flex items-center justify-between shadow-sm animate-fadeIn">
          <span className="flex items-center gap-2"><CheckCircle2 size={18} /> {successMsg}</span>
          <button onClick={() => setSuccessMsg(null)} className="text-emerald-600 hover:text-emerald-900"><XCircle size={18} /></button>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 bg-red-50 text-red-800 border border-red-200 rounded-2xl font-bold flex items-center justify-between shadow-sm animate-fadeIn">
          <span className="flex items-center gap-2"><AlertCircle size={18} /> {errorMsg}</span>
          <button onClick={() => setErrorMsg(null)} className="text-red-600 hover:text-red-900"><XCircle size={18} /></button>
        </div>
      )}

      {!embeddedMode && (
        <>
          {/* Header Card matching HR styling */}
          <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
              <div className="flex items-center gap-4">
                <div 
                  className="w-14 h-14 rounded-2xl flex items-center justify-center font-black text-2xl shadow-md border-2 border-white/20 shrink-0"
                  style={{ backgroundColor: currentOrg?.brandColor || '#d97706' }}
                >
                  <Building2 size={28} className="text-white" />
                </div>
                <div>
                  <div className="flex items-center gap-3 flex-wrap">
                    <h1 className="text-2xl font-black text-stone-800 dark:text-slate-100 tracking-tight">
                      {currentOrgId === 'ALL' ? 'تمامی سازمان‌های سامانه' : (currentOrg?.name || 'سازمان منتخب')}
                    </h1>
                    {currentOrgId !== 'ALL' && (
                      <span className={`px-3 py-1 rounded-full text-xs font-black border ${getOrgTypeBadge(currentOrg?.type)}`}>
                        {getOrgTypeLabel(currentOrg?.type)}
                      </span>
                    )}
                    {currentOrg?.code && (
                      <span className="bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 px-3 py-1 rounded-full text-xs font-mono font-bold border border-stone-200 dark:border-slate-700">
                        کد: {currentOrg.code}
                      </span>
                    )}
                  </div>
                  <p className="text-stone-500 dark:text-slate-400 text-xs md:text-sm mt-1 flex items-center gap-2">
                    <Shield size={14} className="text-amber-500" />
                    مدیریت ساختار سازمانی، اکانت‌ها و سطح دسترسی‌های کاربران سیستم
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 flex-wrap w-full lg:w-auto">
                {userRole === 'SYSTEM_ADMIN' && organizations.length > 0 && (
                  <div className="bg-stone-50 dark:bg-slate-800 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center gap-2">
                    <span className="text-xs font-bold text-stone-500 dark:text-slate-400 pr-2">سازمان:</span>
                    <select 
                        value={currentOrgId || 'ALL'} 
                        onChange={e => {
                          setCurrentOrgId(e.target.value);
                          onExternalOrgChange?.(e.target.value);
                        }}
                        className="px-3 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 text-stone-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 outline-none focus:border-amber-500 cursor-pointer"
                    >
                        <option value="ALL">همه سازمان‌ها ({organizations.length})</option>
                        {organizations.map(org => {
                            const cleanName = (org.name || '').replace(/\s*\((کارفرما|مشاور|پیمانکار)\)\s*$/gi, '').trim();
                            return (
                              <option key={org.id} value={org.id}>{cleanName} ({getOrgTypeLabel(org.type)})</option>
                            );
                        })}
                    </select>
                  </div>
                )}

                <button 
                  onClick={() => { 
                    setEditingUser(null);
                    setModalError(null);
                    setFormData({ 
                      username: '', 
                      fullName: '', 
                      jobLevel: '',
                      jobTitle: '',
                      department: '',
                      role: 'ORG_USER', 
                      isActive: true, 
                      password: '', 
                      securityCode: '',
                      projectIds: allowedProjects.map(p => String(p.id)), 
                      permissions: SystemAdminService.getStandardPermissions('', 'ORG_USER') 
                    }); 
                    setIsModalOpen(true); 
                  }}
                  className="bg-amber-600 hover:bg-stone-900 text-white font-bold px-5 py-2.5 rounded-2xl text-xs md:text-sm flex items-center gap-2 shadow-lg shadow-amber-600/20 transition-all hover:scale-[1.02] cursor-pointer"
                >
                  <UserPlus size={18} />
                  تعریف کاربر جدید سیستم
                </button>
              </div>
            </div>
          </div>

          {/* Key Organization Metrics matching HR Stats cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-4">
              <div className="p-3 bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 rounded-2xl">
                <Users size={24} />
              </div>
              <div>
                <div className="text-2xl font-black text-stone-800 dark:text-slate-100">{users.length.toLocaleString('fa-IR')}</div>
                <div className="text-xs font-bold text-stone-500 dark:text-slate-400">حساب‌های کاربری فعال</div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-4">
              <div className="p-3 bg-blue-500/10 text-blue-600 dark:text-blue-400 rounded-2xl">
                <UserCheck size={24} />
              </div>
              <div>
                <div className="text-2xl font-black text-blue-600 dark:text-blue-400">
                  {HRService.getPersonnelByOrg(currentOrgId || '').length.toLocaleString('fa-IR')}
                </div>
                <div className="text-xs font-bold text-stone-500 dark:text-slate-400">پرونده‌های پرسنلی HR</div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-4">
              <div className="p-3 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-2xl">
                <FolderKanban size={24} />
              </div>
              <div>
                <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{allowedProjects.length.toLocaleString('fa-IR')}</div>
                <div className="text-xs font-bold text-stone-500 dark:text-slate-400">پروژه‌های تخصیص‌یافته</div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-4">
              <div className="p-3 bg-purple-500/10 text-purple-600 dark:text-purple-400 rounded-2xl">
                <Sparkles size={24} />
              </div>
              <div>
                <div className="text-2xl font-black text-purple-600 dark:text-purple-400">{unassignedPersonnelList.length.toLocaleString('fa-IR')}</div>
                <div className="text-xs font-bold text-stone-500 dark:text-slate-400">پرسنل آماده ساخت اکانت</div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* SECTION 2: Unassigned Personnel Banner (Professional HR & System Users Integration) */}
      {unassignedPersonnelList.length > 0 && (
        <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-amber-500/10 border-2 border-amber-300 dark:border-amber-500/30 rounded-3xl p-6 shadow-sm">
          <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-amber-500 text-stone-950 rounded-xl font-black">
                <Sparkles size={18} />
              </div>
              <div>
                <h3 className="text-base font-black text-amber-950 dark:text-amber-200">
                  پرسنل ثبت‌شده در منابع انسانی (در انتظار تخصیص حساب کاربر سیستم)
                </h3>
                <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                  افراد زیر در پرونده پرسنلی فعال هستند اما هنوز حساب ورود ندارند؛ می‌توانید حساب بسازید یا در صورت اضافه‌بودن، پرونده را حذف کنید.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {unassignedPersonnelList.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllUnassigned(v => !v)}
                  className="bg-white/80 dark:bg-slate-800 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700 text-xs font-bold px-3 py-1 rounded-full cursor-pointer"
                >
                  {showAllUnassigned ? 'نمایش خلاصه' : `نمایش همه (${unassignedPersonnelList.length.toLocaleString('fa-IR')})`}
                </button>
              )}
              <span className="bg-amber-600 text-white text-xs font-black px-3 py-1 rounded-full">
                {unassignedPersonnelList.length.toLocaleString('fa-IR')} فرد جدید
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {(showAllUnassigned ? unassignedPersonnelList : unassignedPersonnelList.slice(0, 6)).map(p => (
              <div key={p.id} className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-800 rounded-2xl p-3.5 flex items-center justify-between gap-2.5 shadow-xs hover:border-amber-400 transition-all">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {p.photo ? (
                    <img
                      src={p.photo}
                      alt={p.fullName}
                      className="w-10 h-10 rounded-xl object-cover shrink-0 border border-amber-200 dark:border-slate-700"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 font-black text-xs flex items-center justify-center shrink-0">
                      {p.firstName?.slice(0, 1) || p.fullName?.slice(0, 1)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-black text-stone-800 dark:text-stone-100 text-xs truncate">
                      {p.fullName}
                    </div>
                    <div className="text-[11px] font-bold text-stone-500 truncate mt-0.5">
                      سمت: <span className="text-amber-700 dark:text-amber-400">{p.jobLevel}</span> ({p.jobTitle || 'بدون عنوان'})
                    </div>
                    {(() => {
                      const pOrg = organizations.find(o => o.id === p.orgId);
                      if (!pOrg) return null;
                      const cleanOrgName = (pOrg.name || '').replace(/\s*\((کارفرما|مشاور|پیمانکار)\)\s*$/gi, '').trim();
                      return (
                        <div className="text-[10px] font-bold text-stone-400 truncate mt-0.5">
                          سازمان: {cleanOrgName} ({getOrgTypeLabel(pOrg.type)})
                        </div>
                      );
                    })()}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {onViewPersonnelDossier && (
                    <button
                      type="button"
                      onClick={() => onViewPersonnelDossier(p.id)}
                      className="p-2 rounded-xl text-stone-500 hover:text-blue-600 hover:bg-blue-50 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      title="مشاهده پرونده پرسنلی"
                    >
                      <FileText size={14} />
                    </button>
                  )}

                  {HRService.canManagePersonnel(userRole, p) && (
                    <button
                      type="button"
                      onClick={() => setDeletePendingPersonnelId(p.id)}
                      className="p-2 rounded-xl text-stone-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      title="حذف این پرونده از کارگزینی و لیست انتظار"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}

                  {(p.jobLevel === 'مدیر پروژه' || p.jobLevel === 'مدیر ارشد سازمان') && userRole !== 'SYSTEM_ADMIN' ? (
                    <span 
                      className="text-[10px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 rounded-xl border border-amber-200 dark:border-amber-800/50 flex items-center gap-1 font-bold shrink-0"
                      title="ساخت حساب کاربری برای مدیر ارشد فقط توسط مدیر کل سیستم امکان‌پذیر است"
                    >
                      <Lock size={12} className="text-amber-600 dark:text-amber-400" />
                      توسط مدیر کل
                    </span>
                  ) : (p.jobLevel === 'سرپرست کارگاه' || p.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') && userRole !== 'SYSTEM_ADMIN' && !isProjectManager ? (
                    <span 
                      className="text-[10px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 rounded-xl border border-amber-200 dark:border-amber-800/50 flex items-center gap-1 font-bold shrink-0"
                      title="ساخت حساب کاربری برای سرپرست کارگاه فقط توسط مدیر پروژه یا مدیر کل سیستم امکان‌پذیر است"
                    >
                      <Lock size={12} className="text-amber-600 dark:text-amber-400" />
                      توسط مدیر پروژه
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleCreateUserForPersonnel(p)}
                      className="bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-black px-3 py-2 rounded-xl flex items-center gap-1.5 shrink-0 shadow-xs transition-all hover:scale-105 cursor-pointer"
                      title="ساخت سریع کاربر سیستم"
                    >
                      <UserPlus size={14} />
                      ساخت اکانت
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 3: Main Organization Users Directory Table */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-sm border border-stone-200 dark:border-slate-800 overflow-hidden">
        
        {/* Table Header Controls */}
        <div className="p-6 border-b border-stone-100 dark:border-slate-800 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500/10 text-amber-600 rounded-2xl">
              <Users size={20} />
            </div>
            <div>
              <h2 className="text-lg font-black text-stone-800 dark:text-stone-100">
                کاربران دارای حساب در {currentOrgId === 'ALL' ? 'همه سازمان‌ها' : (currentOrg?.name || 'سازمان')}
              </h2>
              <p className="text-xs font-bold text-stone-500">لیست و ماتریس ریز دسترسی تمامی اعضای دارای اکانت ورود</p>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            {embeddedMode && userRole === 'SYSTEM_ADMIN' && organizations.length > 0 && (
              <select 
                  value={currentOrgId || 'ALL'} 
                  onChange={e => {
                    setCurrentOrgId(e.target.value);
                    onExternalOrgChange?.(e.target.value);
                  }}
                  className="px-3 py-2.5 rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 text-xs font-bold text-stone-800 dark:text-slate-200 outline-none focus:border-amber-500 cursor-pointer"
              >
                  <option value="ALL">همه سازمان‌ها ({organizations.length})</option>
                  {organizations.map(org => {
                      const cleanName = (org.name || '').replace(/\s*\((کارفرما|مشاور|پیمانکار)\)\s*$/gi, '').trim();
                      return (
                        <option key={org.id} value={org.id}>{cleanName} ({getOrgTypeLabel(org.type)})</option>
                      );
                  })}
              </select>
            )}

            {/* Search Input */}
            <div className="relative flex-1 min-w-[190px] md:w-56">
              <Search size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                placeholder="جستجو در کاربران..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full pr-10 pl-4 py-2.5 rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 text-xs font-bold outline-none focus:border-amber-500"
              />
            </div>

            {/* Role Filter */}
            <select
              value={roleFilter}
              onChange={e => setRoleFilter(e.target.value)}
              className="px-3 py-2.5 rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 text-xs font-bold outline-none focus:border-amber-500"
            >
              <option value="ALL">همه نقش‌ها</option>
              <option value="ORG_ADMIN">مدیر پروژه / ادمین</option>
              <option value="ORG_MANAGER">سرپرست کارگاه / مدیر</option>
              <option value="ORG_USER">کاربر عادی / کارشناس</option>
            </select>

            {/* Status Filter */}
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="px-3 py-2.5 rounded-xl border border-stone-200 dark:border-slate-700 bg-stone-50 dark:bg-slate-800 text-xs font-bold outline-none focus:border-amber-500"
            >
              <option value="ALL">همه وضعیت‌ها</option>
              <option value="ACTIVE">فقط فعال‌ها</option>
              <option value="INACTIVE">فقط غیرفعال‌ها</option>
            </select>

            {embeddedMode && (
              <button
                type="button"
                onClick={() => { 
                  setEditingUser(null);
                  setModalError(null);
                  setFormData({ 
                    username: '', 
                    fullName: '', 
                    jobLevel: '',
                    jobTitle: '',
                    department: '',
                    role: 'ORG_USER', 
                    isActive: true, 
                    password: '', 
                    securityCode: '',
                    projectIds: allowedProjects.map(p => String(p.id)), 
                    permissions: SystemAdminService.getStandardPermissions('', 'ORG_USER') 
                  }); 
                  setIsModalOpen(true); 
                }}
                className="bg-amber-600 hover:bg-stone-900 text-white font-bold px-4 py-2.5 rounded-xl text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer whitespace-nowrap"
              >
                <UserPlus size={16} />
                تعریف کاربر جدید سیستم
              </button>
            )}
          </div>
        </div>

        {/* Users Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead className="bg-stone-50 dark:bg-slate-800/60 border-b border-stone-100 dark:border-slate-800">
              <tr>
                <th className="p-4 md:p-5 text-xs font-black text-stone-500">کاربر و نام کاربری</th>
                <th className="p-4 md:p-5 text-xs font-black text-stone-500">نام و نام خانوادگی</th>
                <th className="p-4 md:p-5 text-xs font-black text-stone-500">سمت و عنوان شغلی</th>
                <th className="p-4 md:p-5 text-xs font-black text-stone-500">نقش در سامانه</th>
                <th className="p-4 md:p-5 text-xs font-black text-stone-500">پروژه‌های مجاز</th>
                <th className="p-4 md:p-5 text-xs font-black text-stone-500">وضعیت</th>
                <th className="p-4 md:p-5 text-xs font-black text-stone-500 text-center">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-stone-400 font-bold">
                    هیچ کاربری با مشخصات فیلترشده یافت نشد.
                  </td>
                </tr>
              ) : (
                filteredUsers.map(user => {
                  const linkedPhoto = user.avatar || (user.personnelId ? HRService.getPersonnelById(user.personnelId)?.photo : undefined);
                  return (
                  <tr key={user.id} className="hover:bg-amber-50/30 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="p-4 md:p-5 font-bold text-stone-800 dark:text-stone-200">
                      <div className="flex items-center gap-2.5">
                        {linkedPhoto ? (
                          <img
                            src={linkedPhoto}
                            alt={user.fullName}
                            className="w-9 h-9 rounded-xl object-cover shrink-0 border border-stone-200 dark:border-slate-700 shadow-2xs"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-800 dark:text-amber-300 font-black text-xs flex items-center justify-center shrink-0">
                            {user.fullName.slice(0, 1)}
                          </div>
                        )}
                        <div>
                          <div className="font-mono text-xs text-stone-900 dark:text-stone-100 font-black">{user.username}</div>
                          <div className="text-[10px] text-stone-400">کد کاربر: {user.id.slice(0, 8)}</div>
                        </div>
                      </div>
                    </td>

                    <td className="p-4 md:p-5 font-black text-stone-900 dark:text-stone-100 text-xs md:text-sm">
                      <div>{user.fullName}</div>
                      {(() => {
                        const uOrg = organizations.find(o => o.id === user.orgId);
                        if (!uOrg) return null;
                        const cleanOrgName = (uOrg.name || '').replace(/\s*\((کارفرما|مشاور|پیمانکار)\)\s*$/gi, '').trim();
                        return (
                          <div className="mt-1 flex items-center gap-1 flex-wrap">
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-black border ${getOrgTypeBadge(uOrg.type)}`}>
                              {getOrgTypeLabel(uOrg.type)}: {cleanOrgName}
                            </span>
                          </div>
                        );
                      })()}
                    </td>

                    <td className="p-4 md:p-5 font-bold text-stone-600 dark:text-stone-300 text-xs">
                      <div className="font-black text-stone-800 dark:text-stone-100">{user.jobLevel || '-'}</div>
                      <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">{user.jobTitle || 'بدون عنوان شغلی'}</div>
                      {user.department && (
                        <div className="text-[10px] text-stone-500 dark:text-stone-400 font-bold mt-0.5">واحد: {user.department}</div>
                      )}
                      {user.securityCode && (
                        <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-bold mt-0.5">کد امنیتی: {user.securityCode}</div>
                      )}
                    </td>

                    <td className="p-4 md:p-5">
                      <div className="space-y-1">
                        {user.role === 'ORG_ADMIN' && <span className="inline-block bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300 px-2.5 py-1 rounded-lg text-xs font-black border border-purple-200">مدیر پروژه (ادمین)</span>}
                        {user.role === 'ORG_MANAGER' && <span className="inline-block bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 px-2.5 py-1 rounded-lg text-xs font-black border border-amber-200">سرپرست کارگاه</span>}
                        {user.role === 'ORG_USER' && <span className="inline-block bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300 px-2.5 py-1 rounded-lg text-xs font-black border border-slate-200">کاربر کارشناس</span>}
                        {(() => {
                          const permSum = SystemAdminService.getUserPermissionSummary(user);
                          return (
                            <div className="flex flex-wrap items-center gap-1 pt-0.5">
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 border border-stone-200/70 dark:border-slate-700">
                                {permSum.visibleCount}/{permSum.totalCount} ماژول
                              </span>
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                                permSum.finalApproveCount > 0
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                  : permSum.approveCount > 0
                                  ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                                  : permSum.editableCount === 0
                                  ? 'bg-stone-100 dark:bg-slate-800 text-stone-500 dark:text-slate-400'
                                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                              }`}>
                                {permSum.modeLabel}
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                    </td>

                    <td className="p-4 md:p-5 text-xs text-stone-600">
                      {user.projectIds && user.projectIds.length > 0 ? (
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {user.projectIds.map(pid => {
                            const proj = allowedProjects.find(p => String(p.id) === String(pid)) || SystemAdminService.getProjects().find(p => String(p.id) === String(pid));
                            return proj ? (
                              <span key={pid} className="bg-stone-100 dark:bg-slate-800 text-stone-800 dark:text-stone-200 px-2 py-0.5 rounded text-[11px] font-bold border border-stone-200 dark:border-slate-700">
                                {proj.name}
                              </span>
                            ) : null;
                          })}
                        </div>
                      ) : (
                        <span className="text-stone-400 text-xs font-bold">بدون پروژه تخصیصی</span>
                      )}
                    </td>

                    <td className="p-4 md:p-5">
                      {user.isActive ? (
                        <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400 px-2.5 py-1 rounded-full text-xs font-black border border-emerald-200">
                          <CheckCircle size={12} /> فعال
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-400 px-2.5 py-1 rounded-full text-xs font-black border border-red-200">
                          <XCircle size={12} /> غیرفعال
                        </span>
                      )}
                    </td>

                    <td className="p-4 md:p-5 text-center">
                      <div className="flex items-center justify-center gap-1">
                        {onViewPersonnelDossier && user.personnelId && (
                          <button
                            type="button"
                            onClick={() => onViewPersonnelDossier(user.personnelId!)}
                            className="p-2 text-stone-600 hover:text-blue-600 hover:bg-blue-50 dark:text-slate-400 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                            title="مشاهده پرونده پرسنلی در کارگزینی"
                          >
                            <FileText size={16} />
                          </button>
                        )}
                        {canEditUser(user) ? (
                          <>
                            <button 
                              onClick={() => handleEditUser(user)} 
                              className="p-2 text-amber-600 hover:bg-amber-50 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer" 
                              title="ویرایش و دسترسی‌ها"
                            >
                              <Edit2 size={16} />
                            </button>

                            <button 
                              onClick={() => { setResetPassId(user.id); setNewPassword(''); }} 
                              className="p-2 text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer" 
                              title="تغییر رمز عبور"
                            >
                              <KeyRound size={16} />
                            </button>

                            <button 
                              onClick={() => setToggleActiveUser(user)} 
                              className={`p-2 rounded-xl transition-colors cursor-pointer ${user.isActive ? 'text-amber-600 hover:bg-amber-50' : 'text-emerald-600 hover:bg-emerald-50'}`} 
                              title={user.isActive ? "غیرفعال‌سازی حساب" : "فعال‌سازی حساب"}
                            >
                              {user.isActive ? <XCircle size={16}/> : <CheckCircle size={16}/>}
                            </button>

                            <button 
                              onClick={() => {
                                setDeleteLinkedPersonnel(false);
                                setDeleteUserId(user.id);
                              }} 
                              className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer" 
                              title="حذف کاربر"
                            >
                              <Trash2 size={16}/>
                            </button>
                          </>
                        ) : (
                          <span 
                            className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 rounded-xl border border-amber-200 dark:border-amber-800/50 flex items-center justify-center gap-1 font-semibold"
                            title="ویرایش و حذف مدیر ارشد سازمان فقط توسط مدیر کل سیستم امکان‌پذیر است"
                          >
                            <Lock size={12} className="text-amber-600 dark:text-amber-400" />
                            مدیریت توسط مدیر کل سیستم
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL 1: Create / Edit System User with Permissions Matrix */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-stone-950/70 z-50 flex items-center justify-center p-4 backdrop-blur-sm overflow-y-auto">
          <div ref={modalContainerRef} className="bg-white dark:bg-slate-900 rounded-3xl max-w-5xl w-full p-6 md:p-8 shadow-2xl border border-stone-200 dark:border-slate-800 my-8 max-h-[90vh] overflow-y-auto no-scrollbar">
            <div className="flex justify-between items-center mb-6 border-b border-stone-100 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-amber-500 text-stone-950 rounded-2xl font-black">
                  <UserPlus size={20} />
                </div>
                <div>
                  <h2 className="text-lg font-black text-stone-900 dark:text-stone-100">
                    {editingUser ? 'ویرایش اطلاعات و دسترسی‌های کاربر' : 'تعریف کاربر جدید در سازمان'}
                  </h2>
                  <p className="text-xs text-stone-500 font-bold">اتصال مستقیم حساب به پرونده پرسنلی منابع انسانی</p>
                </div>
              </div>
              <button onClick={() => setIsModalOpen(false)} className="p-2 text-stone-400 hover:text-stone-700"><XCircle size={20}/></button>
            </div>

            <form onSubmit={handleSaveUser} className="space-y-6">
              {modalError && (
                <div className="p-4 bg-red-50 dark:bg-red-950/50 border-2 border-red-200 dark:border-red-800/80 rounded-2xl text-xs font-bold text-red-700 dark:text-red-300 flex items-center justify-between shadow-sm">
                  <div className="flex items-center gap-2.5">
                    <AlertCircle size={20} className="shrink-0 text-red-500" />
                    <span>{modalError}</span>
                  </div>
                  <button type="button" onClick={() => setModalError(null)} className="text-red-400 hover:text-red-700 p-1">
                    <XCircle size={18} />
                  </button>
                </div>
              )}
              
              {/* Personnel Picker (Mandatory linkage to HR) */}
              {editingUser ? (
                <div className="p-4 bg-emerald-50/80 dark:bg-emerald-950/30 rounded-2xl border-2 border-emerald-300 dark:border-emerald-500/30 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    {(formData.avatar || editingUser.avatar || (editingUser.personnelId && HRService.getPersonnelById(editingUser.personnelId)?.photo)) ? (
                      <img
                        src={formData.avatar || editingUser.avatar || HRService.getPersonnelById(editingUser.personnelId!)?.photo}
                        alt={formData.fullName || editingUser.fullName}
                        className="w-11 h-11 rounded-xl object-cover border border-emerald-300 dark:border-emerald-700 shrink-0"
                      />
                    ) : (
                      <div className="p-2.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl">
                        <UserCheck size={22} />
                      </div>
                    )}
                    <div>
                      <div className="text-xs font-black text-emerald-950 dark:text-emerald-200">
                        متصل به پرونده پرسنلی: {formData.fullName || editingUser.fullName}
                      </div>
                      <div className="text-[11px] text-emerald-800 dark:text-emerald-300 font-semibold mt-0.5">
                        سمت: {formData.jobLevel || editingUser.jobLevel} {formData.jobTitle ? `(${formData.jobTitle})` : ''} {formData.department ? `| واحد: ${formData.department}` : ''}
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 font-bold px-3 py-1 rounded-full border border-emerald-200 dark:border-emerald-800">
                    پرونده تاییدشده
                  </span>
                </div>
              ) : (
                <div className="p-4 bg-amber-50/80 dark:bg-amber-950/30 rounded-2xl border-2 border-amber-300 dark:border-amber-500/30 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-black text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                      <Users size={16} className="text-amber-700 dark:text-amber-400" />
                      انتخاب پرسنل ثبت‌شده از منابع انسانی (الزامی) *
                    </label>
                    <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 bg-amber-200/60 dark:bg-amber-900/40 px-2 py-0.5 rounded-md">
                      عدم امکان تعریف پرسنل آزاد
                    </span>
                  </div>
                  
                  {availablePersonnel.length === 0 ? (
                    <div className="p-4 bg-amber-100/70 dark:bg-amber-950/60 rounded-xl border border-amber-300 dark:border-amber-700/50 space-y-2 text-stone-800 dark:text-stone-200">
                      <div className="flex items-center gap-2 text-xs font-black text-amber-900 dark:text-amber-300">
                        <AlertCircle size={16} className="text-amber-600 shrink-0" />
                        <span>هیچ پرسنل ثبت‌شده‌ای بدون حساب کاربری در این سازمان موجود نیست</span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-stone-600 dark:text-stone-300">
                        تعریف حساب کاربری آزاد و متفرقه بدون داشتن پرونده پرسنلی مسدود است. برای ایجاد کاربر جدید، ابتدا فرد مورد نظر را در بخش <strong>«پرونده‌های پرسنلی و کارگزینی»</strong> ثبت نمایید.
                      </p>
                    </div>
                  ) : (
                    <>
                      <select 
                        required 
                        value={formData.personnelId || ''} 
                        onChange={e => {
                          const pId = e.target.value;
                          const selected = availablePersonnel.find(p => p.id === pId);
                          if (selected) {
                            const normalizedSelectedLevel = normalizeJobLevel(selected.jobLevel);
                            let calculatedRole: 'ORG_ADMIN' | 'ORG_MANAGER' | 'ORG_USER' = 'ORG_USER';
                            if (normalizedSelectedLevel === 'سرپرست کارگاه') calculatedRole = 'ORG_MANAGER';
                            else if ((normalizedSelectedLevel === 'مدیر پروژه' || normalizedSelectedLevel === 'مدیر ارشد سازمان') && userRole === 'SYSTEM_ADMIN') calculatedRole = 'ORG_ADMIN';

                            const stdPerms = SystemAdminService.getStandardPermissions(normalizedSelectedLevel, calculatedRole, selected.department);

                            const autoUsername = selected.personnelCode ? `user_${selected.personnelCode}` : `user_${selected.id.slice(0, 5)}`;

                            setFormData({
                              ...formData,
                              personnelId: selected.id,
                              username: autoUsername,
                              fullName: selected.fullName,
                              jobLevel: normalizedSelectedLevel,
                              jobTitle: selected.jobTitle || '',
                              department: selected.department || '',
                              avatar: selected.photo,
                              role: calculatedRole,
                              permissions: stdPerms
                            });
                          } else {
                            setFormData({ ...formData, personnelId: '', fullName: '', jobLevel: '', jobTitle: '', department: '', avatar: undefined });
                          }
                        }}
                        className="w-full px-4 py-3 rounded-xl border-2 border-amber-400 focus:border-amber-600 outline-none font-bold bg-white dark:bg-slate-800 text-stone-800 dark:text-stone-100 text-xs md:text-sm"
                      >
                        <option value="">-- لطفاً پرسنل ثبت‌شده را از لیست انتخاب کنید --</option>
                        {availablePersonnel.map(p => {
                          const pOrg = organizations.find(o => o.id === p.orgId);
                          const orgSuffix = pOrg ? ` | سازمان: ${pOrg.name}` : '';
                          return (
                            <option key={p.id} value={p.id}>
                              {p.fullName} - سمت: {p.jobLevel} ({p.jobTitle || 'بدون عنوان'}) {p.department ? `| واحد: ${p.department}` : ''}{orgSuffix} [کد پرسنلی: {p.personnelCode}]
                            </option>
                          );
                        })}
                      </select>

                      {formData.personnelId && (
                        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl border border-emerald-300 dark:border-emerald-700/50 flex items-center justify-between text-xs font-bold text-emerald-900 dark:text-emerald-200">
                          <div className="flex items-center gap-2.5">
                            {formData.avatar ? (
                              <img src={formData.avatar} alt={formData.fullName} className="w-9 h-9 rounded-xl object-cover border border-emerald-300 dark:border-emerald-700 shrink-0" />
                            ) : (
                              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                            )}
                            <span>پرسنل انتخاب‌شده: {formData.fullName} ({formData.jobLevel})</span>
                          </div>
                          <span className="text-[10px] bg-emerald-200/60 dark:bg-emerald-900/60 px-2 py-0.5 rounded text-emerald-800 dark:text-emerald-200">
                            اطلاعات شغلی همگام شد
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Account Details Form Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-stone-600 dark:text-stone-300 mb-2">نام کاربری ورود (انگلیسی) *</label>
                  <input 
                    required 
                    value={formData.username || ''} 
                    onChange={e => setFormData({...formData, username: e.target.value})} 
                    className="w-full px-4 py-3 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-stone-800 dark:text-stone-100 font-mono text-sm outline-none focus:border-amber-500" 
                    placeholder="مثال: m_nasrollah" 
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-600 dark:text-stone-300 mb-2">رمز عبور ورود *</label>
                  <input 
                    type="password"
                    required={!editingUser} 
                    value={formData.password || ''} 
                    onChange={e => setFormData({...formData, password: e.target.value})} 
                    className="w-full px-4 py-3 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-stone-800 dark:text-stone-100 font-mono text-sm outline-none focus:border-amber-500" 
                    placeholder={editingUser ? 'فقط در صورت نیاز به تغییر وارد کنید' : 'حداقل ۶ کاراکتر'} 
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-600 dark:text-stone-300 mb-2">رمز دو مرحله‌ای / کد امنیتی (جهت بازیابی رمز عبور)</label>
                  <input 
                    type="text"
                    value={formData.securityCode || ''} 
                    onChange={e => setFormData({...formData, securityCode: e.target.value})} 
                    className="w-full px-4 py-3 rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50/50 dark:bg-slate-800 text-stone-900 dark:text-stone-100 font-mono text-sm outline-none focus:border-amber-500 font-bold" 
                    placeholder="کد امنیتی دلخواه (مثلاً: 1234)" 
                  />
                  <span className="text-[10px] text-amber-700 dark:text-amber-400 mt-1 block font-bold">
                    * جهت احراز هویت در فرم فراموشی رمز عبور در صفحه لاگین
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-600 dark:text-stone-300 mb-2">نام و نام خانوادگی (خوانی از HR)</label>
                  <input 
                    readOnly 
                    value={formData.fullName || ''} 
                    className="w-full px-4 py-3 rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-stone-300 font-bold outline-none cursor-not-allowed text-xs md:text-sm" 
                    placeholder="دریافت خودکار از HR"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-600 dark:text-stone-300 mb-2">واحد سازمانی / مدیریت (خوانی از HR)</label>
                  <input 
                    readOnly 
                    value={formData.department || ''} 
                    className="w-full px-4 py-3 rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-stone-300 font-bold outline-none cursor-not-allowed text-xs md:text-sm" 
                    placeholder="دریافت خودکار از HR"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-600 dark:text-stone-300 mb-2">سمت سازمانی (خوانی از HR)</label>
                  <input 
                    readOnly 
                    value={formData.jobLevel || ''} 
                    className="w-full px-4 py-3 rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-stone-300 font-bold outline-none cursor-not-allowed text-xs md:text-sm" 
                    placeholder="دریافت خودکار از HR"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-stone-600 dark:text-stone-300 mb-2">عنوان شغلی دقیق (خوانی از HR)</label>
                  <input 
                    readOnly 
                    value={formData.jobTitle || ''} 
                    className="w-full px-4 py-3 rounded-xl border border-stone-200 dark:border-slate-800 bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-stone-300 font-bold outline-none cursor-not-allowed text-xs md:text-sm" 
                    placeholder="دریافت خودکار از HR"
                  />
                </div>
              </div>

              {/* System Role Picker */}
              <div>
                <label className="block text-xs font-bold text-stone-600 dark:text-stone-300 mb-2">نقش سیستمی کاربر در سازمان</label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      const std = SystemAdminService.getStandardPermissions(formData.jobLevel || '', 'ORG_USER', formData.department);
                      setFormData({ ...formData, role: 'ORG_USER', permissions: std });
                    }}
                    className={`p-3.5 rounded-2xl border text-right transition-all ${formData.role === 'ORG_USER' ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200 font-black' : 'border-stone-200 dark:border-slate-800 text-stone-600 dark:text-stone-400'}`}
                  >
                    <div className="text-xs font-black">کاربر عادی (کارشناس)</div>
                    <div className="text-[10px] opacity-75 mt-0.5">دسترسی استاندارد ماژول‌های مجاز</div>
                  </button>

                  <button
                    type="button"
                    disabled={userRole !== 'SYSTEM_ADMIN' && !isProjectManager}
                    onClick={() => {
                      if (userRole !== 'SYSTEM_ADMIN' && !isProjectManager) return;
                      const std = SystemAdminService.getStandardPermissions(formData.jobLevel || 'سرپرست کارگاه', 'ORG_MANAGER', formData.department);
                      setFormData({ ...formData, role: 'ORG_MANAGER', permissions: std });
                    }}
                    className={`p-3.5 rounded-2xl border text-right transition-all relative ${
                      userRole !== 'SYSTEM_ADMIN' && !isProjectManager
                        ? 'opacity-50 cursor-not-allowed bg-stone-100 dark:bg-slate-800/60 border-stone-200 dark:border-slate-800 text-stone-400'
                        : formData.role === 'ORG_MANAGER'
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200 font-black'
                          : 'border-stone-200 dark:border-slate-800 text-stone-600 dark:text-stone-400'
                    }`}
                  >
                    <div className="text-xs font-black flex items-center justify-between">
                      <span>سرپرست (مدیر واحد/کارگاه)</span>
                      {userRole !== 'SYSTEM_ADMIN' && !isProjectManager && <Lock size={12} className="text-stone-400 shrink-0" />}
                    </div>
                    <div className="text-[10px] opacity-75 mt-0.5">
                      {userRole === 'SYSTEM_ADMIN' || isProjectManager ? 'اختیارات تایید اولیه و نظارت' : 'فقط توسط مدیر پروژه قابل تعیین است'}
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={userRole !== 'SYSTEM_ADMIN'}
                    onClick={() => {
                      if (userRole !== 'SYSTEM_ADMIN') return;
                      const std = SystemAdminService.getStandardPermissions(formData.jobLevel || 'مدیر پروژه', 'ORG_ADMIN', formData.department);
                      setFormData({ ...formData, role: 'ORG_ADMIN', permissions: std });
                    }}
                    className={`p-3.5 rounded-2xl border text-right transition-all relative ${
                      userRole !== 'SYSTEM_ADMIN'
                        ? 'opacity-50 cursor-not-allowed bg-stone-100 dark:bg-slate-800/60 border-stone-200 dark:border-slate-800 text-stone-400'
                        : formData.role === 'ORG_ADMIN'
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200 font-black'
                          : 'border-stone-200 dark:border-slate-800 text-stone-600 dark:text-stone-400'
                    }`}
                  >
                    <div className="text-xs font-black flex items-center justify-between">
                      <span>مدیر پروژه (ادمین سازمان)</span>
                      {userRole !== 'SYSTEM_ADMIN' && <Lock size={12} className="text-stone-400 shrink-0" />}
                    </div>
                    <div className="text-[10px] opacity-75 mt-0.5">
                      {userRole === 'SYSTEM_ADMIN' ? 'دسترسی کامل مدیریتی و تایید نهایی' : 'فقط توسط مدیر کل سیستم قابل تعیین است'}
                    </div>
                  </button>
                </div>
              </div>

              {/* Project Assignments */}
              <div>
                <label className="block text-xs font-bold text-stone-600 dark:text-stone-300 mb-2">تخصیص پروژه‌های مجاز برای این کاربر</label>
                <div className="p-4 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-stone-200 dark:border-slate-700 flex flex-wrap gap-2">
                  {allowedProjects.length === 0 ? (
                    <span className="text-xs font-bold text-stone-500 dark:text-stone-400">
                      در حال حاضر پروژه‌ای برای این سازمان ثبت یا تخصیص داده نشده است؛ پس از تعریف پروژه می‌توانید دسترسی را مشخص کنید.
                    </span>
                  ) : allowedProjects.map(proj => {
                    const isAssigned = (formData.projectIds || []).map(String).includes(String(proj.id));
                    return (
                      <button
                        key={proj.id}
                        type="button"
                        onClick={() => toggleProject(String(proj.id))}
                        className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                          isAssigned 
                            ? 'bg-amber-500 text-stone-950 shadow-sm font-black' 
                            : 'bg-white dark:bg-slate-900 text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-slate-700'
                        }`}
                      >
                        {isAssigned ? <CheckCircle size={14} /> : <div className="w-3.5 h-3.5 rounded-full border border-stone-400" />}
                        {proj.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Module Permissions Matrix (8-Column Unified Editor) */}
              <div className="space-y-3">
                <PermissionMatrixEditor
                  permissions={formData.permissions || []}
                  onChange={(nextPermissions) => setFormData({ ...formData, permissions: nextPermissions })}
                  role={formData.role || 'ORG_USER'}
                  jobLevel={formData.jobLevel || ''}
                  department={formData.department || ''}
                  orgType={
                    (editingUser?.orgId ? organizations.find(o => o.id === editingUser.orgId)?.type : undefined) ||
                    (formData.personnelId ? organizations.find(o => o.id === HRService.getPersonnelById(formData.personnelId!)?.orgId)?.type : undefined) ||
                    currentOrg?.type
                  }
                />

                {editingUser && editingPermissionAuditLogs.length > 0 && (
                  <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700/80 space-y-2">
                    <div className="text-[11px] font-black text-stone-700 dark:text-slate-200 flex items-center gap-1.5">
                      <ShieldCheck size={14} className="text-amber-500" />
                      <span>تاریخچه اخیر تغییرات ماتریس دسترسی این کاربر</span>
                    </div>
                    <div className="space-y-1.5 max-h-28 overflow-y-auto">
                      {editingPermissionAuditLogs.map((log: any) => (
                        <div key={log.id} className="text-[10px] text-stone-600 dark:text-slate-300 bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-lg border border-stone-200/70 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <span className="font-bold">{log.details}</span>
                          <span className="font-mono text-[9px] text-stone-400 shrink-0">{log.date} | توسط {log.user}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {modalError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/80 rounded-xl text-xs font-bold text-red-700 dark:text-red-300 flex items-center gap-2">
                  <AlertCircle size={16} className="shrink-0 text-red-500" />
                  <span>{modalError}</span>
                </div>
              )}

              {/* Submit Controls */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-stone-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-slate-800"
                >
                  انصراف
                </button>

                <button
                  type="submit"
                  disabled={!formData.personnelId && !editingUser}
                  className={`font-black px-6 py-2.5 rounded-xl text-xs md:text-sm shadow-md transition-all ${
                    !formData.personnelId && !editingUser
                      ? 'bg-stone-200 dark:bg-slate-800 text-stone-400 dark:text-stone-500 cursor-not-allowed border border-stone-300 dark:border-slate-700'
                      : 'bg-amber-500 hover:bg-amber-600 text-stone-950 cursor-pointer hover:shadow-lg'
                  }`}
                >
                  ذخیره حساب کاربری و دسترسی‌ها
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: Reset Password */}
      {resetPassId && (
        <div className="fixed inset-0 bg-stone-950/70 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-stone-200 dark:border-slate-800">
            <h3 className="text-base font-black text-stone-900 dark:text-stone-100 mb-4 flex items-center gap-2">
              <KeyRound size={20} className="text-amber-500" />
              تغییر رمز عبور کاربر
            </h3>
            
            <input 
              type="password"
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              placeholder="رمز عبور جدید را وارد کنید"
              className="w-full px-4 py-3 rounded-xl border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-sm font-bold mb-6 outline-none focus:border-amber-500"
            />

            <div className="flex items-center justify-end gap-2">
              <button 
                onClick={() => setResetPassId(null)}
                className="px-4 py-2 text-xs font-bold text-stone-600 dark:text-stone-300"
              >
                انصراف
              </button>
              <button 
                onClick={handleResetPassword}
                className="bg-amber-500 text-stone-950 font-black px-5 py-2 rounded-xl text-xs"
              >
                ثبت رمز عبور جدید
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete and Toggle Active Modals */}
      <DeleteModal
        isOpen={!!deleteUserId}
        title="حذف حساب کاربری سازمان"
        description={`آیا از حذف کامل حساب کاربری ${deleteTargetUser?.fullName ? `«${deleteTargetUser.fullName}»` : ''} اطمینان دارید؟ این حساب و نشست‌های آن برای همیشه مسدود خواهد شد.`}
        onConfirm={confirmDelete}
        onClose={() => {
          setDeleteUserId(null);
          setDeleteLinkedPersonnel(false);
        }}
      >
        {deleteTargetLinkedPersonnel && HRService.canManagePersonnel(userRole, deleteTargetLinkedPersonnel) && (
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 cursor-pointer text-right">
            <input
              type="checkbox"
              checked={deleteLinkedPersonnel}
              onChange={(e) => setDeleteLinkedPersonnel(e.target.checked)}
              className="mt-0.5 rounded border-amber-400 text-red-600 focus:ring-red-500"
            />
            <div className="text-xs leading-relaxed">
              <div className="font-black text-amber-950 dark:text-amber-200">
                حذف هم‌زمان پرونده پرسنلی متناظر از کارگزینی ({deleteTargetLinkedPersonnel.fullName} — #{deleteTargetLinkedPersonnel.personnelCode})
              </div>
              <div className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">
                در صورت تیک زدن، فرد به فهرست «در انتظار تخصیص حساب» منتقل نمی‌شود و پرونده نیز کامل حذف می‌گردد.
              </div>
            </div>
          </label>
        )}
      </DeleteModal>

      <DeleteModal
        isOpen={!!deletePendingPersonnelId}
        title="حذف پرونده از کارگزینی و انتظار"
        description="آیا از حذف دائمی این پرونده پرسنلی اطمینان دارید؟ پس از حذف، دیگر در کارگزینی و فهرست انتظار تخصیص حساب نمایش داده نخواهد شد."
        onConfirm={confirmDeletePendingPersonnel}
        onClose={() => setDeletePendingPersonnelId(null)}
      />

      <DeleteModal
        isOpen={!!toggleActiveUser}
        title={toggleActiveUser?.isActive ? "غیرفعال‌سازی کاربر" : "فعال‌سازی کاربر"}
        description={`آیا از ${toggleActiveUser?.isActive ? 'غیرفعال‌سازی' : 'فعال‌سازی'} حساب کاربری ${toggleActiveUser?.fullName} اطمینان دارید؟`}
        onConfirm={confirmDeactivate}
        onClose={() => setToggleActiveUser(null)}
      />

    </div>
  );
};

export default OrgUsers;
