import React, { useState, useEffect } from 'react';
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

interface MacOSDockProps {
  activeTab: string;
  onTabChange: (tabId: string) => void;
  onOpenSpotlight?: () => void;
}

interface DockItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  gradient: string;
  matchTabs: string[];
}

const DOCK_ITEMS: DockItem[] = [
  {
    id: 'dashboard',
    label: 'میز کار (داشبورد)',
    icon: <LayoutDashboard size={20} strokeWidth={2.2} />,
    gradient: 'from-sky-400 via-blue-500 to-indigo-600',
    matchTabs: ['dashboard'],
  },
  {
    id: 'projects',
    label: 'مدیریت قراردادها',
    icon: <Briefcase size={20} strokeWidth={2.2} />,
    gradient: 'from-amber-400 via-amber-500 to-orange-600',
    matchTabs: ['projects', 'project-definition'],
  },
  {
    id: 'technical-office',
    label: 'دفتر فنی و متره',
    icon: <Calculator size={20} strokeWidth={2.2} />,
    gradient: 'from-emerald-400 via-emerald-500 to-teal-600',
    matchTabs: ['technical-office', 'cbs-statements', 'cbs-management', 'cbs-contracts'],
  },
  {
    id: 'planning',
    label: 'برنامه‌ریزی و کنترل پروژه',
    icon: <CalendarClock size={20} strokeWidth={2.2} />,
    gradient: 'from-violet-400 via-purple-500 to-indigo-600',
    matchTabs: ['planning'],
  },
  {
    id: 'execution',
    label: 'اجرا و گزارش روزانه',
    icon: <HardHat size={20} strokeWidth={2.2} />,
    gradient: 'from-orange-400 via-amber-500 to-red-500',
    matchTabs: ['execution'],
  },
  {
    id: 'quality-control',
    label: 'کنترل کیفیت (QC)',
    icon: <ClipboardCheck size={20} strokeWidth={2.2} />,
    gradient: 'from-teal-400 via-cyan-500 to-blue-600',
    matchTabs: ['quality-control'],
  },
  {
    id: 'hse',
    label: 'ایمنی و بهداشت (HSE)',
    icon: <ShieldAlert size={20} strokeWidth={2.2} />,
    gradient: 'from-rose-400 via-red-500 to-rose-700',
    matchTabs: ['hse'],
  },
  {
    id: 'communications-letters',
    label: 'مکاتبات و دبیرخانه',
    icon: <Mail size={20} strokeWidth={2.2} />,
    gradient: 'from-blue-400 via-indigo-500 to-violet-600',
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
    icon: <FolderArchive size={20} strokeWidth={2.2} />,
    gradient: 'from-slate-500 via-slate-600 to-slate-800',
    matchTabs: ['dcc-archive'],
  },
];

export default function MacOSDock({ activeTab, onTabChange, onOpenSpotlight }: MacOSDockProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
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

  // Automatically hide Dock when any modal or form is open via the shared lightweight observer
  useEffect(() => {
    return subscribeActiveModalOpen(setIsModalOpen);
  }, []);

  if (isModalOpen || !prefs.showDock) return null;

  if (isMinimized) {
    return (
      <div className="fixed bottom-2.5 left-1/2 -translate-x-1/2 z-40 hidden md:flex items-center no-print">
        <button
          onClick={() => setIsMinimized(false)}
          className={`group flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-stone-300/60 dark:border-white/15 shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200 text-[11px] font-black text-stone-700 dark:text-slate-200 cursor-pointer ${
            prefs.translucentBackgrounds
              ? 'bg-white/75 dark:bg-[#1c1c1e]/80 backdrop-blur-2xl'
              : 'bg-white dark:bg-[#1c1c1e]'
          }`}
          title="نمایش نوار دسترسی سریع"
        >
          <Layers size={13} className="text-amber-500" />
          <span>نوار ابزار سریع</span>
          <ChevronUp size={13} className="text-stone-400 group-hover:-translate-y-0.5 transition-transform" />
        </button>
      </div>
    );
  }

  return (
    <div
      className="fixed bottom-3 left-1/2 -translate-x-1/2 z-40 hidden md:flex items-end no-print select-none"
      dir="rtl"
    >
      <div
        className={`flex items-center gap-1.5 px-3 py-2 rounded-[24px] border border-white/70 dark:border-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.22),0_0_0_0.5px_rgba(0,0,0,0.08)] dark:shadow-[0_22px_55px_rgba(0,0,0,0.65),inset_0_0.5px_0_rgba(255,255,255,0.18)] transition-all duration-300 ${
          prefs.translucentBackgrounds
            ? 'bg-white/70 dark:bg-[#1c1c1e]/75 backdrop-blur-3xl'
            : 'bg-white dark:bg-[#1c1c1e]'
        }`}
      >
        {visibleDockItems.map((item, idx) => {
          const isActive = item.matchTabs.includes(activeTab);
          const isHovered = hoveredIndex === idx;
          const isNeighbor =
            hoveredIndex !== null && Math.abs(hoveredIndex - idx) === 1;

          const itemUnread = item.matchTabs.reduce(
            (sum, tabKey) => sum + (dockUnreadCounts[tabKey] || 0),
            0
          );

          return (
            <div
              key={item.id}
              className="relative flex flex-col items-center group"
              onMouseEnter={() => setHoveredIndex(idx)}
              onMouseLeave={() => setHoveredIndex(null)}
            >
              {/* macOS Floating Tooltip Pill */}
              <div
                className={`pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2 whitespace-nowrap px-3 py-1 rounded-lg bg-[#1c1c1e]/90 dark:bg-[#2c2c2e]/95 text-white text-[11px] font-bold shadow-lg border border-white/15 backdrop-blur-xl transition-all duration-150 ${
                  isHovered
                    ? 'opacity-100 -translate-y-1 scale-100'
                    : 'opacity-0 translate-y-1 scale-95'
                }`}
              >
                {item.label}
              </div>

              {/* macOS Squircle App Icon */}
              <button
                onClick={() => onTabChange(item.id)}
                style={{
                  transform: prefs.reduceMotion
                    ? 'none'
                    : isHovered
                    ? 'translateY(-8px) scale(1.22)'
                    : isNeighbor
                    ? 'translateY(-3px) scale(1.08)'
                    : 'translateY(0) scale(1)',
                }}
                className={`relative w-11 h-11 rounded-[13px] bg-gradient-to-b ${item.gradient} text-white flex items-center justify-center shadow-[0_6px_14px_-3px_rgba(0,0,0,0.28),inset_0_1px_0.5px_rgba(255,255,255,0.45)] border border-white/25 transition-all duration-200 ease-out cursor-pointer active:scale-95`}
                aria-label={item.label}
              >
                {item.icon}
                {itemUnread > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#ff3b30] text-white text-[9px] font-mono font-bold flex items-center justify-center border border-white dark:border-[#1c1c1e] shadow-xs">
                    {itemUnread}
                  </span>
                )}
              </button>

              {/* macOS Active Running App Indicator Dot */}
              <span
                className={`mt-1 w-1.5 h-1.5 rounded-full transition-all duration-300 ${
                  isActive
                    ? 'bg-stone-900 dark:bg-white scale-100 opacity-100 shadow-[0_0_6px_rgba(255,255,255,0.8)]'
                    : 'scale-0 opacity-0 bg-transparent'
                }`}
              />
            </div>
          );
        })}

        {/* Vertical macOS Dock Separator */}
        <div className="w-[1px] h-8 bg-stone-300/70 dark:bg-white/15 mx-1 self-center" />

        {/* Spotlight Search Launcher Icon in Dock */}
        {onOpenSpotlight && (
          <div className="relative flex flex-col items-center group">
            <div className="pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2 whitespace-nowrap px-3 py-1 rounded-lg bg-[#1c1c1e]/90 dark:bg-[#2c2c2e]/95 text-white text-[11px] font-bold shadow-lg border border-white/15 backdrop-blur-xl opacity-0 group-hover:opacity-100 group-hover:-translate-y-1 transition-all duration-150">
              جستجوی سریع (⌘K)
            </div>
            <button
              onClick={onOpenSpotlight}
              className="w-11 h-11 rounded-[13px] bg-gradient-to-b from-stone-100 to-stone-200 dark:from-slate-700 dark:to-slate-800 text-stone-800 dark:text-white flex items-center justify-center shadow-[0_6px_14px_-3px_rgba(0,0,0,0.18),inset_0_1px_0.5px_rgba(255,255,255,0.6)] border border-stone-300/60 dark:border-white/15 hover:-translate-y-1.5 hover:scale-110 transition-all duration-200 cursor-pointer active:scale-95"
              title="جستجوی سریع (⌘K)"
            >
              <Search size={19} strokeWidth={2.3} />
            </button>
            <span className="mt-1 w-1.5 h-1.5 rounded-full opacity-0" />
          </div>
        )}

        {/* Minimize Dock Button */}
        <div className="relative flex flex-col items-center group">
          <div className="pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2 whitespace-nowrap px-3 py-1 rounded-lg bg-[#1c1c1e]/90 dark:bg-[#2c2c2e]/95 text-white text-[11px] font-bold shadow-lg border border-white/15 backdrop-blur-xl opacity-0 group-hover:opacity-100 group-hover:-translate-y-1 transition-all duration-150">
            مخفی کردن داک
          </div>
          <button
            onClick={() => setIsMinimized(true)}
            className="w-8 h-11 rounded-[11px] hover:bg-stone-200/60 dark:hover:bg-white/10 text-stone-500 dark:text-slate-400 flex items-center justify-center transition-all cursor-pointer"
            title="کوچک کردن داک"
          >
            <ChevronDown size={16} />
          </button>
          <span className="mt-1 w-1.5 h-1.5 rounded-full opacity-0" />
        </div>
      </div>
    </div>
  );
}
