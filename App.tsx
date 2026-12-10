import React, { useState, useEffect, useRef, Suspense } from 'react';
import { HashRouter as Router } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import MacOSDock from './components/MacOSDock';
import Login from './pages/Login';
import { ShieldAlert, Loader2, LogOut, X } from 'lucide-react';
import { SystemAdminService } from './services/systemAdminService';
import { NotificationService } from './services/notificationService';
import { DatabaseBackupService } from './services/databaseBackupService';
import { GlobalCacheService } from './services/globalCacheService';
import { hydrateAppBeforeWorkspace, isAppFullyHydrated, warmUpGlobalCache } from './services/appCacheBootstrap';
import { initTheme, applyThemeMode, getSavedThemeModePreference } from './src/utils/theme';
import { CentralNotificationPopup } from './components/CentralNotificationPopup';
import { Notification } from './types';
import { ModuleId } from './systemAdminTypes';
import { getAppModules } from './src/utils/appModuleLoader';

function ModuleLoadingFallback() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[380px] gap-3 text-stone-500 dark:text-slate-400">
      <div className="w-12 h-12 rounded-2xl bg-white dark:bg-[#1c1c1e] border border-stone-200/70 dark:border-white/10 shadow-sm flex items-center justify-center text-[#007aff]">
        <Loader2 size={24} className="animate-spin transform-gpu" />
      </div>
      <span className="text-xs font-bold">در حال بارگذاری بخش...</span>
    </div>
  );
}

function ModuleAccessDenied({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[460px] bg-white dark:bg-slate-900 rounded-3xl border border-rose-200/70 dark:border-rose-900/40 shadow-sm p-10 text-center animate-fadeIn">
      <div className="w-20 h-20 bg-rose-50 dark:bg-rose-950/50 rounded-3xl flex items-center justify-center mb-5 text-rose-600 dark:text-rose-400 border border-rose-200/70 dark:border-rose-800/50">
        <ShieldAlert size={40} />
      </div>
      <h2 className="font-black text-xl md:text-2xl text-stone-800 dark:text-white">عدم دسترسی به این ماژول</h2>
      <p className="text-stone-500 dark:text-slate-400 text-xs md:text-sm mt-2 max-w-md leading-relaxed font-bold">
        مجوز مشاهده این بخش در ماتریس دسترسی حساب کاربری شما غیرفعال شده است. در صورت نیاز با مدیر پروژه یا سرپرست کارگاه سازمان خود هماهنگ نمایید.
      </p>
      <button
        onClick={onBack}
        className="mt-6 px-6 py-2.5 bg-amber-500 hover:bg-amber-600 text-stone-950 rounded-xl text-xs font-black shadow-md transition-all cursor-pointer"
      >
        بازگشت به داشبورد
      </button>
    </div>
  );
}

function ComingSoon({ title, icon: Icon, desc }: { title: string, icon: any, desc: string }) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[500px] bg-white dark:bg-slate-900 rounded-3xl border border-stone-200/70 dark:border-slate-800 shadow-sm text-stone-400 dark:text-slate-500 p-12 text-center animate-fadeIn">
      <div className="w-24 h-24 bg-stone-50 dark:bg-slate-800/80 rounded-3xl flex items-center justify-center mb-6 text-amber-500 dark:text-amber-400 border border-stone-100 dark:border-slate-700 shadow-xs">
        <Icon size={48} strokeWidth={1.75} />
      </div>
      <h2 className="font-black text-2xl md:text-3xl text-stone-800 dark:text-white tracking-tight">{title}</h2>
      <p className="text-stone-500 dark:text-slate-400 text-sm md:text-base mt-3 max-w-sm leading-relaxed font-bold">{desc}</p>
      <div className="mt-8 px-6 py-2 bg-amber-500/10 dark:bg-amber-400/10 text-amber-600 dark:text-amber-400 rounded-full text-[11px] font-black uppercase tracking-widest border border-amber-500/20 dark:border-amber-400/20">
        در حال توسعه و پیاده‌سازی
      </div>
    </div>
  );
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; error: Error | null }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("Uncaught runtime error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center justify-center min-h-[400px] p-8 text-center bg-white dark:bg-slate-900 rounded-2xl border border-red-200 dark:border-red-900/50 shadow-sm my-6">
          <div className="w-16 h-16 bg-red-100 dark:bg-red-950/60 rounded-2xl flex items-center justify-center text-red-600 dark:text-red-400 mb-4">
            <ShieldAlert size={32} />
          </div>
          <h3 className="text-lg font-black text-stone-800 dark:text-white mb-2">خطایی در بارگذاری این بخش رخ داده است</h3>
          <p className="text-xs text-stone-500 dark:text-slate-400 max-w-md mb-6 leading-relaxed">
            سیستم با یک خطای غیرمنتظره مواجه شد. می‌توانید با بارگذاری مجدد یا بازگشت به داشبورد ادامه دهید.
          </p>
          <button
            onClick={() => {
              this.setState({ hasError: false, error: null });
              window.location.reload();
            }}
            className="px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-stone-950 font-black rounded-xl text-xs transition-all shadow-md shadow-amber-500/20 cursor-pointer"
          >
            تلاش مجدد و بارگذاری صفحه
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('hamyar_sidebar_open');
      if (saved !== null) {
        return saved === 'true';
      }
      return window.innerWidth >= 1024;
    }
    return true;
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('hamyar_sidebar_open', String(isSidebarOpen));
    }
  }, [isSidebarOpen]);

  const [userRole, setUserRole] = useState<string>('USER');
  const [isCentralNotificationOpen, setIsCentralNotificationOpen] = useState(false);
  const [prefillPersonnelIdForUsers, setPrefillPersonnelIdForUsers] = useState<string | undefined>(undefined);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [areModulesReady, setAreModulesReady] = useState(() => isAppFullyHydrated());
  const [modulesLoadPercent, setModulesLoadPercent] = useState(() => (isAppFullyHydrated() ? 100 : 0));
  const [hydrationStageText, setHydrationStageText] = useState('در حال بارگذاری کامل تمامی بخش‌ها و داده‌های سامانه');
  const mainScrollRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  const currentUser = SystemAdminService.getCurrentUser();

  // Real-time online document notification subscription
  useEffect(() => {
    if (!currentUser) return;

    const unsubscribe = NotificationService.subscribeToOnlineNotifications(
      currentUser.id,
      () => {
        NotificationService.playChimeSound();
        if (NotificationService.isAutoPopupEnabled()) {
          setIsCentralNotificationOpen(true);
        }
      }
    );

    const handleOpenCenter = () => {
      setIsCentralNotificationOpen(true);
    };
    const handleCustomNavigate = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (typeof detail === 'string' && detail.trim()) {
        setActiveTab(detail.trim());
      } else if (detail && typeof detail === 'object' && typeof detail.tab === 'string') {
        setActiveTab(detail.tab);
      }
    };
    window.addEventListener('open-central-notifications', handleOpenCenter);
    window.addEventListener('hamyar_navigate', handleCustomNavigate);

    return () => {
      unsubscribe();
      window.removeEventListener('open-central-notifications', handleOpenCenter);
      window.removeEventListener('hamyar_navigate', handleCustomNavigate);
    };
  }, [currentUser?.id]);

  const handleNavigateToDocument = (notification: Notification) => {
    NotificationService.markAsRead(notification.id);
    if (notification.recordId) {
      NotificationService.markDocumentAsRead(
        notification.recordId,
        currentUser?.id || 'guest',
        currentUser?.username
      );
    }

    if (notification.projectId) {
      localStorage.setItem('hamyar_selected_project_id', notification.projectId);
      window.dispatchEvent(new Event('project-changed'));
    }

    const mod = (notification.module || '').toUpperCase();
    const resolved = NotificationService.resolveDocumentInfo(
      notification.recordId,
      notification.module,
      (notification as any).targetModuleTab,
      notification
    );

    let targetMainTab = resolved.tab || 'technical-office';
    let targetSubTab = resolved.subTab || 'minutes';

    if (mod === 'COMMUNICATIONS_MEETINGS' || mod === 'MEETINGS') {
      targetMainTab = 'communications-meetings';
      targetSubTab = 'meetings';
    } else if (mod === 'COMMUNICATIONS_CHATS' || mod === 'CHATS') {
      targetMainTab = 'communications-chats';
      targetSubTab = 'chats';
    } else if (mod === 'COMMUNICATIONS') {
      targetMainTab = 'communications-letters';
      targetSubTab = 'letters';
    } else if (mod === 'STATEMENTS' || mod === 'CBS_STATEMENTS') {
      try {
        const rawCbs = localStorage.getItem('hamyar_cbs_statements');
        const cbsList = rawCbs ? JSON.parse(rawCbs) : [];
        if (
          mod === 'CBS_STATEMENTS' ||
          cbsList.some((s: any) => String(s.id) === String(notification.recordId))
        ) {
          targetMainTab = 'cbs-statements';
          targetSubTab = 'details';
        } else {
          targetMainTab = 'technical-office';
          targetSubTab = 'statements';
        }
      } catch {
        targetMainTab = mod === 'CBS_STATEMENTS' ? 'cbs-statements' : 'technical-office';
        targetSubTab = mod === 'CBS_STATEMENTS' ? 'details' : 'statements';
      }
    }

    const newUrl = `${window.location.pathname}?tab=${targetSubTab}&recordId=${notification.recordId}&projectId=${notification.projectId || ''}`;
    window.history.pushState({}, '', newUrl);

    setActiveTab(targetMainTab);

    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('hamyar-notification-clicked', { detail: notification }));
      window.dispatchEvent(
        new CustomEvent('hamyar-focus-record', { detail: { recordId: notification.recordId, module: mod } })
      );
    }, 150);
  };

  const requestLogout = () => {
    if (isLoggingOut) return;
    setShowLogoutConfirm(true);
  };

  const handleLogout = async (skipSync = false) => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    // Let the spinning logout state paint smoothly before network calls
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));

    const activeUser = sessionStorage.getItem('current_username') || localStorage.getItem('current_username') || 'admin';
    const activeToken = sessionStorage.getItem('hamyar_session_token') || localStorage.getItem('hamyar_session_token');

    try {
      if (!skipSync) {
        SystemAdminService.addAuditLog({
          user: activeUser,
          action: 'LOGOUT',
          details: `خروج کاربر ${activeUser} از سامانه`,
          source: 'احراز هویت و خروج',
          sourceType: 'AUTH'
        });
        // Flush pending edits (including logout audit log) with a strict 750ms ceiling so logout stays snappy
        const flushed = await DatabaseBackupService.flushPendingSync(undefined, 750).catch(() => false);
        if (flushed) {
          DatabaseBackupService.clearDirtyKeys();
        }
      }
      // Close server session with keepalive & short timeout (non-blocking feel)
      await Promise.race([
        DatabaseBackupService.logoutUserSession(activeUser, activeToken || undefined).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 450))
      ]);
    } finally {
      DatabaseBackupService.setAuthToken(null);
      GlobalCacheService.clearAll();
      sessionStorage.clear();
      localStorage.removeItem('hamyar_session');
      localStorage.removeItem('hamyar_session_token');
      localStorage.removeItem('user_role');
      localStorage.removeItem('current_username');
      localStorage.removeItem('user_org_id');
      setShowLogoutConfirm(false);
      setIsLoggingOut(false);
      setIsAuthenticated(false);
      setAreModulesReady(false);
      setModulesLoadPercent(0);
      setUserRole('USER');
      setActiveTab('dashboard');
    }
  };

  useEffect(() => {
    if (!showLogoutConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoggingOut) {
        setShowLogoutConfirm(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showLogoutConfirm, isLoggingOut]);

  // Listen for forced logout when the same username logs in on another device or when account is deleted
  useEffect(() => {
    const handleForceLogout = (e: any) => {
      const msg = typeof e?.detail === 'string'
        ? e.detail
        : (e?.detail?.reason || 'نشست کاربری شما پایان یافت.');
      localStorage.setItem('login_error', msg);
      DatabaseBackupService.setAuthToken(null);
      GlobalCacheService.clearAll();
      sessionStorage.clear();
      localStorage.removeItem('hamyar_session');
      localStorage.removeItem('hamyar_session_token');
      localStorage.removeItem('user_role');
      localStorage.removeItem('current_username');
      localStorage.removeItem('user_org_id');
      setIsAuthenticated(false);
      setAreModulesReady(false);
      setModulesLoadPercent(0);
      setUserRole('USER');
      setActiveTab('dashboard');
    };

    const verifyActiveSessionState = () => {
      const cur = (sessionStorage.getItem('current_username') || localStorage.getItem('current_username') || '').trim().toLowerCase();
      if (!cur || cur === 'admin') return;

      const delRaw = localStorage.getItem('hamyar_deleted_accounts');
      if (delRaw) {
        try {
          const delList = JSON.parse(delRaw);
          if (Array.isArray(delList) && delList.some((d: any) => (d.username || '').toLowerCase() === cur)) {
            handleForceLogout({ detail: 'حساب کاربری شما توسط مدیر سازمان حذف شده است و کلیه دسترسی‌های شما مسدود گردید.' });
            return;
          }
        } catch {}
      }

      const users = SystemAdminService.getUsers();
      const match = users.find(u => u.username.trim().toLowerCase() === cur);
      if (!match || match.isActive === false) {
        handleForceLogout({ 
          detail: !match 
            ? 'حساب کاربری شما توسط مدیر سازمان حذف شده است و کلیه دسترسی‌های شما مسدود گردید.' 
            : 'حساب کاربری شما غیرفعال شده است.' 
        });
      }
    };

    window.addEventListener('hamyar_force_logout', handleForceLogout);
    window.addEventListener('hamyar_user_deleted', verifyActiveSessionState);
    window.addEventListener('users-updated', verifyActiveSessionState);
    window.addEventListener('storage', verifyActiveSessionState);

    return () => {
      window.removeEventListener('hamyar_force_logout', handleForceLogout);
      window.removeEventListener('hamyar_user_deleted', verifyActiveSessionState);
      window.removeEventListener('users-updated', verifyActiveSessionState);
      window.removeEventListener('storage', verifyActiveSessionState);
    };
  }, []);

  useEffect(() => {
    // Sanitize any duplicate IDs in hamyar_cbs_nodes so React never encounters duplicate keys
    try {
      const rawNodes = localStorage.getItem('hamyar_cbs_nodes');
      if (rawNodes) {
        const parsedNodes = JSON.parse(rawNodes);
        if (Array.isArray(parsedNodes)) {
          const seenIds = new Set<string>();
          let modified = false;
          const sanitized = parsedNodes.map((n: any, idx: number) => {
            if (!n || typeof n !== 'object') return n;
            const rawId = String(n.id || `node_auto_${n.projectId || 'proj'}_${n.code || idx}_${idx}`);
            if (seenIds.has(rawId)) {
              modified = true;
              const uniqueId = `${rawId}_dup${idx}`;
              seenIds.add(uniqueId);
              return { ...n, id: uniqueId };
            }
            seenIds.add(rawId);
            return n;
          });
          if (modified) {
            localStorage.setItem('hamyar_cbs_nodes', JSON.stringify(sanitized));
          }
        }
      }
    } catch {}

    initTheme();
    DatabaseBackupService.initAutoSync();

    const handleThemeChange = () => {
      applyThemeMode(getSavedThemeModePreference());
    };

    window.addEventListener('storage', handleThemeChange);
    return () => {
      window.removeEventListener('storage', handleThemeChange);
    };
  }, []);

  useEffect(() => {
    // REQUIREMENT 3: If user closes the browser or enters URL afresh,
    // sessionStorage is empty, so do not auto-login and strictly display login page!
    const session = sessionStorage.getItem('hamyar_session');
    const authToken = DatabaseBackupService.getAuthToken();
    const mustChangePass = sessionStorage.getItem('hamyar_must_change_password') === 'true';

    if (session !== 'true' || !authToken || mustChangePass) {
      DatabaseBackupService.setAuthToken(null);
      sessionStorage.removeItem('hamyar_session');
      sessionStorage.removeItem('hamyar_session_token');
      sessionStorage.removeItem('hamyar_must_change_password');
      localStorage.removeItem('hamyar_session');
      localStorage.removeItem('hamyar_session_token');
      localStorage.removeItem('current_username');
      localStorage.removeItem('user_role');
      localStorage.removeItem('user_org_id');
      setIsAuthenticated(false);
      return;
    }

    const role = sessionStorage.getItem('user_role') || localStorage.getItem('user_role') || 'USER';
    const username = sessionStorage.getItem('current_username') || localStorage.getItem('current_username');
    
    if (username && username !== 'admin') {
      const users = SystemAdminService.getUsers();
      const foundUser = users.find(u => u.username.trim().toLowerCase() === username.trim().toLowerCase());
      
      const delRaw = localStorage.getItem('hamyar_deleted_accounts');
      let isDeletedAccount = false;
      if (delRaw) {
        try {
          const delList = JSON.parse(delRaw);
          if (Array.isArray(delList) && delList.some((d: any) => (d.username || '').toLowerCase() === username.trim().toLowerCase() || (foundUser && String(d.id || '') === String(foundUser.id)))) {
            isDeletedAccount = true;
          }
        } catch {}
      }

      if (!foundUser || isDeletedAccount || foundUser.isActive === false) {
        localStorage.setItem('login_error', (isDeletedAccount || !foundUser)
          ? 'حساب کاربری شما توسط مدیر سازمان حذف شده است و کلیه دسترسی‌های شما مسدود گردید.'
          : 'حساب کاربری شما غیرفعال شده است.');
        handleLogout(true);
        return;
      }
    }

    setIsAuthenticated(true);
    setUserRole(role);

    if (!isAppFullyHydrated()) {
      hydrateAppBeforeWorkspace((percent, label) => {
        setModulesLoadPercent(percent);
        if (label) setHydrationStageText(label);
      }).then(() => {
        setAreModulesReady(true);
      });
    } else {
      setAreModulesReady(true);
    }

    // Verify JWT session against server and refresh local cache from authoritative DB BEFORE any seed fallback
    DatabaseBackupService.verifyServerSession().then((res) => {
      if (!res.valid) {
        window.dispatchEvent(new CustomEvent('hamyar_force_logout', {
          detail: res.reason === 'DUPLICATE_LOGIN'
            ? 'نشست کاربری شما در دستگاه دیگری باز شده است. این نشست پایان یافت.'
            : 'نشست امنیتی شما منقضی یا لغو شده است. لطفاً مجدداً وارد شوید.'
        }));
      } else {
        const pullMode = DatabaseBackupService.getDirtyKeysCount() > 0 ? 'MERGE' : 'OVERWRITE';
        DatabaseBackupService.pullFromServer(pullMode)
          .then(async () => {
            if (role === 'SYSTEM_ADMIN' || role === 'ORG_ADMIN') {
              SystemAdminService.seedData();
            }
            // Refresh warmed global cache silently after server pull completes
            GlobalCacheService.markHydrated(false);
            await warmUpGlobalCache();
            return DatabaseBackupService.pollRealtime();
          })
          .catch(() => {});
      }
    }).catch(() => {});

    // Check if user has unread document notifications upon opening session
    setTimeout(() => {
      const activeUser = SystemAdminService.getCurrentUser();
      if (
        activeUser &&
        NotificationService.isAutoPopupEnabled() &&
        NotificationService.getUnreadCount(activeUser.id, activeUser.orgId) > 0
      ) {
        setIsCentralNotificationOpen(true);
      }
    }, 700);
  }, []);

  const handleLogin = () => {
    const role = sessionStorage.getItem('user_role') || localStorage.getItem('user_role') || 'USER';
    setUserRole(role);
    if (isAppFullyHydrated()) {
      setAreModulesReady(true);
      setModulesLoadPercent(100);
    } else {
      hydrateAppBeforeWorkspace((percent, label) => {
        setModulesLoadPercent(percent);
        if (label) setHydrationStageText(label);
      }).then(() => {
        setAreModulesReady(true);
      });
    }
    setIsAuthenticated(true);
    setActiveTab('dashboard');
    setIsSidebarOpen(false);
    if (role === 'SYSTEM_ADMIN' || role === 'ORG_ADMIN') {
      SystemAdminService.seedData();
    }

    // Login.tsx already pulled the authoritative database before calling onLogin(); start realtime polling
    DatabaseBackupService.pollRealtime().catch(() => {});

    // Automatically open central notification popup upon login if there are pending notifications
    setTimeout(() => {
      const activeUser = SystemAdminService.getCurrentUser();
      if (activeUser && NotificationService.getUnreadCount(activeUser.id, activeUser.orgId) > 0) {
        NotificationService.playChimeSound();
        if (NotificationService.isAutoPopupEnabled()) {
          setIsCentralNotificationOpen(true);
        }
      }
    }, 600);
  };

  const canViewModule = (moduleId: string): boolean => {
    const activeUser = SystemAdminService.getCurrentUser();
    if (!activeUser) return userRole === 'SYSTEM_ADMIN';
    return SystemAdminService.checkPermission(activeUser.id, moduleId, 'view');
  };

  const guardModule = (moduleId: string, element: React.ReactNode) => {
    return canViewModule(moduleId) ? element : <ModuleAccessDenied onBack={() => setActiveTab('dashboard')} />;
  };

  const renderContent = () => {
    const {
      Dashboard,
      Projects,
      TechnicalOffice,
      Materials,
      Communications,
      Execution,
      CbsStatements,
      CbsManagement,
      CbsContracts,
      QualityControl,
      Planning,
      Hse,
      DccArchive,
      Organizations,
      ProjectAssignments,
      OrgAdmins,
      AllUsers,
      SystemAuditLogs,
      HR,
    } = getAppModules();

    switch (activeTab) {
      case 'dashboard': return <Dashboard onNavigate={(tab: string) => setActiveTab(tab)} />;
      case 'projects':
      case 'project-definition': return guardModule(ModuleId.PROJECT_DEFINITION, <Projects />);
      case 'cbs-management': return guardModule(ModuleId.PROJECT_DEFINITION, <div className="theme-adaptive-module w-full min-h-full"><CbsManagement /></div>);
      case 'cbs-contracts': return guardModule(ModuleId.PROJECT_DEFINITION, <div className="theme-adaptive-module w-full min-h-full"><CbsContracts /></div>);
      case 'technical-office': return guardModule(ModuleId.TECHNICAL_OFFICE, <div className="theme-adaptive-module w-full min-h-full"><TechnicalOffice /></div>);
      case 'cbs-statements': return guardModule(ModuleId.CBS_STATEMENTS, <div className="theme-adaptive-module w-full min-h-full"><CbsStatements /></div>);
      case 'materials': return guardModule(ModuleId.TECHNICAL_OFFICE, <div className="theme-adaptive-module w-full min-h-full"><Materials /></div>);
      case 'communications':
      case 'communications-secretariat':
      case 'communications-letters':
      case 'communications-meetings':
      case 'communications-chats':
        return guardModule(
          ModuleId.COMMUNICATIONS,
          <div className="theme-adaptive-module w-full min-h-full">
            <Communications activeSubTab={activeTab} onSubTabChange={setActiveTab} />
          </div>
        );
      case 'execution': return guardModule(ModuleId.EXECUTION, <div className="theme-adaptive-module w-full min-h-full"><Execution /></div>);
      case 'quality-control': return guardModule(ModuleId.QUALITY_CONTROL, <div className="theme-adaptive-module w-full min-h-full"><QualityControl /></div>);
      case 'planning': return guardModule(ModuleId.PLANNING, <div className="theme-adaptive-module w-full min-h-full"><Planning /></div>);
      case 'hse': return guardModule(ModuleId.HSE, <div className="theme-adaptive-module w-full min-h-full"><Hse /></div>);
      case 'dcc-archive': return guardModule(ModuleId.DCC_ARCHIVE, <div className="theme-adaptive-module w-full min-h-full"><DccArchive /></div>);
      case 'hr':
      case 'hr-personnel':
      case 'org-users':
        return SystemAdminService.canUserAccessHR() ? (
          <div className="theme-adaptive-module w-full min-h-full">
            <HR
              initialViewMode={activeTab === 'org-users' ? 'ACCOUNTS' : undefined}
              prefillPersonnelId={prefillPersonnelIdForUsers}
              onPrefillConsumed={() => setPrefillPersonnelIdForUsers(undefined)}
            />
          </div>
        ) : (
          <ModuleAccessDenied onBack={() => setActiveTab('dashboard')} />
        );
      case 'admin-orgs': return userRole === 'SYSTEM_ADMIN' ? <div className="theme-adaptive-module w-full min-h-full"><Organizations /></div> : <ModuleAccessDenied onBack={() => setActiveTab('dashboard')} />;
      case 'admin-assignments': return userRole === 'SYSTEM_ADMIN' ? <div className="theme-adaptive-module w-full min-h-full"><ProjectAssignments /></div> : <ModuleAccessDenied onBack={() => setActiveTab('dashboard')} />;
      case 'admin-users': return userRole === 'SYSTEM_ADMIN' ? <div className="theme-adaptive-module w-full min-h-full"><OrgAdmins /></div> : <ModuleAccessDenied onBack={() => setActiveTab('dashboard')} />;
      case 'admin-all-users': return userRole === 'SYSTEM_ADMIN' ? <div className="theme-adaptive-module w-full min-h-full"><AllUsers /></div> : <ModuleAccessDenied onBack={() => setActiveTab('dashboard')} />;
      case 'system-audit': return userRole === 'SYSTEM_ADMIN' ? <div className="theme-adaptive-module w-full min-h-full"><SystemAuditLogs /></div> : <ModuleAccessDenied onBack={() => setActiveTab('dashboard')} />;
      default: return <Dashboard />;
    }
  };

  if (!isAuthenticated) {
    return <Login onLogin={handleLogin} />;
  }

  if (!areModulesReady) {
    return (
      <div
        className="h-screen w-screen flex flex-col items-center justify-center bg-[#f5f5f7] dark:bg-[#0e0e11] text-stone-900 dark:text-slate-100 font-['Vazirmatn'] p-6 select-none"
        dir="rtl"
      >
        <div className="w-full max-w-sm bg-white dark:bg-[#1c1c1e] rounded-3xl border border-stone-200/80 dark:border-white/10 shadow-xl p-8 flex flex-col items-center text-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#007aff]/10 border border-[#007aff]/20 flex items-center justify-center text-[#007aff]">
            <Loader2 size={30} className="animate-spin transform-gpu" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-black text-stone-900 dark:text-white">
              لطفاً منتظر بمانید...
            </h2>
            <p className="text-xs font-medium text-stone-500 dark:text-slate-400">
              {hydrationStageText}
            </p>
          </div>
          <div className="w-full space-y-1.5 pt-1">
            <div className="w-full h-2 bg-stone-100 dark:bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-l from-[#0a84ff] to-[#007aff] rounded-full transition-all duration-200 ease-out"
                style={{ width: `${Math.max(10, modulesLoadPercent)}%` }}
              />
            </div>
            <div className="text-[11px] font-mono font-bold text-[#007aff]">
              {modulesLoadPercent.toLocaleString('fa-IR')}٪
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Router>
      <div className="flex h-screen bg-[#f2f2f7] dark:bg-[#0e0e11] text-stone-900 dark:text-slate-100 font-['Vazirmatn'] overflow-hidden selection:bg-amber-400/30 selection:text-stone-900 transition-colors duration-300" dir="rtl">
        <Sidebar 
          activeTab={activeTab} 
          onTabChange={(id) => { 
            setActiveTab(id); 
            if (window.innerWidth < 1024) {
              setIsSidebarOpen(false); 
            }
          }} 
          isOpen={isSidebarOpen} 
          onClose={() => setIsSidebarOpen(false)}
          onLogout={requestLogout}
          userRole={userRole}
        />
        <div className="flex-1 flex flex-col min-w-0 h-full relative">
          <Header 
            activeTab={activeTab} 
            onMenuClick={() => setIsSidebarOpen(prev => !prev)} 
            onTabChange={setActiveTab} 
            onOpenNotificationCenter={() => setIsCentralNotificationOpen(prev => !prev)}
          />
          <main ref={mainScrollRef} className="flex-1 overflow-y-auto pb-24 relative bg-[#f5f5f7]/80 dark:bg-[#121215]/90">
            <div className="p-4 md:p-7 min-h-full">
              <div className="max-w-[1700px] mx-auto min-h-full">
                <ErrorBoundary>
                  <Suspense fallback={<ModuleLoadingFallback />}>
                    {renderContent()}
                  </Suspense>
                </ErrorBoundary>
              </div>
            </div>
          </main>
          <MacOSDock
            activeTab={activeTab}
            onTabChange={(tabId) => setActiveTab(tabId)}
            onOpenSpotlight={() => window.dispatchEvent(new Event('open-macos-spotlight'))}
          />
        </div>
      </div>

      <CentralNotificationPopup 
        isOpen={isCentralNotificationOpen}
        onClose={() => setIsCentralNotificationOpen(false)}
        onNavigateToTab={(tab) => {
          setActiveTab(tab);
        }}
        onNavigateToDocument={handleNavigateToDocument}
      />

      {/* Logout Confirmation Modal */}
      {showLogoutConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          data-modal="true"
          className="fixed inset-0 z-[120] flex items-center justify-center p-4"
          dir="rtl"
        >
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => {
              if (!isLoggingOut) setShowLogoutConfirm(false);
            }}
          />
          <div className="relative w-full max-w-sm bg-white dark:bg-[#1c1c1e] rounded-[22px] shadow-2xl border border-stone-200/80 dark:border-white/15 p-6 animate-scaleIn">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center border border-rose-500/20 shrink-0">
                  <LogOut size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-stone-900 dark:text-white">
                    خروج از حساب کاربری
                  </h3>
                  <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                    تأیید پایان نشست کاربری فعلی
                  </p>
                </div>
              </div>
              {!isLoggingOut && (
                <button
                  type="button"
                  onClick={() => setShowLogoutConfirm(false)}
                  className="p-1.5 rounded-lg text-stone-400 hover:bg-stone-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              )}
            </div>

            <p className="text-xs sm:text-sm text-stone-600 dark:text-slate-300 leading-relaxed mb-5">
              آیا مطمئن هستید که می‌خواهید از حساب کاربری خود خارج شوید؟ کلیه تغییرات ثبت‌شده پیش از خروج به صورت خودکار ذخیره می‌شوند.
            </p>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={isLoggingOut}
                onClick={() => setShowLogoutConfirm(false)}
                className="flex-1 py-2.5 px-4 rounded-xl text-xs font-bold bg-stone-100 hover:bg-stone-200 dark:bg-white/10 dark:hover:bg-white/15 text-stone-700 dark:text-slate-200 transition-colors disabled:opacity-50 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={isLoggingOut}
                onClick={() => handleLogout(false)}
                className="flex-1 py-2.5 px-4 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-md shadow-rose-500/20 flex items-center justify-center gap-2 transition-colors disabled:opacity-80 cursor-pointer"
              >
                {isLoggingOut ? (
                  <>
                    <Loader2 size={15} className="animate-spin transform-gpu shrink-0" />
                    <span>در حال خروج...</span>
                  </>
                ) : (
                  <>
                    <LogOut size={15} />
                    <span>بله، خروج</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </Router>
  );
}
