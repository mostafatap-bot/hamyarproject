import React, { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { AnimatePresence, motion } from 'framer-motion';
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
  Search,
  Plus,
  FolderKanban,
  ArrowUpLeft,
} from 'lucide-react';
import { SystemAdminService } from '../services/systemAdminService';
import { NotificationService } from '../services/notificationService';
import { preloadAppModuleByTab } from '../src/utils/appModuleLoader';
import {
  Button,
  FormField,
  Input,
  MotionModal,
  MotionFormContainer,
  appToast,
} from './ui';

interface SidebarProps {
  activeTab: string;
  onTabChange: (id: string) => void;
  isOpen: boolean;
  onClose: () => void;
  onToggle?: () => void;
  onLogout: () => void;
  userRole?: string;
}

export default function Sidebar({
  activeTab,
  onTabChange,
  isOpen,
  onClose,
  onToggle,
  onLogout,
  userRole,
}: SidebarProps) {
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({
    projects: true,
    'finance-accounting': false,
    hr: false,
    admin: false,
    'org-admin': false,
    communications: false,
  });
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [dismissedProjectCard, setDismissedProjectCard] = useState(false);
  const [activeProjectSummary, setActiveProjectSummary] = useState<{
    title: string;
    code?: string;
  }>({ title: 'پروژه فعال' });

  const passwordForm = useForm<{
    oldPassword: string;
    newPassword: string;
    confirmPassword: string;
  }>({
    defaultValues: {
      oldPassword: '',
      newPassword: '',
      confirmPassword: '',
    },
    mode: 'onSubmit',
  });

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
    const loadActiveProject = () => {
      try {
        const selectedId = localStorage.getItem('hamyar_selected_project_id') || '';
        const raw = localStorage.getItem('hamyar_projects');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const exact = selectedId
              ? parsed.find((p: any) => String(p.id) === String(selectedId))
              : undefined;
            const preferredFallback =
              parsed.find(
                (p: any) =>
                  p.status !== 'ARCHIVED' &&
                  p.approvalStatus !== 'PENDING_APPROVAL' &&
                  p.approvalStatus !== 'REJECTED'
              ) ||
              parsed.find(
                (p: any) =>
                  p.approvalStatus !== 'PENDING_APPROVAL' && p.approvalStatus !== 'REJECTED'
              ) ||
              parsed[0];
            const match = exact || preferredFallback;
            if (match) {
              const suffix =
                match.approvalStatus === 'PENDING_APPROVAL'
                  ? ' (در انتظار تأیید)'
                  : match.status === 'ARCHIVED'
                    ? ' (بایگانی)'
                    : '';
              setActiveProjectSummary({
                title: `${match.title || match.name || 'پروژه فعال'}${suffix}`,
                code: match.contractNumber || match.code || '',
              });
              return;
            }
          }
        }
        const projects = SystemAdminService.getProjects();
        const match =
          projects.find((p) => String(p.id) === String(selectedId)) || projects[0];
        if (match) {
          setActiveProjectSummary({
            title: match.name || (match as any).title || 'پروژه فعال',
            code: (match as any).code || '',
          });
        }
      } catch {}
    };

    loadActiveProject();
    window.addEventListener('project-changed', loadActiveProject);
    window.addEventListener('projects-updated', loadActiveProject);
    window.addEventListener('storage', loadActiveProject);

    const handleOpenPasswordModal = () => {
      setPasswordError('');
      passwordForm.reset();
      setIsPasswordModalOpen(true);
    };
    window.addEventListener('open-change-password-modal', handleOpenPasswordModal);

    return () => {
      window.removeEventListener('project-changed', loadActiveProject);
      window.removeEventListener('projects-updated', loadActiveProject);
      window.removeEventListener('storage', loadActiveProject);
      window.removeEventListener('open-change-password-modal', handleOpenPasswordModal);
    };
  }, []);

  useEffect(() => {
    refreshUnreadCounts();

    const handleSync = () => {
      setTimeout(() => {
        refreshUnreadCounts();
      }, 0);
    };
    window.addEventListener('notification-updated', handleSync);
    window.addEventListener('hamyar_notification_sync', handleSync);
    window.addEventListener('storage', handleSync);

    return () => {
      window.removeEventListener('notification-updated', handleSync);
      window.removeEventListener('hamyar_notification_sync', handleSync);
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
        'finance-accounting',
        'finance-treasury',
        'finance-bonds',
        'finance-tax',
        'finance-ledger',
        'finance-costing',
        'finance-reports',
      ].includes(activeTab)
    ) {
      setExpandedItems((prev) =>
        prev['finance-accounting'] ? prev : { ...prev, 'finance-accounting': true }
      );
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

  const toggleExpand = (id: string) => {
    if (!isOpen && onToggle) {
      onToggle();
      setExpandedItems((prev) => ({ ...prev, [id]: true }));
      return;
    }
    setExpandedItems((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleChangePassword = async (values: {
    oldPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) => {
    const username =
      sessionStorage.getItem('current_username') || localStorage.getItem('current_username');
    setPasswordError('');
    if (!username) return;

    setIsChangingPassword(true);
    try {
      await SystemAdminService.changePassword(
        username,
        values.oldPassword,
        values.newPassword
      );
      appToast.success('رمز عبور حساب کاربری با موفقیت بروزرسانی شد.');
      setIsPasswordModalOpen(false);
      passwordForm.reset();
    } catch (e: any) {
      const msg = e?.message || 'خطا در تغییر رمز عبور.';
      setPasswordError(msg);
      appToast.error(msg);
    } finally {
      setIsChangingPassword(false);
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
      { id: 'system-audit', label: 'لاگ و رهگیری تغییرات', icon: <Activity size={16} /> },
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
      {/* Mobile Backdrop */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 bg-black/45 z-40 lg:hidden backdrop-blur-[1px]"
            onClick={onClose}
          />
        )}
      </AnimatePresence>

      {/* Inset Sidebar Rail (Efferd app-shell-3) */}
      <aside
        className={`fixed inset-y-0 right-0 z-50 lg:z-auto max-w-[85vw] sm:max-w-none bg-sidebar text-sidebar-foreground flex flex-col transition-all duration-200 ease-out lg:static select-none shrink-0
        ${
          isOpen
            ? 'w-64 translate-x-0 border-l border-sidebar-border lg:border-l-0 lg:w-64 shadow-xl lg:shadow-none'
            : 'w-64 translate-x-full lg:translate-x-0 lg:w-14'
        }
      `}
      >
        {/* Top Brand Row (h-14 matching header height) */}
        <div
          className={`h-14 flex items-center shrink-0 transition-all ${
            isOpen ? 'px-3.5 justify-between' : 'lg:px-0 lg:justify-center px-3.5 justify-between'
          }`}
        >
          <button
            type="button"
            onClick={() => handleTabSelect('dashboard')}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer group"
            title="سامانه جامع همیار"
          >
            <div className="size-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm shrink-0">
              H
            </div>
            <div className={`text-right min-w-0 ${!isOpen ? 'lg:hidden' : ''}`}>
              <span className="text-sm font-semibold text-sidebar-foreground tracking-tight block leading-tight truncate">
                همیار پروژه
              </span>
              <span className="text-[10px] font-mono text-muted-foreground block leading-tight" dir="ltr">
                v0.0.1
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="lg:hidden h-7 w-7 text-muted-foreground hover:text-foreground hover:bg-sidebar-accent transition-colors rounded-md flex items-center justify-center cursor-pointer"
            title="بستن منو"
            aria-label="بستن منو"
          >
            <X size={15} />
          </button>
        </div>

        {/* Quick Create + Search Row (Efferd app-sidebar-3) */}
        <div
          className={`pb-2 shrink-0 ${
            isOpen
              ? 'px-3 flex items-center gap-1.5'
              : 'lg:px-2 lg:flex lg:flex-col lg:items-center lg:gap-1.5 px-3 flex items-center gap-1.5'
          }`}
        >
          <button
            type="button"
            onClick={() => handleTabSelect('projects')}
            onMouseEnter={() => preloadAppModuleByTab('projects')}
            onFocus={() => preloadAppModuleByTab('projects')}
            title="مدیریت و ثبت پروژه"
            className={`h-8 rounded-lg bg-primary text-primary-foreground hover:opacity-90 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              isOpen ? 'flex-1 px-2.5' : 'lg:w-8 lg:px-0 flex-1 px-2.5'
            }`}
          >
            <Plus size={14} className="shrink-0" />
            <span className={!isOpen ? 'lg:hidden truncate' : 'truncate'}>پروژه جدید</span>
          </button>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('open-macos-spotlight'))}
            title="جستجوی سریع (⌘K)"
            aria-label="جستجوی سریع"
            className="size-8 rounded-lg border border-sidebar-border bg-background hover:bg-sidebar-accent text-muted-foreground hover:text-foreground inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <Search size={14} />
          </button>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 px-2 py-1.5 space-y-0.5 overflow-y-auto custom-scrollbar">
          {isOpen && (
            <div className="px-2 pb-1 pt-1 text-[10.5px] font-medium text-muted-foreground">
              ناوبری سامانه
            </div>
          )}

          {items.map((item) => {
            const hasChildren = item.children && item.children.length > 0;
            const isExpanded = expandedItems[item.id];
            const isDirectActive = !hasChildren && activeTab === item.id;
            const hasActiveChild = Boolean(
              item.children?.some((child) => child.id === activeTab)
            );
            const itemUnread =
              (unreadCounts[item.id] || 0) +
              (item.children?.reduce(
                (sum, c) => sum + (unreadCounts[c.id] || 0),
                0
              ) || 0);

            return (
              <div key={item.id} className="space-y-0.5">
                <button
                  type="button"
                  title={item.label}
                  onMouseEnter={() => {
                    const targetId = hasChildren ? item.children?.[0]?.id || item.id : item.id;
                    preloadAppModuleByTab(targetId);
                  }}
                  onFocus={() => {
                    const targetId = hasChildren ? item.children?.[0]?.id || item.id : item.id;
                    preloadAppModuleByTab(targetId);
                  }}
                  onClick={() => {
                    if (hasChildren) {
                      toggleExpand(item.id);
                    } else {
                      handleTabSelect(item.id);
                    }
                  }}
                  className={`relative w-full h-8 flex items-center rounded-md transition-colors duration-150 group cursor-pointer ${
                    isOpen
                      ? 'justify-between px-2'
                      : 'lg:justify-center lg:px-0 justify-between px-2'
                  } ${
                    isDirectActive
                      ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
                      : hasActiveChild
                        ? 'text-foreground font-medium hover:bg-sidebar-accent/70'
                        : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground font-normal'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`flex items-center justify-center shrink-0 transition-colors ${
                        isDirectActive || hasActiveChild
                          ? 'text-foreground'
                          : 'text-muted-foreground group-hover:text-foreground'
                      }`}
                    >
                      {item.icon}
                    </span>
                    <span className={`text-xs truncate ${!isOpen ? 'lg:hidden' : ''}`}>
                      {item.label}
                    </span>
                  </div>

                  <div
                    className={`flex items-center gap-1 shrink-0 ${
                      !isOpen ? 'lg:hidden' : ''
                    }`}
                  >
                    {itemUnread > 0 && (
                      <span className="min-w-[18px] h-[18px] px-1 text-[10px] font-mono font-medium rounded-md bg-destructive text-destructive-foreground flex items-center justify-center tabular-nums">
                        {itemUnread}
                      </span>
                    )}
                    {hasChildren && (
                      <span className="text-muted-foreground">
                        {isExpanded ? <ChevronDown size={13} /> : <ChevronLeft size={13} />}
                      </span>
                    )}
                  </div>

                  {!isOpen && itemUnread > 0 && (
                    <span className="hidden lg:block absolute top-1 left-1 size-1.5 rounded-full bg-destructive" />
                  )}
                </button>

                <AnimatePresence initial={false}>
                  {hasChildren && isExpanded && isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="mr-3.5 pr-2 border-r border-sidebar-border space-y-0.5 py-0.5">
                        {item.children?.map((child) => {
                          const childActive = activeTab === child.id;
                          const childUnread = unreadCounts[child.id] || 0;
                          return (
                            <button
                              key={child.id}
                              type="button"
                              onMouseEnter={() => preloadAppModuleByTab(child.id)}
                              onFocus={() => preloadAppModuleByTab(child.id)}
                              onClick={() => handleTabSelect(child.id)}
                              className={`w-full h-7 flex items-center justify-between px-2 rounded-md text-xs transition-colors duration-150 cursor-pointer ${
                                childActive
                                  ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
                                  : 'text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground font-normal'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`shrink-0 ${
                                    childActive ? 'text-foreground' : 'text-muted-foreground'
                                  }`}
                                >
                                  {child.icon}
                                </span>
                                <span className="truncate">{child.label}</span>
                              </div>
                              {childUnread > 0 && (
                                <span className="min-w-[16px] h-4 px-1 text-[10px] font-mono rounded bg-destructive/15 text-destructive flex items-center justify-center tabular-nums">
                                  {childUnread}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </nav>

        {/* Active Project Card (Efferd LatestChange pattern) */}
        {isOpen && !dismissedProjectCard && (
          <div className="px-2.5 pb-2 shrink-0">
            <div className="rounded-lg border border-sidebar-border bg-card p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                  <FolderKanban size={13} className="text-foreground shrink-0" />
                  پروژه فعال جاری
                </span>
                <button
                  type="button"
                  onClick={() => setDismissedProjectCard(true)}
                  className="text-muted-foreground hover:text-foreground rounded p-0.5 cursor-pointer"
                  aria-label="بستن کارت پروژه فعال"
                >
                  <X size={12} />
                </button>
              </div>
              <p className="text-xs font-medium text-foreground leading-snug line-clamp-2">
                {activeProjectSummary.title}
              </p>
              <button
                type="button"
                onMouseEnter={() => preloadAppModuleByTab('projects')}
                onFocus={() => preloadAppModuleByTab('projects')}
                onClick={() => handleTabSelect('projects')}
                className="w-full h-7 rounded-md border border-border bg-background hover:bg-muted text-[11px] font-medium text-foreground inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
              >
                <span>مدیریت پیمان‌ها</span>
                <ArrowUpLeft size={12} />
              </button>
            </div>
          </div>
        )}

        {/* Compact Sidebar Footer Links */}
        <div className="p-2 border-t border-sidebar-border space-y-0.5 shrink-0">
          <button
            type="button"
            title="تغییر رمز عبور"
            onClick={() => setIsPasswordModalOpen(true)}
            className={`w-full h-8 flex items-center rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-sidebar-accent transition-colors cursor-pointer ${
              isOpen ? 'px-2 gap-2' : 'lg:justify-center lg:px-0 px-2 gap-2'
            }`}
          >
            <Lock size={14} className="shrink-0" />
            <span className={!isOpen ? 'lg:hidden truncate' : 'truncate'}>تغییر رمز عبور</span>
          </button>

          <button
            type="button"
            title="درباره نرم‌افزار"
            onClick={() => setIsAboutModalOpen(true)}
            className={`w-full h-8 flex items-center rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-sidebar-accent transition-colors cursor-pointer ${
              isOpen ? 'px-2 justify-between' : 'lg:justify-center lg:px-0 px-2 justify-between'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Info size={14} className="shrink-0" />
              <span className={!isOpen ? 'lg:hidden truncate' : 'truncate'}>درباره سامانه</span>
            </span>
            <span
              className={`text-[10px] font-mono text-muted-foreground ${
                !isOpen ? 'lg:hidden' : ''
              }`}
              dir="ltr"
            >
              v0.0.1
            </span>
          </button>

          <button
            type="button"
            title="خروج از حساب کاربری"
            onClick={onLogout}
            className={`w-full h-8 flex items-center rounded-md text-xs text-destructive hover:bg-destructive/10 transition-colors cursor-pointer ${
              isOpen ? 'px-2 gap-2' : 'lg:justify-center lg:px-0 px-2 gap-2'
            }`}
          >
            <LogOut size={14} className="shrink-0" />
            <span className={!isOpen ? 'lg:hidden truncate' : 'truncate'}>خروج از حساب</span>
          </button>
        </div>
      </aside>

      {/* Change Password Modal */}
      <MotionModal
        isOpen={isPasswordModalOpen}
        onClose={() => {
          if (isChangingPassword) return;
          setIsPasswordModalOpen(false);
          setPasswordError('');
          passwordForm.reset();
        }}
        overlayClassName="z-[100]"
        maxWidthClass="max-w-md"
        className="p-6"
      >
        <div className="flex justify-between items-center mb-4 pb-3 border-b border-border">
          <h3 className="text-sm font-semibold text-foreground">تغییر رمز عبور حساب</h3>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              setIsPasswordModalOpen(false);
              setPasswordError('');
              passwordForm.reset();
            }}
            disabled={isChangingPassword}
            title="بستن"
          >
            <X size={15} />
          </Button>
        </div>
        <MotionFormContainer>
          <form
            noValidate
            onSubmit={passwordForm.handleSubmit(handleChangePassword)}
            className="space-y-4"
          >
            {passwordError && (
              <div className="bg-destructive/10 text-destructive p-3 rounded-lg text-xs font-medium border border-destructive/20">
                {passwordError}
              </div>
            )}

            <FormField
              label="رمز عبور فعلی"
              htmlFor="sidebar-old-password"
              required
              error={passwordForm.formState.errors.oldPassword?.message}
            >
              <Input
                id="sidebar-old-password"
                type="password"
                autoComplete="current-password"
                placeholder="رمز عبور فعلی خود را وارد نمایید"
                hasError={Boolean(passwordForm.formState.errors.oldPassword)}
                startIcon={<Lock size={14} />}
                {...passwordForm.register('oldPassword', {
                  required: 'وارد کردن رمز عبور فعلی الزامی است.',
                })}
              />
            </FormField>

            <FormField
              label="رمز عبور جدید"
              htmlFor="sidebar-new-password"
              required
              hint="حداقل ۶ کاراکتر شامل حروف یا اعداد"
              error={passwordForm.formState.errors.newPassword?.message}
            >
              <Input
                id="sidebar-new-password"
                type="password"
                autoComplete="new-password"
                placeholder="حداقل ۶ کاراکتر وارد نمایید"
                hasError={Boolean(passwordForm.formState.errors.newPassword)}
                startIcon={<Lock size={14} />}
                {...passwordForm.register('newPassword', {
                  required: 'وارد کردن رمز عبور جدید الزامی است.',
                  minLength: {
                    value: 6,
                    message: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.',
                  },
                })}
              />
            </FormField>

            <FormField
              label="تکرار رمز عبور جدید"
              htmlFor="sidebar-confirm-password"
              required
              error={passwordForm.formState.errors.confirmPassword?.message}
            >
              <Input
                id="sidebar-confirm-password"
                type="password"
                autoComplete="new-password"
                placeholder="رمز عبور جدید را مجدداً وارد نمایید"
                hasError={Boolean(passwordForm.formState.errors.confirmPassword)}
                startIcon={<Lock size={14} />}
                {...passwordForm.register('confirmPassword', {
                  required: 'تکرار رمز عبور جدید الزامی است.',
                  validate: (val) =>
                    val === passwordForm.getValues('newPassword') ||
                    'تکرار رمز عبور با رمز جدید مطابقت ندارد.',
                })}
              />
            </FormField>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setIsPasswordModalOpen(false);
                  setPasswordError('');
                  passwordForm.reset();
                }}
                disabled={isChangingPassword}
              >
                انصراف
              </Button>
              <Button
                type="submit"
                variant="primary"
                isLoading={isChangingPassword}
                loadingText="در حال بروزرسانی..."
              >
                بروزرسانی رمز عبور
              </Button>
            </div>
          </form>
        </MotionFormContainer>
      </MotionModal>

      {/* About Us Modal */}
      <MotionModal
        isOpen={isAboutModalOpen}
        onClose={() => setIsAboutModalOpen(false)}
        overlayClassName="z-[110]"
        maxWidthClass="max-w-lg"
        className="p-6 space-y-4 text-foreground"
      >
        <div className="flex justify-between items-center pb-3.5 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary text-primary-foreground flex items-center justify-center font-bold text-base">
              H
            </div>
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                درباره سامانه جامع مدیریت و کنترل پروژه همیار
              </h3>
              <span className="text-xs font-normal text-muted-foreground block mt-0.5">
                نسخه <span className="font-mono" dir="ltr">v0.0.1</span>
              </span>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => setIsAboutModalOpen(false)}
            title="بستن"
          >
            <X size={15} />
          </Button>
        </div>

        <div className="bg-muted/40 p-4 rounded-xl border border-border text-xs leading-relaxed space-y-2">
          <p className="font-semibold text-foreground flex items-center gap-1.5">
            <Building2 size={14} className="text-foreground" />
            معرفی سامانه:
          </p>
          <p className="text-justify text-muted-foreground leading-relaxed">
            سامانه جامع همیار، راهکار مدرن، استاندارد و یکپارچه برای برنامه‌ریزی و کنترل پروژه، مدیریت پیمان‌ها و قراردادها، محاسبات دفتر فنی، رسیدگی به صورت‌وضعیت‌ها و تعدیل، مکاتبات رسمی، آرشیو فنی و مهندسی (DCC)، کنترل کیفیت کارگاهی (QC) و پایش جامع ایمنی، بهداشت و محیط‌زیست (HSE) ویژه کارفرمایان، مهندسین مشاور و پیمانکاران اجرایی می‌باشد.
          </p>
        </div>

        <div className="bg-muted/40 p-4 rounded-xl border border-border space-y-2.5 text-xs">
          <div className="flex items-center gap-2 text-foreground font-semibold mb-1">
            <Code size={14} className="text-foreground" />
            <span>مشخصات طراح و توسعه‌دهنده و راه‌های ارتباطی:</span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 p-2.5 bg-card rounded-lg border border-border">
            <span className="font-medium text-muted-foreground">نام توسعه‌دهنده:</span>
            <div className="text-right sm:text-left">
              <div className="font-semibold text-foreground">مصطفی نصراله نژادقمی</div>
              <div className="text-[11px] text-muted-foreground mt-0.5">
                کارشناس ارشد عمران-مهندسی و مدیریت ساخت
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between p-2.5 bg-card rounded-lg border border-border">
            <span className="font-medium text-muted-foreground flex items-center gap-1.5">
              <Mail size={14} className="text-foreground" /> پست الکترونیکی:
            </span>
            <a
              href="mailto:mostafa.nasrollahnejad@gmail.com"
              className="font-mono font-medium text-foreground hover:underline text-xs"
              dir="ltr"
            >
              mostafa.nasrollahnejad@gmail.com
            </a>
          </div>

          <div className="flex items-center justify-between p-2.5 bg-card rounded-lg border border-border">
            <span className="font-medium text-muted-foreground flex items-center gap-1.5">
              <Phone size={14} className="text-foreground" /> شماره تماس و پشتیبانی:
            </span>
            <a
              href="tel:09118922979"
              className="font-mono font-medium text-foreground hover:underline text-xs tracking-wider"
              dir="ltr"
            >
              09118922979
            </a>
          </div>
        </div>

        <Button
          type="button"
          variant="primary"
          fullWidth
          onClick={() => setIsAboutModalOpen(false)}
        >
          بستن پنجره
        </Button>
      </MotionModal>
    </>
  );
}
