import React, { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  Search,
  Settings,
  PanelRight,
  Moon,
  Sun,
  Command,
  ArrowLeft,
  Maximize2,
  Minimize2,
  Briefcase,
  LayoutDashboard,
  ChevronLeft,
  Home,
  Lock,
  LogOut,
  Building2,
} from 'lucide-react';
import { NAV_ITEMS } from '../constants';
import { SystemAdminService } from '../services/systemAdminService';
import { HRService } from '../services/hrService';
import { NotificationService } from '../services/notificationService';
import { Notification } from '../types';
import { OrganizationType } from '../systemAdminTypes';
import {
  applyThemeColor,
  getSavedThemeColor,
  setSavedThemeColor,
  getSavedThemeMode,
  getSavedThemeModePreference,
  setSavedThemeMode,
  ThemeModePreference,
  getMacOSPreferences,
  MacOSSystemPreferences,
  subscribeActiveModalOpen,
} from '../src/utils/theme';
import type { DatabaseModalTab } from './admin/DatabaseServerManagerModal';
import { DatabaseBackupService, DbStatusInfo } from '../services/databaseBackupService';
import { preloadAppModuleByTab } from '../src/utils/appModuleLoader';

const SystemSettingsModal = lazy(() => import('./SystemSettingsModal'));
const DatabaseServerManagerModal = lazy(() =>
  import('./admin/DatabaseServerManagerModal').then((m) => ({
    default: m.DatabaseServerManagerModal,
  }))
);
import {
  MODAL_CONTENT_VARIANTS,
  MODAL_OVERLAY_VARIANTS,
  BUTTON_TAP_EFFECT,
  SPRING_UNIFIED,
} from './ui/MotionPrimitives';
import { Badge } from './ui/Badge';

interface HeaderProps {
  activeTab: string;
  onMenuClick: () => void;
  onTabChange?: (tab: string) => void;
  onOpenNotificationCenter?: () => void;
  isSidebarOpen?: boolean;
  onLogout?: () => void;
}

export default function Header({
  activeTab,
  onMenuClick,
  onTabChange,
  onOpenNotificationCenter,
  onLogout,
}: HeaderProps) {
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showDatabaseModal, setShowDatabaseModal] = useState(false);
  const [showSpotlight, setShowSpotlight] = useState(false);
  const [spotlightQuery, setSpotlightQuery] = useState('');
  const [dbInitialTab, setDbInitialTab] = useState<DatabaseModalTab>('BACKUP');
  const [dbStatus, setDbStatus] = useState<DbStatusInfo>(() =>
    DatabaseBackupService.getCurrentDbStatus()
  );
  const [themeColor, setThemeColor] = useState(() => getSavedThemeColor());
  const [macosPrefs, setMacosPrefs] = useState<MacOSSystemPreferences>(() =>
    getMacOSPreferences()
  );
  const [isFormOrModalOpen, setIsFormOrModalOpen] = useState(false);
  const [isHoveringTop, setIsHoveringTop] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  const [userProfile, setUserProfile] = useState<{
    fullName: string;
    position: string;
    orgName: string;
    orgTypeLabel?: string;
    avatar?: string;
  }>({
    fullName: 'کاربر سامانه',
    position: '',
    orgName: '',
  });

  const getProjectSummary = (selectedId: string): { title: string; statusBadge: string } => {
    try {
      const raw = localStorage.getItem('hamyar_projects');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const match = parsed.find((p: any) => String(p.id) === String(selectedId));
          if (match) {
            const statusBadge =
              match.approvalStatus === 'PENDING_APPROVAL'
                ? 'در انتظار تأیید'
                : match.approvalStatus === 'REJECTED'
                  ? 'ردشده'
                  : match.status === 'ARCHIVED'
                    ? 'بایگانی'
                    : '';
            return { title: match.title || match.name || 'پروژه فعال', statusBadge };
          }
        }
      }
      const projects = SystemAdminService.getProjects();
      const matched = projects.find((p) => String(p.id) === String(selectedId));
      if (matched) return { title: matched.name || (matched as any).title || 'پروژه فعال', statusBadge: '' };
      if (projects.length > 0)
        return { title: projects[0].name || (projects[0] as any).title || 'پروژه فعال', statusBadge: '' };
      return { title: 'پروژه فعال', statusBadge: '' };
    } catch {
      return { title: 'پروژه فعال', statusBadge: '' };
    }
  };

  const getProjectTitle = (selectedId: string): string => getProjectSummary(selectedId).title;

  const [activeProjectTitle, setActiveProjectTitle] = useState<string>(() => {
    const selectedId = localStorage.getItem('hamyar_selected_project_id') || '1';
    return getProjectTitle(selectedId);
  });
  const [activeProjectStatusBadge, setActiveProjectStatusBadge] = useState<string>(() => {
    const selectedId = localStorage.getItem('hamyar_selected_project_id') || '1';
    return getProjectSummary(selectedId).statusBadge;
  });

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setShowUserMenu(false);
      }
    };
    if (showUserMenu) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showUserMenu]);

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

    const loadProfile = () => {
      const role = sessionStorage.getItem('user_role') || localStorage.getItem('user_role');
      const username = (
        localStorage.getItem('current_username') ||
        sessionStorage.getItem('current_username') ||
        ''
      ).trim();
      const allPersonnel = HRService.getPersonnelList();

      if (role === 'SYSTEM_ADMIN') {
        const adminPersonnel = allPersonnel.find(
          (p) => p.userId === 'admin' || p.personnelCode?.toLowerCase() === 'admin'
        );
        setUserProfile({
          fullName: adminPersonnel?.fullName || 'مدیر کل سامانه',
          position: adminPersonnel?.jobTitle || adminPersonnel?.jobLevel || 'راهبر کل سیستم',
          orgName: 'مدیریت مرکزی همیار پروژه',
          orgTypeLabel: 'مدیر سیستم',
          avatar: adminPersonnel?.photo,
        });
        return;
      }

      const current = SystemAdminService.getCurrentUser();
      const users = SystemAdminService.getUsers();
      const user =
        current ||
        users.find((u) => u.username.trim().toLowerCase() === username.toLowerCase());

      if (user) {
        const profile = HRService.getUserHRProfile(user);
        const orgs = SystemAdminService.getOrganizations();
        const org =
          profile.organization || orgs.find((o) => o.id === (profile.orgId || user.orgId));
        setUserProfile({
          fullName: (profile.fullName || user.fullName || user.username).trim(),
          position: (profile.jobTitle || user.jobTitle || profile.jobLevel || 'کاربر سامانه').trim(),
          orgName: org?.name || '',
          orgTypeLabel: getOrgTypeLabel(org?.type || profile.orgType),
          avatar: profile.photo || user.avatar,
        });
      }
    };

    loadProfile();
    window.addEventListener('user-changed', loadProfile);
    window.addEventListener('users-updated', loadProfile);
    window.addEventListener('hr-personnel-updated', loadProfile);
    window.addEventListener('orgs-updated', loadProfile);
    return () => {
      window.removeEventListener('user-changed', loadProfile);
      window.removeEventListener('users-updated', loadProfile);
      window.removeEventListener('hr-personnel-updated', loadProfile);
      window.removeEventListener('orgs-updated', loadProfile);
    };
  }, []);

  useEffect(() => {
    const updateActiveProject = (e?: Event) => {
      try {
        const customEvent = e as CustomEvent<{ projectId: string }>;
        const selectedId =
          customEvent?.detail?.projectId ||
          localStorage.getItem('hamyar_selected_project_id') ||
          '1';
        const summary = getProjectSummary(selectedId);
        setActiveProjectTitle(summary.title);
        setActiveProjectStatusBadge(summary.statusBadge);
      } catch (err) {
        console.error('Error updating active project in Header', err);
      }
    };

    updateActiveProject();

    window.addEventListener('project-changed', updateActiveProject);
    window.addEventListener('projects-updated', updateActiveProject);
    window.addEventListener('contract-governance-updated', updateActiveProject);
    window.addEventListener('storage', updateActiveProject);

    const handleOpenDbModal = (e?: Event) => {
      const cur = SystemAdminService.getCurrentUser();
      const isAdmin = Boolean(cur && (cur.role === 'SYSTEM_ADMIN' || cur.username === 'admin'));
      if (isAdmin) {
        const customEvent = e as CustomEvent<{ tab?: DatabaseModalTab }>;
        setDbInitialTab(customEvent?.detail?.tab || 'BACKUP');
        setShowDatabaseModal(true);
      }
    };
    window.addEventListener('open-database-manager', handleOpenDbModal);

    const handleOpenSpotlight = () => {
      setSpotlightQuery('');
      setShowSpotlight(true);
    };
    window.addEventListener('open-macos-spotlight', handleOpenSpotlight);

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSpotlightQuery('');
        setShowSpotlight((prev) => !prev);
      } else if (e.key === 'Escape' && showSpotlight) {
        setShowSpotlight(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    DatabaseBackupService.checkDatabaseStatus().then(setDbStatus);
    const handleDbStatusChange = (e: any) => {
      if (e.detail) setDbStatus(e.detail);
    };
    window.addEventListener('hamyar_db_status_changed', handleDbStatusChange);

    return () => {
      window.removeEventListener('project-changed', updateActiveProject);
      window.removeEventListener('projects-updated', updateActiveProject);
      window.removeEventListener('storage', updateActiveProject);
      window.removeEventListener('open-database-manager', handleOpenDbModal);
      window.removeEventListener('open-macos-spotlight', handleOpenSpotlight);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('hamyar_db_status_changed', handleDbStatusChange);
    };
  }, [showSpotlight]);

  const [isDarkMode, setIsDarkMode] = useState(() => getSavedThemeMode() === 'dark');
  const [themeModePref, setThemeModePref] = useState<ThemeModePreference>(() =>
    getSavedThemeModePreference()
  );

  useEffect(() => {
    const handleModeChange = (e: any) => {
      const mode = e?.detail?.mode || getSavedThemeMode();
      const pref = e?.detail?.preference || getSavedThemeModePreference();
      setIsDarkMode(mode === 'dark');
      setThemeModePref(pref);
    };
    const handlePrefsChange = (e: any) => {
      if (e?.detail) {
        setMacosPrefs(e.detail);
      } else {
        setMacosPrefs(getMacOSPreferences());
      }
    };
    window.addEventListener('hamyar_theme_mode_changed', handleModeChange as EventListener);
    window.addEventListener('hamyar_macos_prefs_changed', handlePrefsChange as EventListener);
    window.addEventListener('storage', handleModeChange);
    return () => {
      window.removeEventListener('hamyar_theme_mode_changed', handleModeChange as EventListener);
      window.removeEventListener('hamyar_macos_prefs_changed', handlePrefsChange as EventListener);
      window.removeEventListener('storage', handleModeChange);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeActiveModalOpen((openModalFound) => {
      setIsFormOrModalOpen((prev) => {
        if (prev !== openModalFound) {
          if (openModalFound) {
            setIsHoveringTop(false);
          }
          return openModalFound;
        }
        return prev;
      });
    });

    const handleMouseMove = (e: MouseEvent) => {
      if (e.clientY <= 24) {
        setIsHoveringTop((prev) => (prev ? prev : true));
      } else if (e.clientY > 92) {
        setIsHoveringTop((prev) => (!prev ? prev : false));
      }
    };

    window.addEventListener('mousemove', handleMouseMove, { capture: true, passive: true });

    return () => {
      unsubscribe();
      window.removeEventListener('mousemove', handleMouseMove, { capture: true });
    };
  }, []);

  const handleColorChange = (newColor: string) => {
    setThemeColor(newColor);
    setSavedThemeColor(newColor);
  };

  useEffect(() => {
    applyThemeColor(themeColor);
  }, [themeColor]);

  const toggleDarkMode = (targetMode?: ThemeModePreference) => {
    const nextPref: ThemeModePreference = targetMode
      ? targetMode
      : !isDarkMode
        ? 'dark'
        : 'light';
    setThemeModePref(nextPref);
    setSavedThemeMode(nextPref);
    setIsDarkMode(getSavedThemeMode() === 'dark');
  };

  const toggleFullscreen = () => {
    try {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.();
        setIsFullscreen(true);
      } else {
        document.exitFullscreen?.();
        setIsFullscreen(false);
      }
    } catch {}
  };

  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [currentUser, setCurrentUser] = useState<any>(() => SystemAdminService.getCurrentUser());
  const unreadCount = notifications.filter((n) => n.status === 'UNREAD').length;

  useEffect(() => {
    const handleUserChange = () => {
      const nextUser = SystemAdminService.getCurrentUser();
      setCurrentUser((prev: any) =>
        JSON.stringify(prev) === JSON.stringify(nextUser) ? prev : nextUser
      );
    };
    window.addEventListener('user-changed', handleUserChange);
    window.addEventListener('storage', handleUserChange);
    return () => {
      window.removeEventListener('user-changed', handleUserChange);
      window.removeEventListener('storage', handleUserChange);
    };
  }, []);

  const isSystemAdmin = Boolean(
    currentUser && (currentUser.role === 'SYSTEM_ADMIN' || currentUser.username === 'admin')
  );

  useEffect(() => {
    if (currentUser) {
      setNotifications(NotificationService.getUserNotifications(currentUser.id, currentUser.orgId));
    }
  }, [currentUser?.id, currentUser?.orgId]);

  useEffect(() => {
    const handleNotificationUpdate = () => {
      const activeUser = SystemAdminService.getCurrentUser();
      if (activeUser) {
        const nextList = NotificationService.getUserNotifications(activeUser.id, activeUser.orgId);
        setNotifications((prev) =>
          JSON.stringify(prev) === JSON.stringify(nextList) ? prev : nextList
        );
      }
    };
    window.addEventListener('notification-updated', handleNotificationUpdate);
    window.addEventListener('hamyar_realtime_notification', handleNotificationUpdate);
    window.addEventListener('hamyar_notification_sync', handleNotificationUpdate);
    window.addEventListener('storage', handleNotificationUpdate);
    return () => {
      window.removeEventListener('notification-updated', handleNotificationUpdate);
      window.removeEventListener('hamyar_realtime_notification', handleNotificationUpdate);
      window.removeEventListener('hamyar_notification_sync', handleNotificationUpdate);
      window.removeEventListener('storage', handleNotificationUpdate);
    };
  }, []);

  let parentSectionLabel: string | null = null;
  let currentItem = NAV_ITEMS.find((item) => item.id === activeTab);

  if (!currentItem) {
    const lookupId = activeTab === 'org-users' ? 'hr-personnel' : activeTab;
    for (const parent of NAV_ITEMS) {
      if (parent.children) {
        const child = parent.children.find((c) => c.id === lookupId);
        if (child) {
          parentSectionLabel = parent.label;
          currentItem = child;
          break;
        }
      }
    }
  }

  const spotlightResults = useMemo(() => {
    const flatModules: { id: string; label: string; category: string; icon?: React.ReactNode }[] = [];
    const curUser = SystemAdminService.getCurrentUser();
    const canAccessHR = SystemAdminService.canUserAccessHR(curUser);

    NAV_ITEMS.forEach((item) => {
      if (item.children && item.children.length > 0) {
        item.children.forEach((c) => {
          if (c.id === 'cbs-statements') return;
          if (curUser && curUser.role !== 'SYSTEM_ADMIN') {
            if (c.id === 'admin-orgs') return;
            if ((c.id === 'hr-personnel' || c.id === 'org-users') && !canAccessHR) return;
            if (c.id === 'communications-secretariat') {
              const title = (curUser.jobTitle || '').trim();
              const level = (curUser.jobLevel || '').trim();
              const isAuth =
                curUser.role === 'ORG_ADMIN' ||
                title.includes('مدیر پروژه') ||
                level.includes('مدیر پروژه') ||
                title.includes('سرپرست کارگاه') ||
                level.includes('سرپرست کارگاه');
              if (!isAuth || !SystemAdminService.checkPermission(curUser.id, 'communications', 'view'))
                return;
            } else if (!SystemAdminService.checkPermission(curUser.id, c.id, 'view')) {
              return;
            }
          }
          flatModules.push({
            id: c.id,
            label: c.label,
            category: item.label,
            icon: c.icon,
          });
        });
      } else {
        if (curUser && curUser.role !== 'SYSTEM_ADMIN' && item.id !== 'dashboard') {
          if (!SystemAdminService.checkPermission(curUser.id, item.id, 'view')) return;
        }
        flatModules.push({
          id: item.id,
          label: item.label,
          category: 'ماژول اصلی',
          icon: item.icon,
        });
      }
    });

    let projectItems: { id: string; title: string; code: string; statusBadge?: string }[] = [];
    try {
      const raw = localStorage.getItem('hamyar_projects');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          projectItems = parsed
            .filter(
              (p: any) => !curUser || SystemAdminService.canUserAccessProject(String(p.id), curUser)
            )
            .map((p: any) => ({
              id: String(p.id),
              title: p.title || p.name || 'پروژه',
              code: p.contractNumber || p.code || '',
              statusBadge:
                p.approvalStatus === 'PENDING_APPROVAL'
                  ? 'در انتظار تأیید'
                  : p.approvalStatus === 'REJECTED'
                    ? 'ردشده'
                    : p.status === 'ARCHIVED'
                      ? 'بایگانی (فقط‌خواندنی)'
                      : undefined,
            }));
        }
      }
    } catch {}

    const q = spotlightQuery.trim().toLowerCase();
    const filteredModules = q
      ? flatModules.filter(
          (m) => m.label.toLowerCase().includes(q) || m.category.toLowerCase().includes(q)
        )
      : flatModules.slice(0, 8);

    const filteredProjects = q
      ? projectItems.filter(
          (p) => p.title.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)
        )
      : projectItems.slice(0, 4);

    return { modules: filteredModules, projects: filteredProjects };
  }, [spotlightQuery, showSpotlight, currentUser]);

  return (
    <>
      {macosPrefs.autoHideHeader && isFormOrModalOpen && !isHoveringTop && (
        <div
          id="header-top-sensor"
          className="fixed top-0 inset-x-0 h-5 z-[100000] pointer-events-auto flex justify-center items-start"
          onMouseEnter={() => setIsHoveringTop(true)}
          onMouseMove={() => setIsHoveringTop(true)}
        >
          <button
            type="button"
            onClick={() => setIsHoveringTop(true)}
            className="mt-0.5 px-3 py-0.5 rounded-b-lg bg-primary text-primary-foreground text-[10px] font-medium opacity-80 hover:opacity-100 transition-opacity cursor-pointer"
            title="نمایش نوار ابزار بالای صفحه"
            aria-label="نمایش نوار بالای صفحه"
          >
            نمایش نوار بالا
          </button>
        </div>
      )}

      {/* Efferd app-header-3 */}
      <header
        onMouseEnter={() => setIsHoveringTop(true)}
        onMouseLeave={() => setIsHoveringTop(false)}
        className={`h-14 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 border-b border-border flex items-center justify-between gap-2 px-3 sm:px-4 transition-all duration-200 shrink-0 select-none ${
          macosPrefs.autoHideHeader && isFormOrModalOpen
            ? `fixed top-0 inset-x-0 w-full z-[100001] shadow-md ${
                isHoveringTop
                  ? 'translate-y-0 opacity-100 pointer-events-auto'
                  : '-translate-y-full opacity-0 pointer-events-none'
              }`
            : 'sticky top-0 z-30 translate-y-0 opacity-100 pointer-events-auto'
        }`}
      >
        {/* Right Side (RTL start): Sidebar Trigger + Breadcrumbs */}
        <div className="flex items-center gap-2 min-w-0">
          <motion.button
            type="button"
            whileTap={BUTTON_TAP_EFFECT}
            transition={SPRING_UNIFIED}
            onClick={onMenuClick}
            className="size-7 rounded-md border border-border bg-background hover:bg-muted text-foreground flex items-center justify-center transition-colors cursor-pointer shrink-0"
            aria-label="باز و بسته کردن منوی کناری"
            title="باز و بسته کردن منو (⌘B)"
          >
            <PanelRight size={15} />
          </motion.button>

          <div className="h-4 w-px bg-border shrink-0" />

          {/* AppBreadcrumbs */}
          <nav aria-label="مسیر صفحه" className="flex items-center gap-1.5 text-xs min-w-0">
            <button
              type="button"
              onClick={() => onTabChange?.('dashboard')}
              className="hidden sm:inline-flex items-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer shrink-0"
              title="داشبورد"
            >
              <Home size={13.5} />
            </button>

            {parentSectionLabel && (
              <>
                <ChevronLeft size={13} className="hidden md:block text-muted-foreground shrink-0" />
                <span className="hidden md:inline text-muted-foreground truncate max-w-[140px]">
                  {parentSectionLabel}
                </span>
              </>
            )}

            <ChevronLeft size={13} className="hidden sm:block text-muted-foreground shrink-0" />

            <div className="flex items-center gap-1.5 font-medium text-foreground truncate">
              <span className="text-muted-foreground hidden sm:inline-flex shrink-0">
                {currentItem?.icon || <LayoutDashboard size={14} />}
              </span>
              <span className="truncate">{currentItem?.label || 'داشبورد مدیریت'}</span>
            </div>

            <ChevronLeft size={13} className="hidden xl:block text-muted-foreground shrink-0" />

            <button
              type="button"
              onClick={() => onTabChange?.('projects')}
              className="hidden xl:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer truncate max-w-[270px]"
              title="مشاهده و تغییر پروژه فعال"
            >
              <Briefcase size={12.5} className="shrink-0" />
              <span className="truncate">{activeProjectTitle}</span>
              {activeProjectStatusBadge && (
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
                  {activeProjectStatusBadge}
                </span>
              )}
            </button>
          </nav>
        </div>

        {/* Left Side (RTL end): Compact Action Buttons + NavUser Avatar Dropdown */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Quick Search Trigger */}
          <motion.button
            type="button"
            whileTap={BUTTON_TAP_EFFECT}
            transition={SPRING_UNIFIED}
            onClick={() => {
              setSpotlightQuery('');
              setShowSpotlight(true);
            }}
            className="h-7 px-2 rounded-md border border-border bg-background hover:bg-muted text-muted-foreground hover:text-foreground inline-flex items-center gap-2 text-xs transition-colors cursor-pointer"
            title="جستجوی سریع (⌘K)"
            aria-label="جستجوی سریع"
          >
            <Search size={13.5} />
            <span className="hidden md:inline text-[11px]">جستجو...</span>
            <kbd className="hidden md:inline-flex px-1 py-0 text-[10px] font-mono bg-muted text-muted-foreground rounded border border-border">
              ⌘K
            </kbd>
          </motion.button>

          {/* Theme Switcher */}
          <motion.button
            type="button"
            whileTap={BUTTON_TAP_EFFECT}
            transition={SPRING_UNIFIED}
            onClick={() => toggleDarkMode()}
            className="size-7 rounded-md border border-border bg-background hover:bg-muted text-foreground inline-flex items-center justify-center transition-colors cursor-pointer"
            title={isDarkMode ? 'حالت روشن (D)' : 'حالت تیره (D)'}
            aria-label={isDarkMode ? 'تغییر به حالت روشن' : 'تغییر به حالت تیره'}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={isDarkMode ? 'sun' : 'moon'}
                initial={{ opacity: 0, rotate: -35, scale: 0.75 }}
                animate={{ opacity: 1, rotate: 0, scale: 1 }}
                exit={{ opacity: 0, rotate: 35, scale: 0.75 }}
                transition={SPRING_UNIFIED}
                className="flex items-center justify-center"
              >
                {isDarkMode ? <Sun size={14} /> : <Moon size={14} />}
              </motion.span>
            </AnimatePresence>
          </motion.button>

          {/* Notifications */}
          <motion.button
            type="button"
            whileTap={BUTTON_TAP_EFFECT}
            transition={SPRING_UNIFIED}
            onClick={() => {
              if (onOpenNotificationCenter) {
                onOpenNotificationCenter();
              } else {
                window.dispatchEvent(new Event('open-central-notifications'));
              }
            }}
            className="size-7 rounded-md border border-border bg-background hover:bg-muted text-foreground relative inline-flex items-center justify-center transition-colors cursor-pointer"
            title="مرکز اعلان‌ها"
            aria-label="مرکز اعلان‌ها"
          >
            <Bell size={14} />
            {unreadCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 bg-destructive text-destructive-foreground text-[9.5px] font-mono font-medium rounded-full flex items-center justify-center border border-background tabular-nums">
                {unreadCount}
              </span>
            )}
          </motion.button>

          {/* Settings */}
          <motion.button
            type="button"
            whileTap={BUTTON_TAP_EFFECT}
            transition={SPRING_UNIFIED}
            onClick={() => setShowSettingsModal(true)}
            className="size-7 rounded-md border border-border bg-background hover:bg-muted text-foreground inline-flex items-center justify-center transition-colors cursor-pointer"
            title="تنظیمات سامانه"
            aria-label="تنظیمات سامانه"
          >
            <Settings size={14} />
          </motion.button>

          <div className="h-4 w-px bg-border mx-0.5 hidden sm:block" />

          {/* NavUser Avatar Dropdown */}
          <div className="relative" ref={userMenuRef}>
            <button
              type="button"
              onClick={() => setShowUserMenu((prev) => !prev)}
              className="flex items-center gap-2 h-7 pl-1.5 pr-1 rounded-md hover:bg-muted transition-colors cursor-pointer"
              aria-label="منوی حساب کاربری"
            >
              {userProfile.avatar ? (
                <img
                  src={userProfile.avatar}
                  alt={userProfile.fullName}
                  className="size-6 rounded-md object-cover border border-border"
                />
              ) : (
                <div className="size-6 rounded-md bg-primary text-primary-foreground flex items-center justify-center text-[11px] font-semibold">
                  {userProfile.fullName.trim().charAt(0) || 'ک'}
                </div>
              )}
              <span className="hidden lg:inline text-xs font-medium text-foreground max-w-[120px] truncate">
                {userProfile.fullName}
              </span>
            </button>

            <AnimatePresence>
              {showUserMenu && (
                <motion.div
                  initial={{ opacity: 0, y: 4, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.98 }}
                  transition={SPRING_UNIFIED}
                  className="absolute left-0 mt-1.5 w-64 rounded-xl border border-border bg-popover text-popover-foreground shadow-lg p-1.5 z-50"
                >
                  <div className="px-2.5 py-2 border-b border-border space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-foreground truncate">
                        {userProfile.fullName}
                      </p>
                      {userProfile.orgTypeLabel && (
                        <Badge variant="secondary" className="text-[10px]">
                          {userProfile.orgTypeLabel}
                        </Badge>
                      )}
                    </div>
                    {userProfile.position && (
                      <p className="text-[11px] text-muted-foreground truncate">
                        {userProfile.position}
                      </p>
                    )}
                    {userProfile.orgName && (
                      <p className="text-[10.5px] text-muted-foreground flex items-center gap-1 truncate">
                        <Building2 size={11} className="shrink-0" />
                        <span className="truncate">{userProfile.orgName}</span>
                      </p>
                    )}
                  </div>

                  <div className="py-1 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowUserMenu(false);
                        setShowSettingsModal(true);
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs text-foreground hover:bg-muted transition-colors cursor-pointer"
                    >
                      <Settings size={13.5} className="text-muted-foreground" />
                      <span>تنظیمات سامانه</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowUserMenu(false);
                        window.dispatchEvent(new Event('open-change-password-modal'));
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs text-foreground hover:bg-muted transition-colors cursor-pointer"
                    >
                      <Lock size={13.5} className="text-muted-foreground" />
                      <span>تغییر رمز عبور</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowUserMenu(false);
                        toggleFullscreen();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs text-foreground hover:bg-muted transition-colors cursor-pointer"
                    >
                      {isFullscreen ? (
                        <Minimize2 size={13.5} className="text-muted-foreground" />
                      ) : (
                        <Maximize2 size={13.5} className="text-muted-foreground" />
                      )}
                      <span>{isFullscreen ? 'خروج از تمام‌صفحه' : 'نمایش تمام‌صفحه'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        toggleDarkMode();
                        setShowUserMenu(false);
                      }}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs text-foreground hover:bg-muted transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        {isDarkMode ? (
                          <Sun size={13.5} className="text-muted-foreground" />
                        ) : (
                          <Moon size={13.5} className="text-muted-foreground" />
                        )}
                        <span>{isDarkMode ? 'حالت روشن' : 'حالت تاریک'}</span>
                      </span>
                      <kbd className="px-1 text-[10px] font-mono text-muted-foreground bg-muted rounded border border-border">
                        D
                      </kbd>
                    </button>
                  </div>

                  {onLogout && (
                    <div className="pt-1 border-t border-border">
                      <button
                        type="button"
                        onClick={() => {
                          setShowUserMenu(false);
                          onLogout();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
                      >
                        <LogOut size={13.5} />
                        <span>خروج از حساب کاربری</span>
                      </button>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      {/* Command Palette Modal (⌘K) */}
      <AnimatePresence>
        {showSpotlight && (
          <motion.div
            id="macos-spotlight-backdrop"
            variants={MODAL_OVERLAY_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="fixed inset-0 z-[500] flex items-start justify-center pt-16 sm:pt-24 px-4 bg-black/50 backdrop-blur-[2px]"
            onClick={() => setShowSpotlight(false)}
            dir="rtl"
          >
            <motion.div
              variants={MODAL_CONTENT_VARIANTS}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xl bg-card rounded-xl border border-border shadow-xl overflow-hidden text-foreground"
            >
              <div className="flex items-center gap-3 px-4 py-3 border-b border-border">
                <Search size={16} className="text-muted-foreground shrink-0" />
                <input
                  type="text"
                  autoFocus
                  value={spotlightQuery}
                  onChange={(e) => setSpotlightQuery(e.target.value)}
                  placeholder="جستجوی ماژول، بخش، قرارداد یا پروژه..."
                  className="w-full bg-transparent !border-none !shadow-none text-sm font-normal text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowSpotlight(false)}
                  className="px-2 py-0.5 text-[10px] font-mono bg-muted text-muted-foreground rounded border border-border hover:text-foreground cursor-pointer"
                >
                  ESC
                </button>
              </div>

              <div className="max-h-[60vh] overflow-y-auto p-2 space-y-3 custom-scrollbar">
                <div>
                  <div className="px-2.5 pb-1.5 text-[11px] font-medium text-muted-foreground">
                    ماژول‌ها و بخش‌های نرم‌افزار
                  </div>
                  <div className="space-y-0.5">
                    {spotlightResults.modules.map((mod) => (
                      <button
                        key={mod.id}
                        type="button"
                        onMouseEnter={() => preloadAppModuleByTab(mod.id)}
                        onFocus={() => preloadAppModuleByTab(mod.id)}
                        onClick={() => {
                          onTabChange?.(mod.id);
                          setShowSpotlight(false);
                        }}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer group text-right"
                      >
                        <div className="flex items-center gap-3">
                          <span className="p-1.5 rounded-md bg-muted border border-border text-foreground">
                            {mod.icon || <Command size={14} />}
                          </span>
                          <div>
                            <div className="text-xs font-medium">{mod.label}</div>
                            <div className="text-[10.5px] text-muted-foreground">{mod.category}</div>
                          </div>
                        </div>
                        <ArrowLeft
                          size={14}
                          className="text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity"
                        />
                      </button>
                    ))}
                  </div>
                </div>

                {spotlightResults.projects.length > 0 && (
                  <div className="pt-2 border-t border-border">
                    <div className="px-2.5 pb-1.5 text-[11px] font-medium text-muted-foreground">
                      پروژه‌ها و قراردادهای ثبت‌شده
                    </div>
                    <div className="space-y-0.5">
                      {spotlightResults.projects.map((proj) => (
                        <button
                          key={proj.id}
                          type="button"
                          onMouseEnter={() => preloadAppModuleByTab('projects')}
                          onFocus={() => preloadAppModuleByTab('projects')}
                          onClick={() => {
                            localStorage.setItem('hamyar_selected_project_id', proj.id);
                            window.dispatchEvent(
                              new CustomEvent('project-changed', { detail: { projectId: proj.id } })
                            );
                            onTabChange?.('projects');
                            setShowSpotlight(false);
                          }}
                          className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-muted text-foreground transition-colors cursor-pointer group text-right"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="p-1.5 rounded-md bg-muted border border-border text-foreground shrink-0">
                              <Briefcase size={14} />
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-medium truncate">{proj.title}</div>
                              {proj.code && (
                                <div className="text-[10.5px] font-mono tabular-nums text-muted-foreground">
                                  کد پیمان: {proj.code}
                                </div>
                              )}
                            </div>
                          </div>
                          <Badge variant="outline">
                            {proj.statusBadge || 'انتخاب پروژه'}
                          </Badge>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {showSettingsModal && (
        <Suspense fallback={null}>
          <SystemSettingsModal
            isOpen={showSettingsModal}
            onClose={() => setShowSettingsModal(false)}
            themeColor={themeColor}
            onColorChange={handleColorChange}
            isDarkMode={isDarkMode}
            themeModePref={themeModePref}
            onToggleDarkMode={toggleDarkMode}
            isSystemAdmin={isSystemAdmin}
            activeProjectTitle={activeProjectTitle}
            currentUser={currentUser}
            dbStatus={dbStatus}
            onOpenDatabaseModal={(tab) => {
              setDbInitialTab(tab);
              setShowDatabaseModal(true);
            }}
          />
        </Suspense>
      )}

      {isSystemAdmin && showDatabaseModal && (
        <Suspense fallback={null}>
          <DatabaseServerManagerModal
            isOpen={showDatabaseModal}
            onClose={() => setShowDatabaseModal(false)}
            initialTab={dbInitialTab}
          />
        </Suspense>
      )}
    </>
  );
}
