import React, { useState, useEffect, useRef, Suspense } from 'react';
import { HashRouter as Router } from 'react-router-dom';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import MacOSDock from './components/MacOSDock';
import Login from './pages/Login';
import { ShieldAlert, Loader2, LogOut, X } from 'lucide-react';
import { SystemAdminService } from './services/systemAdminService';
import { NotificationService } from './services/notificationService';
import { DatabaseBackupService } from './services/databaseBackupService';
import { GlobalCacheService } from './services/globalCacheService';
import {
  hydrateAppBeforeWorkspace,
  isAppCoreReady,
  warmUpCoreCache,
  startBackgroundCacheWarmup,
  resetAppHydrationState,
} from './services/appCacheBootstrap';
import { initTheme, applyThemeMode, getSavedThemeMode, getSavedThemeModePreference, setSavedThemeMode } from './src/utils/theme';
import { CentralNotificationPopup } from './components/CentralNotificationPopup';
import { ContractOperationalGuard } from './components/contracts/ContractOperationalGuard';
import { Notification } from './types';
import { ModuleId } from './systemAdminTypes';
import { getAppModules, preloadAppModuleByTab } from './src/utils/appModuleLoader';
import {
  MODAL_CONTENT_VARIANTS,
  MODAL_OVERLAY_VARIANTS,
  TAB_CONTENT_VARIANTS,
  SPRING_UNIFIED,
} from './components/ui/MotionPrimitives';
import { Button } from './components/ui/Button';
import { AppToaster, appToast } from './components/ui/AppToaster';

function ModuleLoadingFallback() {
  return (
    <div className="flex flex-col items-center justify-center min-h-[360px] gap-3 text-muted-foreground">
      <div className="w-10 h-10 rounded-xl bg-card border border-border flex items-center justify-center text-foreground">
        <Loader2 size={18} strokeWidth={1.75} className="animate-spin transform-gpu" />
      </div>
      <span className="text-xs font-medium">در حال بارگذاری بخش...</span>
    </div>
  );
}

function ModuleAccessDenied({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[440px] bg-card rounded-xl border border-border p-6 md:p-10 text-center">
      <div className="w-12 h-12 bg-destructive/10 rounded-xl flex items-center justify-center mb-4 text-destructive border border-destructive/20">
        <ShieldAlert size={24} strokeWidth={1.75} />
      </div>
      <h2 className="font-semibold text-lg text-foreground tracking-tight">عدم دسترسی به این ماژول</h2>
      <p className="text-muted-foreground text-xs md:text-sm mt-2 max-w-md leading-relaxed">
        مجوز مشاهده این بخش در ماتریس دسترسی حساب کاربری شما غیرفعال شده است. در صورت نیاز با مدیر پروژه یا سرپرست کارگاه سازمان خود هماهنگ نمایید.
      </p>
      <Button
        variant="primary"
        onClick={onBack}
        className="mt-6"
      >
        بازگشت به داشبورد
      </Button>
    </div>
  );
}

function ComingSoon({ title, icon: Icon, desc }: { title: string, icon: any, desc: string }) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[460px] bg-card rounded-xl border border-border text-muted-foreground p-6 md:p-10 text-center">
      <div className="w-14 h-14 bg-muted rounded-xl flex items-center justify-center mb-5 text-foreground border border-border">
        <Icon size={26} strokeWidth={1.75} />
      </div>
      <h2 className="font-semibold text-xl text-foreground tracking-tight">{title}</h2>
      <p className="text-muted-foreground text-xs md:text-sm mt-2 max-w-sm leading-relaxed">{desc}</p>
      <div className="mt-6 px-3 py-1 bg-muted text-muted-foreground rounded-md text-[11px] font-medium border border-border">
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
        <div className="flex flex-col items-center justify-center min-h-[380px] p-6 md:p-8 text-center bg-card rounded-xl border border-destructive/30 my-6">
          <div className="w-12 h-12 bg-destructive/10 rounded-xl flex items-center justify-center text-destructive mb-4 border border-destructive/20">
            <ShieldAlert size={24} strokeWidth={1.75} />
          </div>
          <h3 className="text-base font-semibold text-foreground mb-1.5 tracking-tight">خطایی در بارگذاری این بخش رخ داده است</h3>
          <p className="text-xs text-muted-foreground max-w-md mb-6 leading-relaxed">
            سیستم با یک خطای غیرمنتظره مواجه شد. می‌توانید با بارگذاری مجدد یا بازگشت به داشبورد ادامه دهید.
          </p>
          <Button
            variant="primary"
            onClick={() => {
              this.setState({ hasError: false, error: null });
              window.location.reload();
            }}
          >
            تلاش مجدد و بارگذاری صفحه
          </Button>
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

  // Global Efferd shortcuts: 'd' for dark/light mode, Cmd/Ctrl+B for sidebar toggle
  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setIsSidebarOpen((prev) => !prev);
        return;
      }

      if (!isEditable && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        const nextMode = getSavedThemeMode() === 'dark' ? 'light' : 'dark';
        setSavedThemeMode(nextMode);
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  const [userRole, setUserRole] = useState<string>('USER');
  const [isCentralNotificationOpen, setIsCentralNotificationOpen] = useState(false);
  const [prefillPersonnelIdForUsers, setPrefillPersonnelIdForUsers] = useState<string | undefined>(undefined);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [areModulesReady, setAreModulesReady] = useState(() => isAppCoreReady('dashboard'));
  const [modulesLoadPercent, setModulesLoadPercent] = useState(() => (isAppCoreReady('dashboard') ? 100 : 0));
  const [hydrationStageText, setHydrationStageText] = useState('در حال آماده‌سازی سریع میز کار سامانه');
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

    if (mod === 'PROJECTS' || mod === 'CONTRACTS') {
      targetMainTab = 'projects';
      targetSubTab = (notification as any).targetModuleTab || resolved.subTab || 'registry';
    } else if (mod === 'COMMUNICATIONS_MEETINGS' || mod === 'MEETINGS') {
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

    preloadAppModuleByTab(targetMainTab);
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
      resetAppHydrationState();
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
      if (!skipSync) {
        appToast.info('خروج از حساب کاربری انجام شد', 'کلیه تغییرات شما با موفقیت ذخیره گردید.');
      }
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
      resetAppHydrationState();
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
    const mustChangePass = sessionStorage.getItem('hamyar_must_change_password') === 'true';

    if (session !== 'true' || mustChangePass) {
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

    if (!isAppCoreReady(activeTab)) {
      hydrateAppBeforeWorkspace((percent, label) => {
        setModulesLoadPercent(percent);
        if (label) setHydrationStageText(label);
      }, activeTab).then(() => {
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
            // Refresh core cache immediately and warm remaining caches gently in the background
            GlobalCacheService.markHydrated(false);
            await warmUpCoreCache();
            startBackgroundCacheWarmup(700);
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
    if (isAppCoreReady('dashboard')) {
      setAreModulesReady(true);
      setModulesLoadPercent(100);
    } else {
      hydrateAppBeforeWorkspace((percent, label) => {
        setModulesLoadPercent(percent);
        if (label) setHydrationStageText(label);
      }, 'dashboard').then(() => {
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

  const navigateToContractsTab = (subTab: 'registry' | 'governance' = 'registry') => {
    const newUrl = `${window.location.pathname}?tab=${subTab}`;
    window.history.pushState({}, '', newUrl);
    preloadAppModuleByTab('projects');
    setActiveTab('projects');
    setTimeout(() => {
      window.dispatchEvent(
        new CustomEvent('hamyar_open_document', { detail: { module: 'PROJECTS', tab: 'projects', subTab } })
      );
    }, 80);
  };

  const guardOperationalModule = (moduleId: string, moduleLabel: string, element: React.ReactNode) => {
    return guardModule(
      moduleId,
      <ContractOperationalGuard moduleLabel={moduleLabel} onNavigateToContracts={navigateToContractsTab}>
        {element}
      </ContractOperationalGuard>
    );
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
      FinanceAccounting,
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
      case 'cbs-management': return guardOperationalModule(ModuleId.PROJECT_DEFINITION, 'ساختار شکست هزینه (CBS)', <div className="theme-adaptive-module w-full min-h-full"><CbsManagement /></div>);
      case 'cbs-contracts': return guardOperationalModule(ModuleId.PROJECT_DEFINITION, 'قراردادهای CBS', <div className="theme-adaptive-module w-full min-h-full"><CbsContracts /></div>);
      case 'technical-office': return guardOperationalModule(ModuleId.TECHNICAL_OFFICE, 'دفتر فنی و متره', <div className="theme-adaptive-module w-full min-h-full"><TechnicalOffice /></div>);
      case 'cbs-statements': return guardOperationalModule(ModuleId.CBS_STATEMENTS, 'صورت‌وضعیت‌های CBS', <div className="theme-adaptive-module w-full min-h-full"><CbsStatements /></div>);
      case 'materials': return guardOperationalModule(ModuleId.TECHNICAL_OFFICE, 'مدیریت مصالح کارگاهی', <div className="theme-adaptive-module w-full min-h-full"><Materials /></div>);
      case 'communications':
      case 'communications-secretariat':
      case 'communications-letters':
      case 'communications-meetings':
      case 'communications-chats':
        return guardOperationalModule(
          ModuleId.COMMUNICATIONS,
          'مکاتبات و دبیرخانه پروژه',
          <div className="theme-adaptive-module w-full min-h-full">
            <Communications activeSubTab={activeTab} onSubTabChange={setActiveTab} />
          </div>
        );
      case 'execution': return guardOperationalModule(ModuleId.EXECUTION, 'امور اجرایی و گزارش روزانه', <div className="theme-adaptive-module w-full min-h-full"><Execution /></div>);
      case 'quality-control': return guardOperationalModule(ModuleId.QUALITY_CONTROL, 'کنترل کیفیت (QC)', <div className="theme-adaptive-module w-full min-h-full"><QualityControl /></div>);
      case 'planning': return guardOperationalModule(ModuleId.PLANNING, 'برنامه‌ریزی و کنترل پروژه', <div className="theme-adaptive-module w-full min-h-full"><Planning /></div>);
      case 'hse': return guardOperationalModule(ModuleId.HSE, 'ایمنی، بهداشت و محیط‌زیست (HSE)', <div className="theme-adaptive-module w-full min-h-full"><Hse /></div>);
      case 'dcc-archive': return guardOperationalModule(ModuleId.DCC_ARCHIVE, 'کنترل مدارک مهندسی (DCC)', <div className="theme-adaptive-module w-full min-h-full"><DccArchive /></div>);
      case 'finance-accounting':
      case 'finance-treasury':
      case 'finance-bonds':
      case 'finance-tax':
      case 'finance-ledger':
      case 'finance-costing':
      case 'finance-reports':
        return guardOperationalModule(
          ModuleId.FINANCE_ACCOUNTING,
          'امور مالی و حسابداری',
          <div className="theme-adaptive-module w-full min-h-full">
            <FinanceAccounting activeSubTab={activeTab} onSubTabChange={setActiveTab} />
          </div>
        );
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
    return (
      <MotionConfig reducedMotion="user" transition={SPRING_UNIFIED}>
        <Login onLogin={handleLogin} />
        <AppToaster />
      </MotionConfig>
    );
  }

  if (!areModulesReady) {
    return (
      <MotionConfig reducedMotion="user" transition={SPRING_UNIFIED}>
        <div
          className="relative h-screen w-screen flex flex-col items-center justify-center bg-sidebar text-foreground font-sans p-4 md:p-6 select-none overflow-hidden"
          dir="rtl"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={SPRING_UNIFIED}
            className="relative z-10 w-full max-w-sm bg-card rounded-xl border border-border p-6 md:p-8 flex flex-col items-center text-center gap-4"
          >
            <div className="w-11 h-11 rounded-xl bg-muted border border-border flex items-center justify-center text-foreground">
              <Loader2 size={20} strokeWidth={1.75} className="animate-spin transform-gpu" />
            </div>
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-foreground tracking-tight">
                در حال آماده‌سازی محیط کار...
              </h2>
              <p className="text-xs text-muted-foreground">
                {hydrationStageText}
              </p>
            </div>
            <div className="w-full space-y-1.5 pt-1">
              <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                <motion.div
                  className="h-full bg-primary rounded-full"
                  initial={{ width: '10%' }}
                  animate={{ width: `${Math.max(10, modulesLoadPercent)}%` }}
                  transition={{ duration: 0.22, ease: 'easeOut' }}
                />
              </div>
              <div className="text-[11px] font-mono font-medium text-muted-foreground tabular-nums">
                {modulesLoadPercent.toLocaleString('fa-IR')}٪
              </div>
            </div>
          </motion.div>
        </div>
        <AppToaster />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user" transition={SPRING_UNIFIED}>
      <Router>
        <div
          className="relative flex h-screen supports-[height:100dvh]:h-[100dvh] bg-sidebar text-foreground font-sans overflow-hidden selection:bg-primary selection:text-primary-foreground transition-colors duration-200"
          dir="rtl"
        >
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
            onToggle={() => setIsSidebarOpen((prev) => !prev)}
            onLogout={requestLogout}
            userRole={userRole}
          />
          <div className="relative flex-1 flex flex-col min-w-0 h-full lg:h-[calc(100%-1rem)] lg:my-2 lg:ml-2 lg:rounded-xl lg:border lg:border-border bg-background overflow-hidden">
            <Header
              activeTab={activeTab}
              isSidebarOpen={isSidebarOpen}
              onMenuClick={() => setIsSidebarOpen((prev) => !prev)}
              onTabChange={setActiveTab}
              onOpenNotificationCenter={() => setIsCentralNotificationOpen((prev) => !prev)}
              onLogout={requestLogout}
            />
            <main
              ref={mainScrollRef}
              className="flex-1 overflow-y-auto overflow-x-hidden pb-16 md:pb-24 relative bg-background"
            >
              <div className="p-4 md:p-5 min-h-full">
                <div className="max-w-[1680px] mx-auto min-h-full">
                  <ErrorBoundary>
                    <Suspense fallback={<ModuleLoadingFallback />}>
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.div
                          key={activeTab}
                          variants={TAB_CONTENT_VARIANTS}
                          initial="hidden"
                          animate="visible"
                          exit="exit"
                          className="min-h-full"
                        >
                          {renderContent()}
                        </motion.div>
                      </AnimatePresence>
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
        <AnimatePresence>
          {showLogoutConfirm && (
            <motion.div
              role="dialog"
              aria-modal="true"
              data-modal="true"
              variants={MODAL_OVERLAY_VARIANTS}
              initial="hidden"
              animate="visible"
              exit="exit"
              onClick={() => {
                if (!isLoggingOut) setShowLogoutConfirm(false);
              }}
              className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]"
              dir="rtl"
            >
              <motion.div
                variants={MODAL_CONTENT_VARIANTS}
                initial="hidden"
                animate="visible"
                exit="exit"
                onClick={(e) => e.stopPropagation()}
                className="relative w-full max-w-sm bg-card text-card-foreground rounded-xl shadow-lg border border-border p-5 md:p-6"
              >
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-destructive/10 text-destructive flex items-center justify-center border border-destructive/20 shrink-0">
                      <LogOut size={17} strokeWidth={1.75} />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-foreground tracking-tight">
                        خروج از حساب کاربری
                      </h3>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        تأیید پایان نشست کاربری فعلی
                      </p>
                    </div>
                  </div>
                  {!isLoggingOut && (
                    <button
                      type="button"
                      onClick={() => setShowLogoutConfirm(false)}
                      className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                    >
                      <X size={15} strokeWidth={1.75} />
                    </button>
                  )}
                </div>

                <p className="text-xs sm:text-[13px] text-muted-foreground leading-relaxed mb-5">
                  آیا مطمئن هستید که می‌خواهید از حساب کاربری خود خارج شوید؟ کلیه تغییرات ثبت‌شده پیش از خروج به صورت خودکار ذخیره می‌شوند.
                </p>

                <div className="flex items-center gap-2.5">
                  <Button
                    variant="outline"
                    disabled={isLoggingOut}
                    onClick={() => setShowLogoutConfirm(false)}
                    className="flex-1"
                  >
                    انصراف
                  </Button>
                  <Button
                    variant="destructive"
                    isLoading={isLoggingOut}
                    loadingText="در حال خروج..."
                    leftIcon={<LogOut size={14} strokeWidth={1.75} />}
                    onClick={() => handleLogout(false)}
                    className="flex-1"
                  >
                    بله، خروج
                  </Button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
        <AppToaster />
      </Router>
    </MotionConfig>
  );
}
