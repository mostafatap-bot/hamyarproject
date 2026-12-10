import React, { useState, useEffect, useMemo } from 'react';
import {
  Bell,
  Search,
  Settings,
  Menu,
  Moon,
  Sun,
  Palette,
  Database,
  Download,
  Upload,
  RotateCcw,
  Server,
  X,
  Check,
  ShieldCheck,
  Sliders,
  Command,
  ArrowLeft,
  Maximize2,
  Minimize2,
  Briefcase,
  LayoutDashboard,
} from 'lucide-react';
import { NAV_ITEMS } from '../constants';
import { SystemAdminService } from '../services/systemAdminService';
import { NotificationService } from '../services/notificationService';
import { Notification } from '../types';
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
import SystemSettingsModal from './SystemSettingsModal';
import { DatabaseServerManagerModal, DatabaseModalTab } from './admin/DatabaseServerManagerModal';
import { DatabaseBackupService, DbStatusInfo } from '../services/databaseBackupService';

interface HeaderProps {
  activeTab: string;
  onMenuClick: () => void;
  onTabChange?: (tab: string) => void;
  onOpenNotificationCenter?: () => void;
}

export default function Header({
  activeTab,
  onMenuClick,
  onTabChange,
  onOpenNotificationCenter,
}: HeaderProps) {
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showDatabaseModal, setShowDatabaseModal] = useState(false);
  const [showSpotlight, setShowSpotlight] = useState(false);
  const [spotlightQuery, setSpotlightQuery] = useState('');
  const [dbInitialTab, setDbInitialTab] = useState<DatabaseModalTab>('BACKUP');
  const [dbStatus, setDbStatus] = useState<DbStatusInfo>(() => DatabaseBackupService.getCurrentDbStatus());
  const [themeColor, setThemeColor] = useState(() => getSavedThemeColor());
  const [macosPrefs, setMacosPrefs] = useState<MacOSSystemPreferences>(() => getMacOSPreferences());
  const [isFormOrModalOpen, setIsFormOrModalOpen] = useState(false);
  const [isHoveringTop, setIsHoveringTop] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const getProjectTitle = (selectedId: string): string => {
    try {
      const raw = localStorage.getItem('hamyar_projects');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const match = parsed.find((p: any) => String(p.id) === String(selectedId));
          if (match) return match.title || match.name || 'پروژه فعال';
        }
      }
      const projects = SystemAdminService.getProjects();
      const matched = projects.find((p) => String(p.id) === String(selectedId));
      if (matched) return matched.name || (matched as any).title || 'پروژه فعال';
      if (projects.length > 0) return projects[0].name || (projects[0] as any).title || 'پروژه فعال';
      return 'پروژه فعال';
    } catch {
      return 'پروژه فعال';
    }
  };

  const [activeProjectTitle, setActiveProjectTitle] = useState<string>(() => {
    const selectedId = localStorage.getItem('hamyar_selected_project_id') || '1';
    return getProjectTitle(selectedId);
  });

  useEffect(() => {
    const updateActiveProject = (e?: Event) => {
      try {
        const customEvent = e as CustomEvent<{ projectId: string }>;
        const selectedId =
          customEvent?.detail?.projectId || localStorage.getItem('hamyar_selected_project_id') || '1';
        setActiveProjectTitle(getProjectTitle(selectedId));
      } catch (err) {
        console.error('Error updating active project in Header', err);
      }
    };

    updateActiveProject();

    window.addEventListener('project-changed', updateActiveProject);
    window.addEventListener('projects-updated', updateActiveProject);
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

  // Observe whether any data entry form or modal is open using the shared lightweight observer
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

  let currentItem = NAV_ITEMS.find((item) => item.id === activeTab);

  if (!currentItem) {
    const lookupId = activeTab === 'org-users' ? 'hr-personnel' : activeTab;
    for (const parent of NAV_ITEMS) {
      if (parent.children) {
        const child = parent.children.find((c) => c.id === lookupId);
        if (child) {
          currentItem = child;
          break;
        }
      }
    }
  }

  // Spotlight search items (filtered modules + registered projects)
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
              if (!isAuth || !SystemAdminService.checkPermission(curUser.id, 'communications', 'view')) return;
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

    let projectItems: { id: string; title: string; code: string }[] = [];
    try {
      const raw = localStorage.getItem('hamyar_projects');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          projectItems = parsed
            .filter((p: any) => !curUser || SystemAdminService.canUserAccessProject(String(p.id), curUser))
            .map((p: any) => ({
              id: String(p.id),
              title: p.title || p.name || 'پروژه',
              code: p.code || '',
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
            className="mt-0.5 px-3 py-0.5 rounded-b-lg bg-stone-800/75 dark:bg-white/20 text-white text-[9.5px] font-bold backdrop-blur-md shadow-sm opacity-75 hover:opacity-100 md:opacity-45 md:hover:opacity-100 transition-opacity cursor-pointer"
            title="نمایش نوار ابزار بالای صفحه"
            aria-label="نمایش نوار بالای صفحه"
          >
            نمایش نوار بالا
          </button>
        </div>
      )}
      <header
        onMouseEnter={() => setIsHoveringTop(true)}
        onMouseLeave={() => setIsHoveringTop(false)}
        className={`h-14 md:h-16 ${
          macosPrefs.translucentBackgrounds
            ? 'bg-white/80 dark:bg-[#1c1c1e]/85 backdrop-blur-3xl'
            : 'bg-white dark:bg-[#1c1c1e]'
        } border-b border-stone-200/80 dark:border-white/10 flex items-center justify-between px-4 md:px-6 transition-all duration-300 shrink-0 select-none ${
          macosPrefs.autoHideHeader && isFormOrModalOpen
            ? `fixed top-0 inset-x-0 w-full z-[100001] shadow-[0_16px_40px_rgba(0,0,0,0.18)] ${
                isHoveringTop
                  ? 'translate-y-0 opacity-100 pointer-events-auto'
                  : '-translate-y-full opacity-0 pointer-events-none'
              }`
            : 'sticky top-0 z-30 translate-y-0 opacity-100 pointer-events-auto shadow-[0_1px_2px_rgba(0,0,0,0.03)]'
        }`}
      >
        {/* Right Section: Sidebar Toggle + Active Window Title & Project Segmented Pill */}
        <div className="flex items-center gap-2.5 md:gap-4">
          <button
            onClick={onMenuClick}
            className="p-2 hover:bg-stone-200/70 dark:hover:bg-white/10 rounded-xl text-stone-600 dark:text-slate-300 transition-all active:scale-95 flex items-center justify-center cursor-pointer border border-transparent hover:border-stone-300/50 dark:hover:border-white/10"
            aria-label="باز و بسته کردن نوار کناری"
            title="نوار کناری"
          >
            <Menu size={19} />
          </button>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex w-9 h-9 bg-gradient-to-b from-amber-400 to-amber-500 text-stone-950 rounded-[10px] items-center justify-center shadow-[0_3px_8px_rgba(217,119,6,0.28),inset_0_1px_0.5px_rgba(255,255,255,0.5)] border border-amber-300/40 shrink-0">
              {currentItem?.icon || <LayoutDashboard size={18} />}
            </div>
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                <h1 className="text-sm md:text-base font-black text-stone-900 dark:text-white tracking-tight">
                  {currentItem?.label || 'میز کار هوشمند'}
                </h1>
                <span className="hidden lg:inline-flex items-center gap-1.5 bg-emerald-500/10 dark:bg-emerald-400/15 text-emerald-700 dark:text-emerald-400 text-[10px] font-black px-2.5 py-0.5 rounded-full border border-emerald-500/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  برخط
                </span>
              </div>
              <div className="hidden sm:flex items-center gap-1.5 text-[10.5px] font-bold text-stone-500 dark:text-slate-400">
                <span>پروژه فعال:</span>
                <button
                  onClick={() => onTabChange?.('projects')}
                  className="text-stone-800 dark:text-slate-200 font-black hover:text-amber-600 dark:hover:text-amber-400 transition-colors cursor-pointer truncate max-w-[220px]"
                  title="مشاهده و تغییر پروژه فعال"
                >
                  {activeProjectTitle}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Center Section: macOS Spotlight Trigger Bar (⌘K) */}
        <div className="hidden md:flex items-center justify-center flex-1 max-w-md mx-4">
          <button
            onClick={() => {
              setSpotlightQuery('');
              setShowSpotlight(true);
            }}
            className="w-full flex items-center justify-between px-3.5 py-2 rounded-xl bg-stone-200/65 dark:bg-white/[0.07] hover:bg-stone-200/90 dark:hover:bg-white/[0.11] border border-stone-300/60 dark:border-white/10 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] text-stone-500 dark:text-slate-400 transition-all cursor-pointer group"
          >
            <div className="flex items-center gap-2.5 text-xs font-bold">
              <Search size={15} className="text-stone-400 group-hover:text-amber-500 transition-colors" />
              <span>جستجوی سریع در ماژول‌ها و قراردادها...</span>
            </div>
            <kbd className="px-2 py-0.5 text-[10px] font-mono font-black bg-white/80 dark:bg-white/10 text-stone-600 dark:text-slate-300 rounded-md border border-stone-300/60 dark:border-white/15 shadow-2xs">
              ⌘K
            </kbd>
          </button>
        </div>

        {/* Left Section: Control Center Buttons + macOS Window Traffic Lights */}
        <div className="flex items-center gap-2 md:gap-2.5">
          {/* Mobile Spotlight Button */}
          <button
            onClick={() => {
              setSpotlightQuery('');
              setShowSpotlight(true);
            }}
            className="md:hidden p-2 bg-stone-200/60 dark:bg-white/10 rounded-xl text-stone-700 dark:text-slate-200"
            title="جستجو (⌘K)"
          >
            <Search size={17} />
          </button>

          {/* Quick Appearance Toggle (macOS Control Center style) */}
          <button
            onClick={() => toggleDarkMode()}
            className="p-2 bg-stone-200/60 dark:bg-white/[0.08] hover:bg-stone-300/70 dark:hover:bg-white/15 rounded-xl text-stone-700 dark:text-slate-200 transition-all active:scale-95 border border-stone-300/50 dark:border-white/10 cursor-pointer"
            title={isDarkMode ? 'تغییر به ظاهر روشن' : 'تغییر به ظاهر تیره'}
          >
            {isDarkMode ? (
              <Sun size={17} className="text-amber-400 semantic-amber" />
            ) : (
              <Moon size={17} className="text-stone-700" />
            )}
          </button>

          {/* Notifications Trigger */}
          <button
            onClick={() => {
              if (onOpenNotificationCenter) {
                onOpenNotificationCenter();
              } else {
                window.dispatchEvent(new Event('open-central-notifications'));
              }
            }}
            className="p-2 bg-stone-200/60 dark:bg-white/[0.08] hover:bg-stone-300/70 dark:hover:bg-white/15 rounded-xl text-stone-700 dark:text-slate-200 relative transition-all active:scale-95 border border-stone-300/50 dark:border-white/10 cursor-pointer group"
            title="مرکز اعلان‌ها"
          >
            <Bell size={17} className="group-hover:text-amber-500 transition-colors" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 bg-[#ff3b30] text-white text-[9.5px] font-black rounded-full flex items-center justify-center border-2 border-white dark:border-[#1c1c1e] shadow-xs">
                {unreadCount}
              </span>
            )}
          </button>

          {/* Unified macOS System Settings Button */}
          <button
            onClick={() => setShowSettingsModal(true)}
            className="p-2 bg-stone-200/60 dark:bg-white/[0.08] hover:bg-stone-300/70 dark:hover:bg-white/15 rounded-xl text-stone-700 dark:text-slate-200 relative transition-all active:scale-95 border border-stone-300/50 dark:border-white/10 cursor-pointer group"
            title="تنظیمات سامانه"
          >
            <Settings size={17} className="group-hover:rotate-45 group-hover:text-amber-500 transition-all duration-300" />
          </button>

          {/* Divider before macOS Window Controls */}
          <div className="hidden sm:block w-[1px] h-5 bg-stone-300/70 dark:bg-white/15 mx-1" />

          {/* Authentic macOS Traffic Lights Window Controls (Red / Yellow / Green) */}
          <div
            className="hidden sm:flex items-center gap-2 px-1.5 py-1 rounded-full group/traffic"
            dir="ltr"
            title="کنترل‌های پنجره"
          >
            {/* Red: Go to Dashboard */}
            <button
              onClick={() => onTabChange?.('dashboard')}
              className="w-3.5 h-3.5 rounded-full bg-[#ff5f57] border border-[#e0443e] flex items-center justify-center text-[#4d0000] shadow-inner transition-transform active:scale-90 cursor-pointer"
              title="بازگشت به میز کار اصلی"
            >
              <span className="opacity-0 group-hover/traffic:opacity-100 text-[9px] font-black leading-none">
                ×
              </span>
            </button>
            {/* Yellow: Toggle Sidebar */}
            <button
              onClick={onMenuClick}
              className="w-3.5 h-3.5 rounded-full bg-[#febc2e] border border-[#dea123] flex items-center justify-center text-[#5c3c00] shadow-inner transition-transform active:scale-90 cursor-pointer"
              title="جمع‌کردن / بازکردن نوار کناری"
            >
              <span className="opacity-0 group-hover/traffic:opacity-100 text-[9px] font-black leading-none">
                −
              </span>
            </button>
            {/* Green: Fullscreen Mode */}
            <button
              onClick={toggleFullscreen}
              className="w-3.5 h-3.5 rounded-full bg-[#28c840] border border-[#1aab29] flex items-center justify-center text-[#003b00] shadow-inner transition-transform active:scale-90 cursor-pointer"
              title={isFullscreen ? 'خروج از حالت تمام‌صفحه' : 'نمایش تمام‌صفحه'}
            >
              <span className="opacity-0 group-hover/traffic:opacity-100 text-[8px] font-black leading-none">
                {isFullscreen ? '−' : '+'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* macOS Spotlight Search Command Palette Modal (⌘K) */}
      {showSpotlight && (
        <div
          id="macos-spotlight-backdrop"
          className="fixed inset-0 z-[500] flex items-start justify-center pt-20 px-4 bg-black/40 backdrop-blur-md animate-fadeIn"
          onClick={() => setShowSpotlight(false)}
          dir="rtl"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white/90 dark:bg-[#1c1c1e]/90 backdrop-blur-3xl rounded-2xl border border-white/60 dark:border-white/15 shadow-[0_25px_70px_rgba(0,0,0,0.45)] overflow-hidden animate-scaleIn"
          >
            {/* Spotlight Input Row */}
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-stone-200/80 dark:border-white/10">
              <Search size={20} className="text-amber-500 shrink-0" />
              <input
                type="text"
                autoFocus
                value={spotlightQuery}
                onChange={(e) => setSpotlightQuery(e.target.value)}
                placeholder="جستجوی ماژول، بخش، قرارداد یا پروژه..."
                className="w-full bg-transparent text-sm md:text-base font-bold text-stone-900 dark:text-white placeholder-stone-400 dark:placeholder-slate-500 focus:outline-none"
              />
              <button
                onClick={() => setShowSpotlight(false)}
                className="px-2 py-1 text-[10px] font-mono font-bold bg-stone-200/70 dark:bg-white/10 text-stone-600 dark:text-slate-300 rounded-md hover:bg-stone-300/70 cursor-pointer"
              >
                ESC
              </button>
            </div>

            {/* Spotlight Results */}
            <div className="max-h-[60vh] overflow-y-auto p-3 space-y-4 custom-scrollbar">
              {/* Modules */}
              <div>
                <div className="px-2.5 pb-1.5 text-[10px] font-black text-stone-400 dark:text-slate-400 uppercase tracking-wider">
                  ماژول‌ها و بخش‌های نرم‌افزار
                </div>
                <div className="space-y-1">
                  {spotlightResults.modules.map((mod) => (
                    <button
                      key={mod.id}
                      onClick={() => {
                        onTabChange?.(mod.id);
                        setShowSpotlight(false);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-amber-500 hover:text-stone-950 text-stone-800 dark:text-slate-200 transition-colors cursor-pointer group text-right"
                    >
                      <div className="flex items-center gap-3">
                        <span className="p-1.5 rounded-lg bg-stone-100 dark:bg-white/10 group-hover:bg-black/10 text-amber-500 group-hover:text-stone-950">
                          {mod.icon || <Command size={15} />}
                        </span>
                        <div>
                          <div className="text-xs font-black">{mod.label}</div>
                          <div className="text-[10px] font-bold opacity-70">{mod.category}</div>
                        </div>
                      </div>
                      <ArrowLeft size={14} className="opacity-50 group-hover:opacity-100" />
                    </button>
                  ))}
                </div>
              </div>

              {/* Projects / Contracts */}
              {spotlightResults.projects.length > 0 && (
                <div className="pt-2 border-t border-stone-200/60 dark:border-white/10">
                  <div className="px-2.5 pb-1.5 text-[10px] font-black text-stone-400 dark:text-slate-400 uppercase tracking-wider">
                    پروژه‌ها و قراردادهای ثبت‌شده (انتخاب به عنوان پروژه فعال)
                  </div>
                  <div className="space-y-1">
                    {spotlightResults.projects.map((proj) => (
                      <button
                        key={proj.id}
                        onClick={() => {
                          localStorage.setItem('hamyar_selected_project_id', proj.id);
                          window.dispatchEvent(
                            new CustomEvent('project-changed', { detail: { projectId: proj.id } })
                          );
                          onTabChange?.('projects');
                          setShowSpotlight(false);
                        }}
                        className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-amber-500 hover:text-stone-950 text-stone-800 dark:text-slate-200 transition-colors cursor-pointer group text-right"
                      >
                        <div className="flex items-center gap-3">
                          <span className="p-1.5 rounded-lg bg-amber-500/15 text-amber-500 group-hover:bg-black/10 group-hover:text-stone-950">
                            <Briefcase size={15} />
                          </span>
                          <div>
                            <div className="text-xs font-black">{proj.title}</div>
                            {proj.code && (
                              <div className="text-[10px] font-mono font-bold opacity-70">
                                کد پیمان: {proj.code}
                              </div>
                            )}
                          </div>
                        </div>
                        <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-stone-100 dark:bg-white/10 group-hover:bg-black/15">
                          انتخاب پروژه
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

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

      {isSystemAdmin && showDatabaseModal && (
        <DatabaseServerManagerModal
          isOpen={showDatabaseModal}
          onClose={() => setShowDatabaseModal(false)}
          initialTab={dbInitialTab}
        />
      )}
    </>
  );
}
