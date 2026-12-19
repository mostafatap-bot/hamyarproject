import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  LayoutDashboard,
  Briefcase,
  Calculator,
  CalendarClock,
  HardHat,
  ClipboardCheck,
  ShieldAlert,
  Mail,
  FolderArchive,
  Search,
  ChevronDown,
  ChevronUp,
  Layers,
} from 'lucide-react';
import {
  getMacOSPreferences,
  MacOSSystemPreferences,
  subscribeActiveModalOpen,
} from '../src/utils/theme';
import { SystemAdminService } from '../services/systemAdminService';
import { NotificationService } from '../services/notificationService';
import { preloadAppModuleByTab } from '../src/utils/appModuleLoader';
import { SPRING_SNAPPY } from './ui/MotionPrimitives';

interface MacOSDockProps {
  activeTab: string;
  onTabChange: (tabId: string) => void;
  onOpenSpotlight?: () => void;
}

interface DockItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  matchTabs: string[];
}

const DOCK_ITEMS: DockItem[] = [
  {
    id: 'dashboard',
    label: 'میز کار (داشبورد)',
    icon: <LayoutDashboard size={18} strokeWidth={1.5} />,
    matchTabs: ['dashboard'],
  },
  {
    id: 'projects',
    label: 'مدیریت قراردادها',
    icon: <Briefcase size={18} strokeWidth={1.5} />,
    matchTabs: ['projects', 'project-definition'],
  },
  {
    id: 'technical-office',
    label: 'دفتر فنی و متره',
    icon: <Calculator size={18} strokeWidth={1.5} />,
    matchTabs: ['technical-office', 'cbs-statements', 'cbs-management', 'cbs-contracts'],
  },
  {
    id: 'planning',
    label: 'برنامه‌ریزی و کنترل پروژه',
    icon: <CalendarClock size={18} strokeWidth={1.5} />,
    matchTabs: ['planning'],
  },
  {
    id: 'execution',
    label: 'اجرا و گزارش روزانه',
    icon: <HardHat size={18} strokeWidth={1.5} />,
    matchTabs: ['execution'],
  },
  {
    id: 'quality-control',
    label: 'کنترل کیفیت (QC)',
    icon: <ClipboardCheck size={18} strokeWidth={1.5} />,
    matchTabs: ['quality-control'],
  },
  {
    id: 'hse',
    label: 'ایمنی و بهداشت (HSE)',
    icon: <ShieldAlert size={18} strokeWidth={1.5} />,
    matchTabs: ['hse'],
  },
  {
    id: 'communications-letters',
    label: 'مکاتبات و دبیرخانه',
    icon: <Mail size={18} strokeWidth={1.5} />,
    matchTabs: [
      'communications',
      'communications-secretariat',
      'communications-letters',
      'communications-meetings',
      'communications-chats',
    ],
  },
  {
    id: 'dcc-archive',
    label: 'آرشیو فنی (DCC)',
    icon: <FolderArchive size={18} strokeWidth={1.5} />,
    matchTabs: ['dcc-archive'],
  },
];

export default function MacOSDock({ activeTab, onTabChange, onOpenSpotlight }: MacOSDockProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<MacOSSystemPreferences>(() => getMacOSPreferences());
  const [isMinimized, setIsMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('hamyar_macos_dock_minimized') === 'true';
    } catch {
      return false;
    }
  });
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [permTick, setPermTick] = useState(0);

  useEffect(() => {
    const handlePrefsChange = (e: any) => {
      if (e?.detail) {
        setPrefs(e.detail);
      } else {
        setPrefs(getMacOSPreferences());
      }
    };
    const handlePermChange = () => setPermTick((t) => t + 1);
    const handleDockMinimizedSync = (e: any) => {
      const minimized = typeof e?.detail === 'boolean'
        ? e.detail
        : localStorage.getItem('hamyar_macos_dock_minimized') === 'true';
      setIsMinimized(minimized);
    };
    window.addEventListener('hamyar_macos_prefs_changed', handlePrefsChange);
    window.addEventListener('hamyar_dock_minimized_changed', handleDockMinimizedSync);
    window.addEventListener('user-changed', handlePermChange);
    window.addEventListener('users-updated', handlePermChange);
    window.addEventListener('notification-updated', handlePermChange);
    window.addEventListener('hamyar_notification_sync', handlePermChange);
    window.addEventListener('storage', handlePrefsChange);
    return () => {
      window.removeEventListener('hamyar_macos_prefs_changed', handlePrefsChange);
      window.removeEventListener('hamyar_dock_minimized_changed', handleDockMinimizedSync);
      window.removeEventListener('user-changed', handlePermChange);
      window.removeEventListener('users-updated', handlePermChange);
      window.removeEventListener('notification-updated', handlePermChange);
      window.removeEventListener('hamyar_notification_sync', handlePermChange);
      window.removeEventListener('storage', handlePrefsChange);
    };
  }, []);

  const { visibleDockItems, dockUnreadCounts } = React.useMemo(() => {
    const cur = SystemAdminService.getCurrentUser();
    const items =
      !cur || cur.role === 'SYSTEM_ADMIN'
        ? DOCK_ITEMS
        : DOCK_ITEMS.filter((item) => SystemAdminService.checkPermission(cur.id, item.id, 'view'));
    const rawCounts = cur
      ? NotificationService.getUnreadCountsPerModule(cur.id, cur.orgId, cur.role)
      : {};
    return { visibleDockItems: items, dockUnreadCounts: rawCounts };
  }, [permTick, activeTab]);

  useEffect(() => {
    try {
      localStorage.setItem('hamyar_macos_dock_minimized', String(isMinimized));
    } catch {}
  }, [isMinimized]);

  useEffect(() => {
    return subscribeActiveModalOpen(setIsModalOpen);
  }, []);

  if (isModalOpen || !prefs.showDock) return null;

  return (
    <AnimatePresence mode="wait">
      {isMinimized ? (
        <motion.div
          key="dock-minimized"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 10 }}
          transition={{ duration: 0.16 }}
          className="fixed bottom-3 left-1/2 -translate-x-1/2 z-40 hidden md:flex items-center no-print"
        >
          <motion.button
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => setIsMinimized(false)}
            className={`group flex items-center gap-2 px-3.5 py-1.5 rounded-xl border border-zinc-200/80 dark:border-white/[0.08] shadow-lg dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08)] text-[11px] font-medium text-zinc-700 dark:text-zinc-200 cursor-pointer transition-colors hover:border-zinc-300 dark:hover:border-white/15 ${
              prefs.translucentBackgrounds
                ? 'bg-white/80 dark:bg-zinc-900/70 backdrop-blur-2xl'
                : 'bg-white dark:bg-zinc-900'
            }`}
            title="نمایش نوار دسترسی سریع"
          >
            <Layers size={13} strokeWidth={1.5} className="text-indigo-600 dark:text-indigo-400" />
            <span>دسترسی سریع</span>
            <ChevronUp size={13} strokeWidth={1.5} className="text-zinc-400 group-hover:-translate-y-0.5 transition-transform" />
          </motion.button>
        </motion.div>
      ) : (
        <motion.div
          key="dock-expanded"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.18 }}
          className="fixed bottom-3 left-1/2 -translate-x-1/2 z-40 hidden md:flex items-center no-print select-none"
          dir="rtl"
        >
          <div
            className={`flex items-center gap-1 px-2 py-1.5 rounded-xl border border-zinc-200/80 dark:border-white/[0.08] shadow-xl dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08)] ${
              prefs.translucentBackgrounds
                ? 'bg-white/80 dark:bg-zinc-900/70 backdrop-blur-2xl'
                : 'bg-white dark:bg-zinc-900'
            }`}
          >
            {visibleDockItems.map((item) => {
              const isActive = item.matchTabs.includes(activeTab);
              const isHovered = hoveredId === item.id;
              const itemUnread = item.matchTabs.reduce(
                (sum, tabKey) => sum + (dockUnreadCounts[tabKey] || 0),
                0
              );

              return (
                <div
                  key={item.id}
                  className="relative flex flex-col items-center"
                  onMouseEnter={() => {
                    setHoveredId(item.id);
                    preloadAppModuleByTab(item.id);
                  }}
                  onFocus={() => preloadAppModuleByTab(item.id)}
                  onMouseLeave={() => setHoveredId(null)}
                >
                  <AnimatePresence>
                    {isHovered && (
                      <motion.div
                        initial={{ opacity: 0, y: 4, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 3, scale: 0.96 }}
                        transition={{ duration: 0.12 }}
                        className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-[11px] font-medium shadow-md"
                      >
                        {item.label}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <motion.button
                    whileHover={prefs.reduceMotion ? undefined : { y: -2 }}
                    whileTap={{ scale: 0.97 }}
                    transition={SPRING_SNAPPY}
                    onClick={() => onTabChange(item.id)}
                    className={`relative w-10 h-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                      isActive
                        ? 'text-zinc-900 dark:text-zinc-50'
                        : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100/80 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.06]'
                    }`}
                    aria-label={item.label}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="dock-active-pill"
                        transition={SPRING_SNAPPY}
                        className="absolute inset-0 rounded-lg bg-zinc-900/[0.08] dark:bg-white/[0.1] border border-zinc-300/80 dark:border-white/[0.14]"
                      />
                    )}
                    <span className="relative z-10">{item.icon}</span>
                    {itemUnread > 0 && (
                      <span className="absolute -top-1 -right-1 z-20 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white text-[9px] font-mono tabular-nums font-semibold flex items-center justify-center border border-white dark:border-zinc-950">
                        {itemUnread}
                      </span>
                    )}
                  </motion.button>
                </div>
              );
            })}

            <div className="w-[1px] h-6 bg-zinc-200/80 dark:bg-white/[0.08] mx-1" />

            {onOpenSpotlight && (
              <div
                className="relative flex flex-col items-center"
                onMouseEnter={() => setHoveredId('spotlight')}
                onMouseLeave={() => setHoveredId(null)}
              >
                <AnimatePresence>
                  {hoveredId === 'spotlight' && (
                    <motion.div
                      initial={{ opacity: 0, y: 4, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 3, scale: 0.96 }}
                      transition={{ duration: 0.12 }}
                      className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-[11px] font-medium shadow-md"
                    >
                      جستجوی سریع (⌘K)
                    </motion.div>
                  )}
                </AnimatePresence>
                <motion.button
                  whileHover={prefs.reduceMotion ? undefined : { y: -2 }}
                  whileTap={{ scale: 0.97 }}
                  onClick={onOpenSpotlight}
                  className="w-10 h-10 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100/80 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer"
                  title="جستجوی سریع (⌘K)"
                >
                  <Search size={17} strokeWidth={1.5} />
                </motion.button>
              </div>
            )}

            <div
              className="relative flex flex-col items-center"
              onMouseEnter={() => setHoveredId('minimize')}
              onMouseLeave={() => setHoveredId(null)}
            >
              <AnimatePresence>
                {hoveredId === 'minimize' && (
                  <motion.div
                    initial={{ opacity: 0, y: 4, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 3, scale: 0.96 }}
                    transition={{ duration: 0.12 }}
                    className="pointer-events-none absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-[11px] font-medium shadow-md"
                  >
                    مخفی کردن نوار سریع
                  </motion.div>
                )}
              </AnimatePresence>
              <button
                onClick={() => setIsMinimized(true)}
                className="w-8 h-10 rounded-lg hover:bg-zinc-100/80 dark:hover:bg-white/[0.06] text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 flex items-center justify-center transition-colors cursor-pointer"
                title="کوچک کردن نوار سریع"
              >
                <ChevronDown size={15} strokeWidth={1.5} />
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
