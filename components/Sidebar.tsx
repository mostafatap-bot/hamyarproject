import React, { useState, useEffect } from 'react';
import { NAV_ITEMS } from '../constants';
import {
  X,
  LogOut,
  ChevronDown,
  ChevronLeft,
  Building2,
  Lock,
  Activity,
  Info,
  Mail,
  Phone,
  Code,
  Briefcase,
} from 'lucide-react';
import { SystemAdminService } from '../services/systemAdminService';
import { HRService } from '../services/hrService';
import { NotificationService } from '../services/notificationService';
import { OrganizationType } from '../systemAdminTypes';
import { getMacOSPreferences } from '../src/utils/theme';

interface SidebarProps {
  activeTab: string;
  onTabChange: (id: string) => void;
  isOpen: boolean;
  onClose: () => void;
  onLogout: () => void;
  userRole?: string;
}

export default function Sidebar({
  activeTab,
  onTabChange,
  isOpen,
  onClose,
  onLogout,
  userRole,
}: SidebarProps) {
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({
    projects: false,
    hr: false,
    admin: false,
    'org-admin': false,
    communications: false,
  });
  const [userInfo, setUserInfo] = useState<{
    fullName: string;
    position: string;
    orgName: string;
    orgTypeLabel?: string;
    avatar?: string;
  }>({
    fullName: '',
    position: '',
    orgName: '',
  });
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  const [passwordForm, setPasswordForm] = useState({
    oldPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [translucentBg, setTranslucentBg] = useState<boolean>(() => getMacOSPreferences().translucentBackgrounds);

  const currentUser = SystemAdminService.getCurrentUser();

  const refreshUnreadCounts = () => {
    if (currentUser) {
      const counts = NotificationService.getUnreadCountsPerModule(
        currentUser.id,
        currentUser.orgId,
        currentUser.role
      );
      setUnreadCounts((prev) =>
        JSON.stringify(prev) === JSON.stringify(counts) ? prev : counts
      );
    }
  };

  useEffect(() => {
    refreshUnreadCounts();

    const handleSync = () => {
      setTimeout(() => {
        refreshUnreadCounts();
      }, 0);
    };
    const handlePrefsChange = (e: any) => {
      const next = e?.detail?.translucentBackgrounds;
      setTranslucentBg(typeof next === 'boolean' ? next : getMacOSPreferences().translucentBackgrounds);
    };
    window.addEventListener('notification-updated', handleSync);
    window.addEventListener('hamyar_notification_sync', handleSync);
    window.addEventListener('hamyar_macos_prefs_changed', handlePrefsChange);
    window.addEventListener('storage', handleSync);

    return () => {
      window.removeEventListener('notification-updated', handleSync);
      window.removeEventListener('hamyar_notification_sync', handleSync);
      window.removeEventListener('hamyar_macos_prefs_changed', handlePrefsChange);
      window.removeEventListener('storage', handleSync);
    };
  }, [currentUser?.id, currentUser?.orgId]);

  const handleTabSelect = (tabId: string) => {
    refreshUnreadCounts();
    onTabChange(tabId);
  };

  useEffect(() => {
    if (
      activeTab === 'hr' ||
      activeTab === 'hr-personnel' ||
      activeTab === 'org-users' ||
      activeTab === 'admin-orgs'
    ) {
      setExpandedItems((prev) => (prev.hr ? prev : { ...prev, hr: true }));
    } else if (
      [
        'projects',
        'project-definition',
        'technical-office',
        'cbs-statements',
        'execution',
        'quality-control',
        'planning',
        'hse',
        'dcc-archive',
      ].includes(activeTab)
    ) {
      setExpandedItems((prev) => (prev.projects ? prev : { ...prev, projects: true }));
    } else if (
      [
        'communications',
        'communications-secretariat',
        'communications-letters',
        'communications-meetings',
        'communications-chats',
      ].includes(activeTab)
    ) {
      setExpandedItems((prev) =>
        prev.communications ? prev : { ...prev, communications: true }
      );
    }
  }, [activeTab]);

  useEffect(() => {
    const getOrgTypeLabel = (type?: OrganizationType) => {
      switch (type) {
        case OrganizationType.EMPLOYER:
          return 'کارفرما';
        case OrganizationType.CONSULTANT:
          return 'دستگاه نظارت / مشاور';
        case OrganizationType.CONTRACTOR:
          return 'پیمانکار';
        default:
          return '';
      }
    };

    const loadUserInfo = () => {
      const username = (localStorage.getItem('current_username') || sessionStorage.getItem('current_username') || '').trim();
      const allPersonnel = HRService.getPersonnelList();

      if (userRole === 'SYSTEM_ADMIN') {
        const adminPersonnel = allPersonnel.find(
          (p) => p.userId === 'admin' || p.personnelCode?.toLowerCase() === 'admin'
        );
        setUserInfo({
          fullName: adminPersonnel?.fullName || 'مدیر کل سامانه',
          position: adminPersonnel?.jobTitle || adminPersonnel?.jobLevel || 'راهبر و ناظر کل سیستم',
          orgName: 'مدیریت مرکزی سامانه همیار پروژه',
          orgTypeLabel: 'مدیر سیستم',
          avatar: adminPersonnel?.photo,
        });
        return;
      }

      if (!username) {
        setUserInfo({
          fullName: 'کاربر مهمان',
          position: 'مهمان سامانه',
          orgName: '',
        });
        return;
      }

      const current = SystemAdminService.getCurrentUser();
      const users = SystemAdminService.getUsers();
      const user =
        current ||
        users.find((u) => u.username.trim().toLowerCase() === username.trim().toLowerCase());

      if (user) {
        const profile = HRService.getUserHRProfile(user);
        const orgs = SystemAdminService.getOrganizations();
        const org =
          profile.organization || orgs.find((o) => o.id === (profile.orgId || user.orgId));

        const cleanTitle = (profile.jobTitle || user.jobTitle || '').trim();
        const cleanLevel = (profile.jobLevel || user.jobLevel || '').trim();
        const positionText = cleanTitle || cleanLevel || 'کاربر سامانه';

        const normStr = (s?: string) => (s || '').replace(/[\u200C\u200B]/g, ' ').trim().toLowerCase();
        const directHrPhoto = allPersonnel.find((p) =>
          Boolean(p.photo) && (
            (user.personnelId && p.id === user.personnelId) ||
            (p.userId && p.userId === user.id) ||
            (p.personnelCode && (p.personnelCode === user.username || p.personnelCode === user.username.replace(/^user_/i, '').trim())) ||
            (p.fullName && user.fullName && normStr(p.fullName) === normStr(user.fullName))
          )
        )?.photo;

        setUserInfo({
          fullName: (profile.fullName || user.fullName || user.username).trim(),
          position: positionText,
          orgName: org?.name || 'سازمان ثبت‌نشده',
          orgTypeLabel: getOrgTypeLabel(org?.type || profile.orgType),
          avatar: profile.photo || user.avatar || directHrPhoto,
        });
      } else {
        setUserInfo({
          fullName: username,
          position: 'کاربر سامانه',
          orgName: '',
        });
      }
    };

    loadUserInfo();
    window.addEventListener('user-changed', loadUserInfo);
    window.addEventListener('users-updated', loadUserInfo);
    window.addEventListener('hr-personnel-updated', loadUserInfo);
    window.addEventListener('orgs-updated', loadUserInfo);
    window.addEventListener('hamyar_database_restored', loadUserInfo);
    window.addEventListener('hamyar_remote_sync_completed', loadUserInfo);
    window.addEventListener('storage', loadUserInfo);

    return () => {
      window.removeEventListener('user-changed', loadUserInfo);
      window.removeEventListener('users-updated', loadUserInfo);
      window.removeEventListener('hr-personnel-updated', loadUserInfo);
      window.removeEventListener('orgs-updated', loadUserInfo);
      window.removeEventListener('hamyar_database_restored', loadUserInfo);
      window.removeEventListener('hamyar_remote_sync_completed', loadUserInfo);
      window.removeEventListener('storage', loadUserInfo);
    };
  }, [userRole, activeTab]);

  const toggleExpand = (id: string) => {
    setExpandedItems((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleChangePassword = async () => {
    const username = sessionStorage.getItem('current_username') || localStorage.getItem('current_username');
    setPasswordError('');
    setPasswordSuccess('');

    if (!username) return;
    if (!passwordForm.oldPassword || !passwordForm.newPassword) {
      setPasswordError('تمام فیلدها الزامی است.');
      return;
    }
    if (passwordForm.newPassword.length < 6) {
      setPasswordError('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.');
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError('تکرار رمز عبور مطابقت ندارد.');
      return;
    }

    try {
      await SystemAdminService.changePassword(
        username,
        passwordForm.oldPassword,
        passwordForm.newPassword
      );
      setPasswordSuccess('رمز عبور تغییر کرد.');
      setTimeout(() => {
        setIsPasswordModalOpen(false);
        setPasswordForm({ oldPassword: '', newPassword: '', confirmPassword: '' });
        setPasswordSuccess('');
      }, 2000);
    } catch (e: any) {
      setPasswordError(e.message || 'خطا در تغییر رمز عبور.');
    }
  };

  let items = NAV_ITEMS.map((item) => {
    if (item.children) {
      return {
        ...item,
        children: item.children.filter((child) => child.id !== 'cbs-statements'),
      };
    }
    return item;
  });

  if (userRole === 'SYSTEM_ADMIN') {
    items = [
      ...items,
      { id: 'system-audit', label: 'لاگ و رهگیری تغییرات', icon: <Activity size={18} /> },
    ];
  }

  if (userRole !== 'SYSTEM_ADMIN') {
    const username = localStorage.getItem('current_username');
    const users = SystemAdminService.getUsers();
    const user =
      (username ? users.find((u) => u.username === username) : null) ||
      SystemAdminService.getCurrentUser();
    const canAccessHR = SystemAdminService.canUserAccessHR(user);

    items = items
      .map((item) => {
        if (item.children) {
          const filteredChildren = item.children.filter((child) => {
            if (
              child.id === 'hr' ||
              child.id === 'hr-personnel' ||
              child.id === 'org-users'
            ) {
              return canAccessHR;
            }
            if (child.id === 'admin-orgs') {
              return userRole === 'SYSTEM_ADMIN';
            }
            if (child.id === 'communications-secretariat') {
              if (!user) return false;
              if (userRole === 'SYSTEM_ADMIN' || user.role === 'ORG_ADMIN') return true;
              const title = (user.jobTitle || '').trim();
              const level = (user.jobLevel || '').trim();
              const isAuth =
                title.includes('مدیر پروژه') ||
                level.includes('مدیر پروژه') ||
                title.includes('سرپرست کارگاه') ||
                level.includes('سرپرست کارگاه') ||
                user.username === 'c-pm' ||
                user.username === 'cs-pm' ||
                user.username === 'e-pm';
              return (
                isAuth &&
                SystemAdminService.checkPermission(user.id, 'communications', 'view')
              );
            }
            if (user) {
              return SystemAdminService.checkPermission(user.id, child.id, 'view');
            }
            return true;
          });
          return { ...item, children: filteredChildren };
        }
        return item;
      })
      .filter((item) => {
        if (item.id === 'dashboard' || item.id === 'communications') return true;
        if (
          item.id === 'hr' ||
          item.id === 'hr-personnel' ||
          item.id === 'org-users'
        ) {
          return canAccessHR;
        }
        if (item.children) {
          return item.children.length > 0;
        }
        if (user) {
          return SystemAdminService.checkPermission(user.id, item.id, 'view');
        }
        return true;
      });
  }

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden backdrop-blur-md transition-opacity"
          onClick={onClose}
        />
      )}

      <aside
        className={`fixed inset-y-0 right-0 z-50 ${
          translucentBg
            ? 'bg-[#f2f2f7]/90 dark:bg-[#1c1c1e]/92 backdrop-blur-3xl'
            : 'bg-[#f2f2f7] dark:bg-[#1c1c1e]'
        } border-stone-200/80 dark:border-white/10 flex flex-col shadow-[0_24px_60px_rgba(0,0,0,0.28)] lg:shadow-none transition-all duration-300 ease-in-out lg:static select-none
        ${
          isOpen
            ? 'w-72 translate-x-0 border-l lg:w-72 lg:opacity-100'
            : 'w-72 translate-x-full lg:w-0 lg:opacity-0 lg:translate-x-0 lg:border-l-0 overflow-hidden'
        }
      `}
      >
        <div className="w-72 h-full flex flex-col shrink-0">
          {/* macOS Sidebar Window Header */}
          <div className="px-5 py-4 flex items-center justify-between border-b border-stone-200/70 dark:border-white/10">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-gradient-to-b from-amber-400 to-amber-500 text-stone-950 rounded-[12px] flex items-center justify-center font-black text-lg shadow-[0_4px_12px_rgba(217,119,6,0.3),inset_0_1px_0.5px_rgba(255,255,255,0.6)] border border-amber-300/50">
                H
              </div>
              <div>
                <span className="text-base font-black text-stone-900 dark:text-white tracking-tight block leading-tight">
                  همیار پروژه
                </span>
                <span className="text-[9.5px] font-black text-stone-500 dark:text-slate-400 mt-0.5 block">
                  نسخه <span className="font-mono" dir="ltr">v0.0.1</span>
                </span>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 transition-colors bg-stone-200/70 dark:bg-white/10 rounded-lg flex cursor-pointer"
              title="بستن نوار کناری"
            >
              <X size={16} />
            </button>
          </div>

          {/* macOS Sidebar Navigation List */}
          <nav className="flex-1 px-3.5 py-2.5 space-y-1 overflow-y-auto no-scrollbar">
            <div className="px-2.5 pb-1 pt-1 text-[10px] font-black text-stone-400 dark:text-slate-500 uppercase tracking-wider">
              بخش‌های سامانه
            </div>

            {items.map((item) => {
              const hasChildren = item.children && item.children.length > 0;
              const isExpanded = expandedItems[item.id];
              const isActive =
                activeTab === item.id ||
                item.children?.some((child) => child.id === activeTab);
              const itemUnread =
                (unreadCounts[item.id] || 0) +
                (item.children?.reduce(
                  (sum, c) => sum + (unreadCounts[c.id] || 0),
                  0
                ) || 0);

              return (
                <div key={item.id} className="space-y-0.5">
                  <button
                    onClick={() => {
                      if (hasChildren) {
                        toggleExpand(item.id);
                      } else {
                        handleTabSelect(item.id);
                      }
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl transition-all duration-150 group cursor-pointer ${
                      !hasChildren && activeTab === item.id
                        ? 'bg-amber-500 text-stone-950 font-black shadow-sm shadow-amber-500/25'
                        : isActive
                        ? 'bg-black/[0.06] dark:bg-white/[0.1] text-stone-900 dark:text-white font-black'
                        : 'text-stone-700 dark:text-slate-300 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] font-bold'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-7 h-7 rounded-[8px] flex items-center justify-center transition-colors ${
                          !hasChildren && activeTab === item.id
                            ? 'bg-black/15 text-[var(--primary-accent-contrast,#ffffff)]'
                            : isActive
                            ? 'bg-amber-500 text-[var(--primary-accent-contrast,#ffffff)] shadow-2xs'
                            : 'bg-white dark:bg-white/10 text-amber-500 border border-stone-200/70 dark:border-white/10 shadow-2xs'
                        }`}
                      >
                        {item.icon}
                      </span>
                      <span className="text-xs">{item.label}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {itemUnread > 0 && (
                        <span className="px-1.5 py-0.5 text-[9.5px] font-black rounded-full bg-[#ff3b30] text-white">
                          {itemUnread}
                        </span>
                      )}
                      {hasChildren && (
                        <span className="text-stone-400 dark:text-slate-500">
                          {isExpanded ? (
                            <ChevronDown size={14} />
                          ) : (
                            <ChevronLeft size={14} />
                          )}
                        </span>
                      )}
                    </div>
                  </button>

                  {hasChildren && isExpanded && (
                    <div className="mr-4 pr-3 border-r border-stone-300/70 dark:border-white/10 space-y-0.5 py-1 animate-fadeIn">
                      {item.children?.map((child) => {
                        const childActive = activeTab === child.id;
                        return (
                          <button
                            key={child.id}
                            onClick={() => handleTabSelect(child.id)}
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[11.5px] transition-all duration-150 cursor-pointer ${
                              childActive
                                ? 'bg-amber-500 text-[var(--primary-accent-contrast,#ffffff)] font-black shadow-xs shadow-amber-500/20'
                                : 'text-stone-600 dark:text-slate-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] hover:text-stone-900 dark:hover:text-white font-bold'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <span
                                className={
                                  childActive
                                    ? 'text-[var(--primary-accent-contrast,#ffffff)]'
                                    : 'text-stone-400 dark:text-slate-500'
                                }
                              >
                                {child.icon}
                              </span>
                              <span>{child.label}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {/* About Us Option */}
            <div className="pt-2 mt-2 border-t border-stone-200/70 dark:border-white/10">
              <button
                onClick={() => setIsAboutModalOpen(true)}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl transition-all duration-150 group text-stone-700 dark:text-slate-300 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] font-bold cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-[8px] bg-white dark:bg-white/10 border border-stone-200/70 dark:border-white/10 flex items-center justify-center text-amber-500 shadow-2xs">
                    <Info size={16} />
                  </span>
                  <span className="text-xs font-black">درباره نرم‌افزار</span>
                </div>
                <span className="text-[9.5px] bg-stone-200/80 dark:bg-white/10 text-stone-600 dark:text-slate-300 font-black px-2 py-0.5 rounded-full font-mono" dir="ltr">
                  v0.0.1
                </span>
              </button>
            </div>
          </nav>

          {/* Bottom Executive User Identity Card & Logout Button */}
          <div className="p-3.5 pt-2.5 border-t border-stone-200/70 dark:border-white/10 space-y-2.5 shrink-0">
            <div className="bg-white/90 dark:bg-white/[0.06] p-3.5 rounded-2xl border border-stone-200/80 dark:border-white/10 shadow-sm">
              <div className="flex items-start gap-3">
                <div className="relative shrink-0">
                  {userInfo.avatar ? (
                    <div className="w-14 h-14 rounded-2xl overflow-hidden border-2 border-amber-400/70 dark:border-amber-500/50 shadow-sm bg-stone-100 dark:bg-slate-800">
                      <img
                        src={userInfo.avatar}
                        alt={userInfo.fullName}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-400 via-amber-500 to-amber-600 text-stone-950 flex items-center justify-center font-black text-lg shadow-inner border border-white/50 dark:border-amber-300/30">
                      {userInfo.fullName?.trim().charAt(0) || 'ک'}
                    </div>
                  )}
                  <span
                    className="absolute -bottom-0.5 -left-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white dark:border-[#1c1c1e] shadow-2xs"
                    title="کاربر آنلاین"
                  />
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-[13px] font-black text-stone-900 dark:text-white leading-snug break-words">
                    {userInfo.fullName || 'کاربر مهمان'}
                  </p>

                  {userInfo.position && (
                    <div className="flex items-start gap-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-400 leading-relaxed">
                      <Briefcase size={12} className="shrink-0 mt-0.5 opacity-85" />
                      <span className="break-words whitespace-normal">
                        {userInfo.position}
                      </span>
                    </div>
                  )}

                  {userInfo.orgName && (
                    <div className="flex items-start gap-1.5 text-[11px] font-bold text-stone-600 dark:text-slate-300 leading-relaxed">
                      <Building2 size={12} className="shrink-0 mt-0.5 text-stone-400 dark:text-slate-400" />
                      <span className="break-words whitespace-normal">
                        {userInfo.orgName}
                      </span>
                    </div>
                  )}

                  {userInfo.orgTypeLabel && (
                    <div className="pt-0.5">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-black bg-stone-100 dark:bg-white/10 text-stone-600 dark:text-slate-300 border border-stone-200/70 dark:border-white/10">
                        {userInfo.orgTypeLabel}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-2.5 pt-2 border-t border-stone-200/70 dark:border-white/10 flex items-center justify-between">
                <button
                  onClick={() => setIsPasswordModalOpen(true)}
                  className="text-[10.5px] font-bold text-stone-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Lock size={11} /> امنیت و تغییر رمز عبور
                </button>
              </div>
            </div>

            <button
              onClick={onLogout}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500 text-rose-600 dark:text-rose-400 hover:text-white transition-all text-xs font-black active:scale-95 cursor-pointer border border-rose-500/20"
            >
              <LogOut size={16} />
              <span>خروج از حساب کاربری</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Change Password Modal (macOS Sheet Style) */}
      {isPasswordModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 animate-fadeIn">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-md"
            onClick={() => setIsPasswordModalOpen(false)}
          />
          <div className="relative w-full max-w-md bg-[#f5f5f7] dark:bg-[#1c1c1e] rounded-[22px] shadow-2xl p-6 border border-white/70 dark:border-white/15 animate-scaleIn">
            <div className="flex justify-between items-center mb-5 pb-3 border-b border-stone-200/80 dark:border-white/10">
              <h3 className="text-base font-black text-stone-900 dark:text-white">
                تغییر رمز عبور حساب
              </h3>
              <button
                onClick={() => setIsPasswordModalOpen(false)}
                className="p-1.5 hover:bg-stone-200/70 dark:hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                <X size={18} className="text-stone-400" />
              </button>
            </div>
            <div className="space-y-4">
              {passwordError && (
                <div className="bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 p-3 rounded-xl text-xs font-black border border-rose-200 dark:border-rose-900">
                  {passwordError}
                </div>
              )}
              {passwordSuccess && (
                <div className="bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 p-3 rounded-xl text-xs font-black border border-emerald-200 dark:border-emerald-900">
                  {passwordSuccess}
                </div>
              )}
              <div className="space-y-1.5">
                <label className="text-xs font-black text-stone-500 dark:text-slate-400 pr-1">
                  رمز عبور فعلی
                </label>
                <input
                  type="password"
                  value={passwordForm.oldPassword}
                  onChange={(e) =>
                    setPasswordForm({ ...passwordForm, oldPassword: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 bg-white dark:bg-[#2c2c2e] border border-stone-200/80 dark:border-white/10 rounded-xl focus:ring-2 focus:ring-amber-500/30 transition-all text-xs font-bold outline-none text-stone-900 dark:text-white"
                  placeholder="••••••••"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-black text-stone-500 dark:text-slate-400 pr-1">
                  رمز عبور جدید
                </label>
                <input
                  type="password"
                  value={passwordForm.newPassword}
                  onChange={(e) =>
                    setPasswordForm({ ...passwordForm, newPassword: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 bg-white dark:bg-[#2c2c2e] border border-stone-200/80 dark:border-white/10 rounded-xl focus:ring-2 focus:ring-amber-500/30 transition-all text-xs font-bold outline-none text-stone-900 dark:text-white"
                  placeholder="••••••••"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-black text-stone-500 dark:text-slate-400 pr-1">
                  تکرار رمز جدید
                </label>
                <input
                  type="password"
                  value={passwordForm.confirmPassword}
                  onChange={(e) =>
                    setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })
                  }
                  className="w-full px-3.5 py-2.5 bg-white dark:bg-[#2c2c2e] border border-stone-200/80 dark:border-white/10 rounded-xl focus:ring-2 focus:ring-amber-500/30 transition-all text-xs font-bold outline-none text-stone-900 dark:text-white"
                  placeholder="••••••••"
                />
              </div>
              <button
                onClick={handleChangePassword}
                className="w-full py-3 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl font-black shadow-md shadow-amber-500/20 transition-all active:scale-95 mt-2 text-xs cursor-pointer"
              >
                بروزرسانی رمز عبور
              </button>
            </div>
          </div>
        </div>
      )}

      {/* About Us Modal */}
      {isAboutModalOpen && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center p-4 animate-fadeIn"
          dir="rtl"
        >
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-md"
            onClick={() => setIsAboutModalOpen(false)}
          />
          <div className="relative w-full max-w-lg bg-[#f5f5f7] dark:bg-[#1c1c1e] rounded-[24px] shadow-[0_30px_80px_rgba(0,0,0,0.5)] p-6 md:p-7 border border-white/80 dark:border-white/15 animate-scaleIn space-y-5 text-[#1d1d1f] dark:text-white">
            {/* Modal Header */}
            <div className="flex justify-between items-center pb-4 border-b border-black/10 dark:border-white/10">
              <div className="flex items-center gap-3.5">
                <div
                  className="w-12 h-12 rounded-[14px] flex items-center justify-center font-bold text-xl shadow-md"
                  style={{
                    backgroundColor: 'var(--primary-accent-color, #007aff)',
                    color: 'var(--primary-accent-contrast, #ffffff)',
                  }}
                >
                  H
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#1d1d1f] dark:text-white">
                    درباره ما • سامانه جامع مدیریت و کنترل پروژه همیار
                  </h3>
                  <span
                    className="text-xs font-semibold block mt-0.5"
                    style={{ color: 'var(--primary-accent-color, #007aff)' }}
                  >
                    نسخه <span className="font-mono" dir="ltr">v0.0.1</span>
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAboutModalOpen(false)}
                className="p-2 hover:bg-black/5 dark:hover:bg-white/10 rounded-xl transition-colors text-[#6e6e73] dark:text-slate-400 hover:text-[#1d1d1f] dark:hover:text-white cursor-pointer"
                title="بستن"
              >
                <X size={18} />
              </button>
            </div>

            {/* Software Overview */}
            <div className="bg-white dark:bg-[#2c2c2e] p-4 rounded-2xl border border-black/[0.08] dark:border-white/10 text-xs text-[#1d1d1f] dark:text-slate-200 leading-relaxed space-y-2 shadow-2xs">
              <p className="font-bold text-[#1d1d1f] dark:text-white flex items-center gap-1.5 text-xs">
                <Building2 size={16} style={{ color: 'var(--primary-accent-color, #007aff)' }} />
                معرفی سامانه:
              </p>
              <p className="text-justify text-[#3a3a3c] dark:text-slate-300 leading-relaxed">
                سامانه جامع همیار، راهکار مدرن، استاندارد و یکپارچه برای برنامه‌ریزی و کنترل پروژه، مدیریت پیمان‌ها و قراردادها، محاسبات دفتر فنی، رسیدگی به صورت‌وضعیت‌ها و تعدیل، مکاتبات رسمی، آرشیو فنی و مهندسی (DCC)، کنترل کیفیت کارگاهی (QC) و پایش جامع ایمنی، بهداشت و محیط‌زیست (HSE) ویژه کارفرمایان، مهندسین مشاور و پیمانکاران اجرایی می‌باشد.
              </p>
            </div>

            {/* Developer & Contact Information */}
            <div className="bg-white dark:bg-[#2c2c2e] p-4 rounded-2xl border border-black/[0.08] dark:border-white/10 space-y-2.5 text-xs shadow-2xs">
              <div className="flex items-center gap-2 text-[#1d1d1f] dark:text-white font-bold text-xs mb-1">
                <Code size={16} style={{ color: 'var(--primary-accent-color, #007aff)' }} />
                <span>مشخصات طراح و توسعه‌دهنده و راه‌های ارتباطی:</span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 p-2.5 bg-[#f5f5f7] dark:bg-black/25 rounded-xl border border-black/[0.06] dark:border-white/10">
                <span className="font-semibold text-[#6e6e73] dark:text-slate-400">نام توسعه‌دهنده:</span>
                <div className="text-right sm:text-left">
                  <div className="font-bold text-[#1d1d1f] dark:text-white text-xs">
                    مصطفی نصراله نژادقمی
                  </div>
                  <div className="text-[11px] font-medium text-[#6e6e73] dark:text-slate-400 mt-0.5">
                    کارشناس ارشد عمران-مهندسی و مدیریت ساخت
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-[#f5f5f7] dark:bg-black/25 rounded-xl border border-black/[0.06] dark:border-white/10">
                <span className="font-semibold text-[#6e6e73] dark:text-slate-400 flex items-center gap-1.5">
                  <Mail size={14} style={{ color: 'var(--primary-accent-color, #007aff)' }} /> پست الکترونیکی:
                </span>
                <a
                  href="mailto:mostafa.nasrollahnejad@gmail.com"
                  className="font-mono font-bold hover:underline text-xs"
                  style={{ color: 'var(--primary-accent-color, #007aff)' }}
                  dir="ltr"
                >
                  mostafa.nasrollahnejad@gmail.com
                </a>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-[#f5f5f7] dark:bg-black/25 rounded-xl border border-black/[0.06] dark:border-white/10">
                <span className="font-semibold text-[#6e6e73] dark:text-slate-400 flex items-center gap-1.5">
                  <Phone size={14} className="text-emerald-600" /> شماره تماس و پشتیبانی:
                </span>
                <a
                  href="tel:09118922979"
                  className="font-mono font-bold text-emerald-600 hover:underline text-xs tracking-wider"
                  dir="ltr"
                >
                  09118922979
                </a>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsAboutModalOpen(false)}
              className="w-full py-3 rounded-xl font-bold text-xs shadow-md transition-all active:scale-95 cursor-pointer"
              style={{
                backgroundColor: 'var(--primary-accent-color, #007aff)',
                color: 'var(--primary-accent-contrast, #ffffff)',
              }}
            >
              بستن پنجره
            </button>
          </div>
        </div>
      )}
    </>
  );
}
