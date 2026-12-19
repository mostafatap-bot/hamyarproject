
import React, { useState, useEffect, useMemo } from 'react';
import { SystemAdminService } from '../../services/systemAdminService';
import { Organization, SystemProject, OrgProjectAccess, OrganizationType } from '../../systemAdminTypes';
import { 
  Plus, Trash2, CheckCircle2, XCircle, Edit2, Search, Filter, 
  Building2, Layers, CheckSquare, Square, Check, X, ShieldCheck,
  ToggleLeft, ToggleRight, ArrowRight, RefreshCw, AlertCircle, AlertTriangle
} from 'lucide-react';
import DeleteModal from '../../components/DeleteModal';

const ProjectAssignments: React.FC = () => {
  const [accessList, setAccessList] = useState<OrgProjectAccess[]>([]);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [projects, setProjects] = useState<SystemProject[]>([]);
  
  // Modals & Forms
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAccess, setEditingAccess] = useState<OrgProjectAccess | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Multi-assignment Form State
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [initialOrgAssignedIds, setInitialOrgAssignedIds] = useState<string[]>([]);
  const [isAccessActive, setIsAccessActive] = useState<boolean>(true);
  const [projectSearchInModal, setProjectSearchInModal] = useState<string>('');
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  // Main Table Filter & Search
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [filterOrgId, setFilterOrgId] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'inactive'>('all');

  useEffect(() => {
    loadData();
  }, []);

  const loadData = () => {
    setAccessList(SystemAdminService.getAccess());
    setOrgs(SystemAdminService.getOrganizations());
    setProjects(SystemAdminService.getProjects());
  };

  // Open modal for new batch assignment or modifying existing assignments
  const handleOpenNewModal = (preselectedOrgId?: string) => {
    setEditingAccess(null);
    const initialOrgId = preselectedOrgId || (orgs.find(o => o.isActive)?.id || '');
    setSelectedOrgId(initialOrgId);
    
    // Pre-select projects currently assigned to this org
    if (initialOrgId) {
      const currentAssigned = accessList
        .filter(a => a.orgId === initialOrgId)
        .map(a => String(a.projectId).trim());
      setSelectedProjectIds(currentAssigned);
      setInitialOrgAssignedIds(currentAssigned);
    } else {
      setSelectedProjectIds([]);
      setInitialOrgAssignedIds([]);
    }
    
    setIsAccessActive(true);
    setProjectSearchInModal('');
    setSaveSuccessMsg(null);
    setIsModalOpen(true);
  };

  // Handle change of org in modal
  const handleOrgChangeInModal = (orgId: string) => {
    setSelectedOrgId(orgId);
    if (orgId) {
      const currentAssigned = accessList
        .filter(a => a.orgId === orgId)
        .map(a => String(a.projectId).trim());
      setSelectedProjectIds(currentAssigned);
      setInitialOrgAssignedIds(currentAssigned);
    } else {
      setSelectedProjectIds([]);
      setInitialOrgAssignedIds([]);
    }
  };

  // Toggle single project selection in modal
  const toggleProjectSelection = (projectId: string) => {
    const pId = String(projectId).trim();
    setSelectedProjectIds(prev => 
      prev.includes(pId) ? prev.filter(id => id !== pId) : [...prev, pId]
    );
  };

  // Select all visible projects in modal
  const handleSelectAllVisible = () => {
    const visibleIds = filteredProjectsInModal.map(p => String(p.id).trim());
    setSelectedProjectIds(prev => Array.from(new Set([...prev, ...visibleIds])));
  };

  // Deselect all visible projects in modal
  const handleDeselectAllVisible = () => {
    const visibleIds = new Set(filteredProjectsInModal.map(p => String(p.id).trim()));
    setSelectedProjectIds(prev => prev.filter(id => !visibleIds.has(id)));
  };

  // Select only unassigned projects for this org
  const handleSelectUnassigned = () => {
    const assignedSet = new Set(
      accessList.filter(a => a.orgId === selectedOrgId).map(a => String(a.projectId).trim())
    );
    const unassignedVisibleIds = filteredProjectsInModal
      .map(p => String(p.id).trim())
      .filter(id => !assignedSet.has(id));
    setSelectedProjectIds(prev => Array.from(new Set([...prev, ...unassignedVisibleIds])));
  };

  // Calculate live changes (added / removed / unchanged)
  const assignmentDiff = useMemo(() => {
    if (!selectedOrgId) return { added: [], removed: [], kept: [] };
    const currentSet = new Set(selectedProjectIds);
    const initialSet = new Set(initialOrgAssignedIds);

    const added = selectedProjectIds.filter(id => !initialSet.has(id));
    const removed = initialOrgAssignedIds.filter(id => !currentSet.has(id));
    const kept = selectedProjectIds.filter(id => initialSet.has(id));

    return { added, removed, kept };
  }, [selectedOrgId, selectedProjectIds, initialOrgAssignedIds]);

  // Save batch or single access (synchronizing additions and removals)
  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrgId) {
      return;
    }

    if (editingAccess) {
      // Editing a single assignment
      const updated: OrgProjectAccess = {
        ...editingAccess,
        orgId: selectedOrgId,
        projectId: selectedProjectIds[0] || editingAccess.projectId,
        isActive: isAccessActive
      };
      SystemAdminService.saveAccess(updated);
      setIsModalOpen(false);
      loadData();
      return;
    }

    // If nothing selected and org had no assignments previously, nothing to do
    if (selectedProjectIds.length === 0 && initialOrgAssignedIds.length === 0) {
      return;
    }

    // Synchronize assignments (add checked, remove unchecked, keep existing)
    SystemAdminService.syncOrgProjectsAccess(selectedOrgId, selectedProjectIds, isAccessActive);
    
    const orgName = getOrgName(selectedOrgId);
    const { added, removed } = assignmentDiff;
    
    let summaryText = `تخصیص‌های سازمان "${orgName}" همگام‌سازی شد (مجموعاً ${selectedProjectIds.length.toLocaleString('fa-IR')} پروژه).`;
    if (selectedProjectIds.length === 0 && initialOrgAssignedIds.length > 0) {
      summaryText = `کلیه تخصیص‌های قبلی سازمان "${orgName}" (${initialOrgAssignedIds.length.toLocaleString('fa-IR')} پروژه) با موفقیت لغو و حذف گردید.`;
    } else if (added.length > 0 && removed.length > 0) {
      summaryText = `${added.length.toLocaleString('fa-IR')} پروژه اضافه شد و ${removed.length.toLocaleString('fa-IR')} پروژه از تخصیص سازمان "${orgName}" حذف گردید.`;
    } else if (added.length > 0) {
      summaryText = `${added.length.toLocaleString('fa-IR')} پروژه جدید با موفقیت به سازمان "${orgName}" اضافه گردید.`;
    } else if (removed.length > 0) {
      summaryText = `${removed.length.toLocaleString('fa-IR')} پروژه با موفقیت از تخصیص سازمان "${orgName}" کسر و حذف گردید.`;
    }

    setSaveSuccessMsg(summaryText);
    window.dispatchEvent(new Event('projects-updated'));
    window.dispatchEvent(new Event('cbs-contracts-updated'));
    loadData();

    setTimeout(() => {
      setIsModalOpen(false);
      setSaveSuccessMsg(null);
    }, 1200);
  };

  const toggleSingleAccessStatus = (access: OrgProjectAccess) => {
    const updated = { ...access, isActive: !access.isActive };
    SystemAdminService.saveAccess(updated);
    window.dispatchEvent(new Event('projects-updated'));
    window.dispatchEvent(new Event('cbs-contracts-updated'));
    loadData();
  };

  const confirmDelete = () => {
    if (deleteId) {
      SystemAdminService.deleteAccess(deleteId);
      setDeleteId(null);
      window.dispatchEvent(new Event('projects-updated'));
      window.dispatchEvent(new Event('cbs-contracts-updated'));
      loadData();
    }
  };

  const getOrgName = (id: string) => orgs.find(o => o.id === id)?.name || id;
  const getOrg = (id: string) => orgs.find(o => o.id === id);
  const getProject = (id: string) => projects.find(p => String(p.id).trim() === String(id).trim());
  const getProjectName = (id: string) => getProject(id)?.name || id;

  const handleEdit = (access: OrgProjectAccess) => {
    handleOpenNewModal(access.orgId);
  };

  const handleResetToInitial = () => {
    setSelectedProjectIds(initialOrgAssignedIds);
  };

  // Projects list in modal filtered by search
  const filteredProjectsInModal = useMemo(() => {
    return projects.filter(p => {
      if (!projectSearchInModal.trim()) return true;
      const term = projectSearchInModal.toLowerCase().trim();
      return (
        (p.name || '').toLowerCase().includes(term) ||
        (p.code || '').toLowerCase().includes(term) ||
        (p.createdByUsername || '').toLowerCase().includes(term) ||
        (p.status || '').toLowerCase().includes(term)
      );
    });
  }, [projects, projectSearchInModal]);

  // Existing assignments for selected org
  const existingOrgAssignedIds = useMemo(() => {
    if (!selectedOrgId) return new Set<string>();
    return new Set(
      accessList.filter(a => a.orgId === selectedOrgId).map(a => String(a.projectId).trim())
    );
  }, [accessList, selectedOrgId]);

  // Filtered access list for table
  const filteredAccessList = useMemo(() => {
    return accessList.filter(access => {
      if (filterOrgId !== 'all' && access.orgId !== filterOrgId) return false;
      if (filterStatus === 'active' && !access.isActive) return false;
      if (filterStatus === 'inactive' && access.isActive) return false;
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase().trim();
        const orgName = getOrgName(access.orgId).toLowerCase();
        const projName = getProjectName(access.projectId).toLowerCase();
        return orgName.includes(term) || projName.includes(term);
      }
      return true;
    });
  }, [accessList, filterOrgId, filterStatus, searchTerm, orgs, projects]);

  const getOrgTypeMeta = (type?: OrganizationType) => {
    switch (type) {
      case OrganizationType.EMPLOYER:
        return (
          <span className="text-[11px] font-black text-sky-700 dark:text-sky-400">
            کارفرما
          </span>
        );
      case OrganizationType.CONSULTANT:
        return (
          <span className="text-[11px] font-black text-violet-700 dark:text-violet-400">
            مشاور
          </span>
        );
      case OrganizationType.CONTRACTOR:
        return (
          <span className="text-[11px] font-black text-amber-700 dark:text-amber-400">
            پیمانکار
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn" dir="rtl">
      {/* Header Description */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-xl shrink-0">
            <Layers size={26} />
          </div>
          <div>
            <h1 className="text-xl md:text-2xl font-black text-stone-900 dark:text-slate-100">
              تخصیص پروژه‌ها به سازمان‌ها
            </h1>
            <p className="text-xs text-stone-500 dark:text-slate-400 font-bold mt-1">
              مدیریت دسترسی چندگانه سازمان‌های کارفرما، مشاور و پیمانکار به پروژه‌ها و قراردادهای CBS/فهرست‌بها
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleOpenNewModal()}
          className="bg-amber-600 hover:bg-stone-900 dark:hover:bg-amber-500 text-white dark:hover:text-stone-950 px-5 py-2.5 rounded-xl font-black text-xs md:text-sm flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus size={18} />
          <span>تخصیص چندگانه پروژه</span>
        </button>
      </div>

      {/* Summary Strip (Single Elevation) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-stone-500 dark:text-slate-400 block mb-1">
              کل تخصیص‌های ثبت‌شده
            </span>
            <span className="text-2xl font-black font-mono text-stone-900 dark:text-slate-100 tabular-nums">
              {accessList.length.toLocaleString('fa-IR')}
            </span>
          </div>
          <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Layers size={22} />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-stone-500 dark:text-slate-400 block mb-1">
              تخصیص‌های فعال
            </span>
            <span className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
              {accessList.filter(a => a.isActive).length.toLocaleString('fa-IR')}
            </span>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle2 size={22} />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-stone-500 dark:text-slate-400 block mb-1">
              سازمان‌های دارای پروژه
            </span>
            <span className="text-2xl font-black font-mono text-sky-600 dark:text-sky-400 tabular-nums">
              {new Set(accessList.map(a => a.orgId)).size.toLocaleString('fa-IR')}
            </span>
          </div>
          <div className="w-11 h-11 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
            <Building2 size={22} />
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="flex-1 relative">
          <Search size={17} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-stone-400 dark:text-slate-500" />
          <input
            type="text"
            placeholder="جستجوی سازمان یا نام پروژه..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-10 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-slate-100 placeholder-stone-400 dark:placeholder-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-amber-500 outline-none transition-colors"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 cursor-pointer"
              aria-label="پاک کردن جستجو"
            >
              <X size={15} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700">
            <Filter size={15} className="text-stone-400 dark:text-slate-500 shrink-0" />
            <select
              value={filterOrgId}
              onChange={e => setFilterOrgId(e.target.value)}
              className="bg-transparent text-xs font-bold text-stone-800 dark:text-slate-200 outline-none cursor-pointer"
            >
              <option value="all" className="bg-white dark:bg-slate-900">همه سازمان‌ها</option>
              {orgs.map(org => (
                <option key={org.id} value={org.id} className="bg-white dark:bg-slate-900">
                  {org.name} ({org.code})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/80 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700">
            <select
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value as any)}
              className="bg-transparent text-xs font-bold text-stone-800 dark:text-slate-200 outline-none cursor-pointer"
            >
              <option value="all" className="bg-white dark:bg-slate-900">همه وضعیت‌ها</option>
              <option value="active" className="bg-white dark:bg-slate-900">فقط فعال</option>
              <option value="inactive" className="bg-white dark:bg-slate-900">فقط غیرفعال</option>
            </select>
          </div>

          {(searchTerm || filterOrgId !== 'all' || filterStatus !== 'all') && (
            <button
              type="button"
              onClick={() => { setSearchTerm(''); setFilterOrgId('all'); setFilterStatus('all'); }}
              className="px-3 py-2 text-xs font-bold text-stone-600 dark:text-slate-300 hover:text-stone-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              پاکسازی فیلتر
            </button>
          )}
        </div>
      </div>

      {/* Main Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-5 py-3.5 text-xs font-black text-stone-500 dark:text-slate-400">سازمان و نقش</th>
                <th className="px-5 py-3.5 text-xs font-black text-stone-500 dark:text-slate-400">پروژه تخصیص‌یافته</th>
                <th className="px-5 py-3.5 text-xs font-black text-stone-500 dark:text-slate-400">کد قرارداد / شناسه</th>
                <th className="px-5 py-3.5 text-xs font-black text-stone-500 dark:text-slate-400 text-center">وضعیت دسترسی</th>
                <th className="px-5 py-3.5 text-xs font-black text-stone-500 dark:text-slate-400 text-center">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredAccessList.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-12 text-center">
                    <div className="flex flex-col items-center justify-center text-stone-400 dark:text-slate-500 gap-3">
                      <Layers size={34} className="opacity-40" />
                      <p className="font-bold text-sm text-stone-600 dark:text-slate-300">
                        هیچ موردی با فیلترهای جاری یافت نشد.
                      </p>
                      <button
                        type="button"
                        onClick={() => handleOpenNewModal()}
                        className="text-xs font-black text-amber-600 dark:text-amber-400 hover:underline mt-1 cursor-pointer"
                      >
                        ایجاد تخصیص جدید برای سازمان
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredAccessList.map(access => {
                  const org = getOrg(access.orgId);
                  const proj = getProject(access.projectId);
                  return (
                    <tr key={access.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                            <Building2 size={16} />
                          </div>
                          <div className="min-w-0">
                            <div className="font-black text-xs text-stone-900 dark:text-slate-100">
                              {org?.name || access.orgId}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-stone-500 dark:text-slate-400 font-bold tabular-nums">
                              <span>کد: {org?.code || '—'}</span>
                              {org?.type && <span aria-hidden="true">·</span>}
                              {getOrgTypeMeta(org?.type)}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-5 py-3.5">
                        <div className="font-black text-xs text-stone-900 dark:text-slate-100">
                          {proj?.name || getProjectName(access.projectId)}
                        </div>
                        <div className="text-[11px] text-stone-500 dark:text-slate-400 font-bold mt-0.5 font-mono tabular-nums">
                          شناسه: {access.projectId}
                        </div>
                      </td>

                      <td className="px-5 py-3.5">
                        <span className="font-mono font-bold text-xs text-stone-700 dark:text-slate-300 tabular-nums">
                          {proj?.code || access.projectId}
                        </span>
                      </td>

                      <td className="px-5 py-3.5 text-center">
                        <button
                          type="button"
                          onClick={() => toggleSingleAccessStatus(access)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black cursor-pointer transition-colors border whitespace-nowrap ${
                            access.isActive
                              ? 'bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-950/60'
                              : 'bg-rose-50 dark:bg-rose-950/35 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-800/70 hover:bg-rose-100 dark:hover:bg-rose-950/60'
                          }`}
                          title="کلیک برای تغییر وضعیت فعال/غیرفعال"
                        >
                          {access.isActive ? (
                            <>
                              <CheckCircle2 size={14} />
                              <span>فعال</span>
                            </>
                          ) : (
                            <>
                              <XCircle size={14} />
                              <span>غیرفعال</span>
                            </>
                          )}
                        </button>
                      </td>

                      <td className="px-5 py-3.5 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenNewModal(access.orgId)}
                            title="مدیریت تمام پروژه‌های این سازمان"
                            className="p-2 text-stone-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg transition-colors cursor-pointer"
                          >
                            <Layers size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEdit(access)}
                            title="ویرایش تخصیص‌های این سازمان"
                            className="p-2 text-stone-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 rounded-lg transition-colors cursor-pointer"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteId(access.id)}
                            title="حذف تخصیص"
                            className="p-2 text-stone-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                          >
                            <Trash2 size={16} />
                          </button>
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

      {/* Multi-Project Assignment Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 bg-black/65 backdrop-blur-xs flex items-center justify-center z-50 p-4"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl shadow-2xl animate-scaleIn overflow-hidden flex flex-col max-h-[90vh]"
          >
            {/* Modal Header */}
            <div className="px-6 py-4 bg-stone-900 dark:bg-slate-950 border-b border-stone-800 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-amber-500/15 text-amber-400 rounded-xl shrink-0">
                  <CheckSquare size={20} />
                </div>
                <div>
                  <h2 className="text-base font-black text-white">
                    {editingAccess ? 'ویرایش تخصیص پروژه' : 'تخصیص یکجا و چندگانه پروژه‌ها به سازمان'}
                  </h2>
                  <p className="text-xs text-stone-300 dark:text-slate-400 font-bold mt-0.5">
                    {editingAccess
                      ? 'تغییر تنظیمات دسترسی پروژه انتخابی'
                      : 'پروژه‌های مدنظر را به صورت چک‌باکس انتخاب و به‌صورت همگام ذخیره کنید'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-2 text-stone-400 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
                aria-label="بستن پنجره"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleSave} className="p-6 overflow-y-auto flex-1 space-y-5">
              {saveSuccessMsg && (
                <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/70 rounded-xl text-emerald-800 dark:text-emerald-300 font-bold text-xs flex items-center gap-2 animate-fadeIn">
                  <CheckCircle2 size={17} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{saveSuccessMsg}</span>
                </div>
              )}

              {/* Organization Selector */}
              <div>
                <label className="block text-xs font-black text-stone-700 dark:text-slate-200 mb-2">
                  سازمان هدف <span className="text-rose-500">*</span>
                </label>
                <select
                  required
                  value={selectedOrgId}
                  onChange={e => handleOrgChangeInModal(e.target.value)}
                  disabled={!!editingAccess}
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-amber-500 outline-none font-bold text-xs bg-white dark:bg-slate-800 text-stone-900 dark:text-slate-100 transition-colors disabled:bg-slate-100 dark:disabled:bg-slate-800/50"
                >
                  <option value="">-- لطفاً سازمان را انتخاب کنید --</option>
                  {orgs.filter(o => o.isActive).map(org => {
                    const cleanName = (org.name || '').replace(/\s*\((کارفرما|مشاور|پیمانکار)\)\s*$/gi, '').trim();
                    const typeLabel =
                      org.type === OrganizationType.EMPLOYER
                        ? 'کارفرما'
                        : org.type === OrganizationType.CONSULTANT
                          ? 'مشاور'
                          : 'پیمانکار';
                    return (
                      <option key={org.id} value={org.id}>
                        {cleanName} ({org.code}) - {typeLabel}
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Multi-Project Checkbox Selection Section */}
              {selectedOrgId && (
                <div className="space-y-3 pt-1">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <label className="font-black text-stone-800 dark:text-slate-100">
                        انتخاب پروژه‌ها
                      </label>
                      <span aria-hidden="true" className="text-stone-300 dark:text-slate-600">·</span>
                      <span className="font-black text-amber-700 dark:text-amber-400 tabular-nums">
                        {selectedProjectIds.length.toLocaleString('fa-IR')} پروژه انتخاب‌شده
                      </span>
                    </div>

                    {!editingAccess && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={handleSelectAllVisible}
                          className="px-2.5 py-1 text-[11px] font-black text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 rounded-lg border border-amber-200 dark:border-amber-800/70 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          انتخاب همه
                        </button>
                        <button
                          type="button"
                          onClick={handleDeselectAllVisible}
                          className="px-2.5 py-1 text-[11px] font-black text-stone-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          لغو همه
                        </button>
                        <button
                          type="button"
                          onClick={handleSelectUnassigned}
                          className="px-2.5 py-1 text-[11px] font-black text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 rounded-lg border border-sky-200 dark:border-sky-800/70 transition-colors cursor-pointer whitespace-nowrap"
                          title="انتخاب پروژه‌هایی که تاکنون به این سازمان تخصیص داده نشده‌اند"
                        >
                          تخصیص‌نیافته‌ها
                        </button>
                        <button
                          type="button"
                          onClick={handleResetToInitial}
                          className="px-2.5 py-1 text-[11px] font-black text-stone-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                          title="بازگرداندن به تخصیص‌های اولیه این سازمان"
                        >
                          بازنشانی
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Diff Summary Bar (Clean Unboxed Typography) */}
                  {!editingAccess && (
                    <div className="bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-2 flex-wrap text-xs font-bold tabular-nums">
                      <span className="text-stone-500 dark:text-slate-400 text-[11px]">
                        خلاصه تغییرات تخصیص:
                      </span>
                      <div className="flex items-center gap-2.5 flex-wrap text-[11px]">
                        {assignmentDiff.added.length > 0 && (
                          <span className="font-black text-emerald-700 dark:text-emerald-400">
                            +{assignmentDiff.added.length.toLocaleString('fa-IR')} جدید
                          </span>
                        )}
                        {assignmentDiff.removed.length > 0 && (
                          <span className="font-black text-rose-600 dark:text-rose-400">
                            −{assignmentDiff.removed.length.toLocaleString('fa-IR')} حذف
                          </span>
                        )}
                        {assignmentDiff.kept.length > 0 && (
                          <span className="font-bold text-stone-600 dark:text-slate-300">
                            {assignmentDiff.kept.length.toLocaleString('fa-IR')} بدون تغییر
                          </span>
                        )}
                        {assignmentDiff.added.length === 0 && assignmentDiff.removed.length === 0 && (
                          <span className="text-stone-400 dark:text-slate-500 font-bold">
                            تغییری نسبت به تخصیص‌های فعلی ثبت نشده است
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Project Search inside Modal */}
                  <div className="relative">
                    <Search size={15} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-stone-400 dark:text-slate-500" />
                    <input
                      type="text"
                      placeholder="جستجوی سریع بین پروژه‌ها..."
                      value={projectSearchInModal}
                      onChange={e => setProjectSearchInModal(e.target.value)}
                      className="w-full pl-9 pr-10 py-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-stone-900 dark:text-slate-100 placeholder-stone-400 dark:placeholder-slate-500 focus:bg-white dark:focus:bg-slate-900 focus:border-amber-500 outline-none transition-colors"
                    />
                    {projectSearchInModal && (
                      <button
                        type="button"
                        onClick={() => setProjectSearchInModal('')}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>

                  {/* Warning banner when all projects are unchecked */}
                  {!editingAccess && selectedProjectIds.length === 0 && initialOrgAssignedIds.length > 0 && (
                    <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300 rounded-xl text-xs font-bold flex items-center gap-2.5">
                      <AlertTriangle size={17} className="shrink-0 text-rose-600 dark:text-rose-400" />
                      <div>
                        <span>توجه: کلیه پروژه‌ها لغو انتخاب شده‌اند. با کلیک بر روی دکمه ذخیره، </span>
                        <strong className="font-black tabular-nums">
                          تمام تخصیص‌های قبلی این سازمان ({initialOrgAssignedIds.length.toLocaleString('fa-IR')} پروژه) به‌طور کامل حذف خواهند شد.
                        </strong>
                      </div>
                    </div>
                  )}

                  {/* Projects Checkbox Grid */}
                  <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl p-2 bg-slate-50/70 dark:bg-slate-950/40 max-h-64 overflow-y-auto space-y-1.5 custom-scrollbar">
                    {filteredProjectsInModal.length === 0 ? (
                      <div className="p-6 text-center text-xs font-bold text-stone-400 dark:text-slate-500">
                        پروژه‌ای مطابق با عبارت جستجو یافت نشد.
                      </div>
                    ) : (
                      filteredProjectsInModal.map(proj => {
                        const isChecked = selectedProjectIds.includes(String(proj.id).trim());
                        const wasInitiallyAssigned = initialOrgAssignedIds.includes(String(proj.id).trim());
                        const isNewlyAdded = isChecked && !wasInitiallyAssigned;
                        const isToBeRemoved = !isChecked && wasInitiallyAssigned;

                        return (
                          <div
                            key={proj.id}
                            onClick={() => toggleProjectSelection(proj.id)}
                            className={`p-3 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                              isNewlyAdded
                                ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-800'
                                : isToBeRemoved
                                  ? 'bg-rose-50/50 dark:bg-rose-950/25 border-rose-200 dark:border-rose-800/80 opacity-80'
                                  : isChecked
                                    ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-800/80'
                                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className={`w-5 h-5 rounded-md flex items-center justify-center transition-colors shrink-0 ${
                                  isNewlyAdded
                                    ? 'bg-emerald-600 text-white'
                                    : isChecked
                                      ? 'bg-amber-600 text-white'
                                      : isToBeRemoved
                                        ? 'border border-rose-400 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400'
                                        : 'border border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                                }`}
                              >
                                {isChecked && <Check size={13} strokeWidth={3} />}
                                {isToBeRemoved && <X size={12} strokeWidth={3} />}
                              </div>

                              <div className="min-w-0">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-black text-xs text-stone-900 dark:text-slate-100 truncate">
                                    {proj.name}
                                  </span>
                                  {proj.status === 'REGISTERED' && (
                                    <span className="text-[10px] font-black text-sky-700 dark:text-sky-400 shrink-0">
                                      · ثبت‌شده
                                    </span>
                                  )}
                                  {proj.status === 'ACTIVE' && (
                                    <span className="text-[10px] font-black text-emerald-700 dark:text-emerald-400 shrink-0">
                                      · فعال
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 text-[10px] text-stone-500 dark:text-slate-400 font-bold mt-0.5 tabular-nums flex-wrap">
                                  <span>
                                    کد: <span className="font-mono text-stone-700 dark:text-slate-300">{proj.code || proj.id}</span>
                                  </span>
                                  {proj.createdByUsername && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-amber-700 dark:text-amber-400">
                                        ثبت: {proj.createdByJobLevel || proj.createdByRole || proj.createdByUsername}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="shrink-0 text-[11px] font-black whitespace-nowrap">
                              {isNewlyAdded && (
                                <span className="text-emerald-700 dark:text-emerald-400">+ افزودن</span>
                              )}
                              {isToBeRemoved && (
                                <span className="text-rose-600 dark:text-rose-400">− حذف می‌شود</span>
                              )}
                              {isChecked && wasInitiallyAssigned && (
                                <span className="text-stone-500 dark:text-slate-400">حفظ دسترسی</span>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Status Setting */}
              <div className="flex items-center justify-between gap-4 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80">
                <div>
                  <div className="font-black text-xs text-stone-900 dark:text-slate-100">
                    وضعیت دسترسی پروژه‌های انتخابی
                  </div>
                  <div className="text-[11px] text-stone-500 dark:text-slate-400 font-bold mt-0.5">
                    در صورت فعال بودن، کاربران این سازمان به ماژول‌های پروژه‌های انتخاب‌شده دسترسی خواهند داشت.
                  </div>
                </div>

                <label className="flex items-center gap-2 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={isAccessActive}
                    onChange={e => setIsAccessActive(e.target.checked)}
                    className="w-4 h-4 rounded accent-amber-600 focus:ring-amber-500 cursor-pointer"
                  />
                  <span
                    className={`text-xs font-black ${
                      isAccessActive
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-stone-500 dark:text-slate-400'
                    }`}
                  >
                    {isAccessActive ? 'فعال' : 'غیرفعال'}
                  </span>
                </label>
              </div>

              {/* Modal Footer Actions */}
              <div className="flex gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl font-bold text-xs text-stone-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={!selectedOrgId || (selectedProjectIds.length === 0 && initialOrgAssignedIds.length === 0)}
                  className={`flex-[2] py-2.5 rounded-xl font-black text-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2 ${
                    !editingAccess && selectedProjectIds.length === 0 && initialOrgAssignedIds.length > 0
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-amber-600 hover:bg-stone-900 dark:hover:bg-amber-500 text-white dark:hover:text-stone-950'
                  }`}
                >
                  {!editingAccess && selectedProjectIds.length === 0 && initialOrgAssignedIds.length > 0 ? (
                    <Trash2 size={15} />
                  ) : (
                    <Check size={15} />
                  )}
                  <span className="tabular-nums">
                    {editingAccess
                      ? 'ذخیره تغییرات تخصیص'
                      : selectedProjectIds.length === 0 && initialOrgAssignedIds.length > 0
                        ? `لغو تمامی تخصیص‌های سازمان (${initialOrgAssignedIds.length.toLocaleString('fa-IR')} پروژه)`
                        : `همگام‌سازی و ذخیره (${selectedProjectIds.length.toLocaleString('fa-IR')} پروژه)`}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <DeleteModal
        isOpen={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={confirmDelete}
        title="حذف تخصیص پروژه"
        description="آیا از حذف این تخصیص اطمینان دارید؟ کاربران این سازمان دسترسی به داده‌های این پروژه را از دست خواهند داد."
      />
    </div>
  );
};

export default ProjectAssignments;

