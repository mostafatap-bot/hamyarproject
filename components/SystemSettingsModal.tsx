import React, { useState, useEffect } from 'react';
import {
  Settings,
  Palette,
  Sun,
  Moon,
  Sparkles,
  Sliders,
  Check,
  Database,
  Download,
  Upload,
  RotateCcw,
  Server,
  ShieldCheck,
  Layers,
  Minimize2,
  Eye,
  RotateCw,
  Monitor,
  Bell,
  Volume2,
  VolumeX,
  Type,
  Zap,
  RefreshCw,
  HardDrive,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Button,
  MODAL_OVERLAY_VARIANTS,
  MODAL_CONTENT_VARIANTS,
  TAB_CONTENT_VARIANTS,
  appToast,
} from './ui';
import {
  CURATED_THEMES,
  CuratedTheme,
  MacOSSystemPreferences,
  ThemeModePreference,
  FontScalePreference,
  getMacOSPreferences,
  setMacOSPreferences,
  getSavedThemeModePreference,
  DEFAULT_MACOS_ACCENT,
  DEFAULT_MACOS_PREFERENCES,
  getContrastTextColor,
  getContrastRatio,
  normalizeHexColor,
} from '../src/utils/theme';
import { DatabaseModalTab } from './admin/DatabaseServerManagerModal';
import { DatabaseBackupService, DbStatusInfo } from '../services/databaseBackupService';
import { NotificationService } from '../services/notificationService';
import { ColorWell } from './ColorWell';

interface SystemSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  themeColor: string;
  onColorChange: (color: string) => void;
  isDarkMode: boolean;
  themeModePref?: ThemeModePreference;
  onToggleDarkMode: (targetMode?: ThemeModePreference) => void;
  isSystemAdmin: boolean;
  activeProjectTitle: string;
  currentUser: any;
  dbStatus: DbStatusInfo;
  onOpenDatabaseModal: (tab: DatabaseModalTab) => void;
}

type SettingsSectionId = 'appearance' | 'desktop_compact' | 'colors' | 'database';

const CATEGORY_LABELS: Record<CuratedTheme['category'], string> = {
  modern: 'پالت‌های مدرن و رسمی',
  engineering: 'عمرانی و کارگاهی',
  nature: 'پایدار و زیست‌محیطی (HSE)',
  executive: 'مدیریتی و رسمی',
  vibrant: 'پویا و پرانرژی',
};

export default function SystemSettingsModal({
  isOpen,
  onClose,
  themeColor,
  onColorChange,
  isDarkMode,
  themeModePref: propThemeModePref,
  onToggleDarkMode,
  isSystemAdmin,
  activeProjectTitle,
  currentUser,
  dbStatus,
  onOpenDatabaseModal,
}: SystemSettingsModalProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('appearance');
  const [prefs, setPrefs] = useState<MacOSSystemPreferences>(() => getMacOSPreferences());
  const [modePref, setModePref] = useState<ThemeModePreference>(
    () => propThemeModePref || getSavedThemeModePreference()
  );
  const [customHex, setCustomHex] = useState<string>(themeColor);
  const [themeCategoryFilter, setThemeCategoryFilter] = useState<string>('all');
  const [resetSuccessMsg, setResetSuccessMsg] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => NotificationService.isSoundEnabled());
  const [autoPopupEnabled, setAutoPopupEnabled] = useState<boolean>(() =>
    NotificationService.isAutoPopupEnabled()
  );
  const [isRefreshingDb, setIsRefreshingDb] = useState<boolean>(false);

  useEffect(() => {
    setCustomHex(themeColor);
  }, [themeColor]);

  useEffect(() => {
    if (propThemeModePref) {
      setModePref(propThemeModePref);
    }
  }, [propThemeModePref]);

  useEffect(() => {
    if (isOpen) {
      setPrefs(getMacOSPreferences());
      setModePref(propThemeModePref || getSavedThemeModePreference());
      setSoundEnabled(NotificationService.isSoundEnabled());
      setAutoPopupEnabled(NotificationService.isAutoPopupEnabled());
      setResetSuccessMsg(false);
    }
  }, [isOpen, propThemeModePref]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  useEffect(() => {
    const handlePrefsSync = (e: any) => {
      if (e?.detail) {
        setPrefs(e.detail);
      } else {
        setPrefs(getMacOSPreferences());
      }
    };
    const handleNotifPrefsSync = () => {
      setSoundEnabled(NotificationService.isSoundEnabled());
      setAutoPopupEnabled(NotificationService.isAutoPopupEnabled());
    };
    const handleModeSync = (e: any) => {
      setModePref(e?.detail?.preference || getSavedThemeModePreference());
    };
    window.addEventListener('hamyar_macos_prefs_changed', handlePrefsSync);
    window.addEventListener('hamyar_notification_prefs_changed', handleNotifPrefsSync);
    window.addEventListener('hamyar_theme_mode_changed', handleModeSync);
    window.addEventListener('storage', handlePrefsSync);
    return () => {
      window.removeEventListener('hamyar_macos_prefs_changed', handlePrefsSync);
      window.removeEventListener('hamyar_notification_prefs_changed', handleNotifPrefsSync);
      window.removeEventListener('hamyar_theme_mode_changed', handleModeSync);
      window.removeEventListener('storage', handlePrefsSync);
    };
  }, []);

  const accentContrast = getContrastTextColor(themeColor);
  const contrastRatioWithText = getContrastRatio(themeColor, accentContrast);

  const handleTogglePreference = (key: keyof MacOSSystemPreferences) => {
    const updated = setMacOSPreferences({ [key]: !prefs[key] });
    setPrefs(updated);
  };

  const handleFontScaleChange = (scale: FontScalePreference) => {
    const updated = setMacOSPreferences({ fontScale: scale });
    setPrefs(updated);
  };

  const handleSelectThemeMode = (target: ThemeModePreference) => {
    setModePref(target);
    onToggleDarkMode(target);
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    NotificationService.setSoundEnabled(next);
    if (next) {
      NotificationService.playChimeSound(true);
    }
  };

  const handleToggleAutoPopup = () => {
    const next = !autoPopupEnabled;
    setAutoPopupEnabled(next);
    NotificationService.setAutoPopupEnabled(next);
  };

  const handleRefreshDbStatus = async () => {
    setIsRefreshingDb(true);
    try {
      await DatabaseBackupService.checkDatabaseStatus();
      appToast.info('وضعیت پایگاه داده بروزرسانی شد.');
    } finally {
      setTimeout(() => setIsRefreshingDb(false), 300);
    }
  };

  const handleResetDefaults = () => {
    const resetPrefs = setMacOSPreferences(DEFAULT_MACOS_PREFERENCES);
    setPrefs(resetPrefs);
    onColorChange(DEFAULT_MACOS_ACCENT);
    setCustomHex(DEFAULT_MACOS_ACCENT);
    setModePref('light');
    onToggleDarkMode('light');
    NotificationService.setSoundEnabled(true);
    NotificationService.setAutoPopupEnabled(true);
    setSoundEnabled(true);
    setAutoPopupEnabled(true);
    try {
      localStorage.setItem('hamyar_macos_dock_minimized', 'false');
      window.dispatchEvent(new CustomEvent('hamyar_dock_minimized_changed', { detail: false }));
    } catch {}
    setResetSuccessMsg(true);
    appToast.success('تنظیمات ظاهری و اعلان‌ها به حالت پیش‌فرض بازنشانی شد.');
    setTimeout(() => setResetSuccessMsg(false), 3000);
  };

  const filteredThemes =
    themeCategoryFilter === 'all'
      ? CURATED_THEMES
      : CURATED_THEMES.filter((t) => t.category === themeCategoryFilter);

  const activeThemeObj = CURATED_THEMES.find(
    (t) => t.color.toLowerCase() === themeColor.toLowerCase()
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          variants={MODAL_OVERLAY_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="exit"
          className="fixed inset-0 z-[350] flex items-center justify-center p-3 sm:p-5 bg-zinc-950/55 backdrop-blur-[3px] select-none"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          data-modal="true"
          dir="rtl"
        >
          <motion.div
            variants={MODAL_CONTENT_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-[#111113] rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-shadcn-lg w-full max-w-4xl overflow-hidden flex flex-col h-[88vh] max-h-[760px] text-right"
          >
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between bg-white dark:bg-[#111113] shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center shadow-shadcn shrink-0"
                  style={{ backgroundColor: themeColor, color: accentContrast }}
                >
                  <Settings size={18} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm md:text-base font-bold text-zinc-900 dark:text-zinc-50 truncate">
                    تنظیمات سامانه و شخصی‌سازی ظاهر
                  </h2>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    مدیریت ظاهر روشن/تیره/خودکار، اندازه قلم، اعلان‌ها، پالت رنگ سفارشی و پایگاه داده
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onClose}
                className="h-8 w-8 shrink-0"
                title="بستن پنجره تنظیمات"
              >
                <X size={17} />
              </Button>
            </div>

            {/* Split-Pane Settings Body */}
            <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
              {/* Right Sidebar Navigation */}
              <div className="w-full md:w-64 bg-zinc-50 dark:bg-[#09090b] border-b md:border-b-0 md:border-l border-zinc-200 dark:border-zinc-800 p-3 flex flex-col justify-between shrink-0">
                <div className="space-y-2">
                  {/* User Profile Mini Card */}
                  <div className="hidden md:flex items-center gap-3 p-2.5 rounded-xl bg-white dark:bg-[#111113] border border-zinc-200 dark:border-zinc-800 mb-2">
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center font-bold text-sm shrink-0"
                      style={{ backgroundColor: themeColor, color: accentContrast }}
                    >
                      {(currentUser?.fullName || currentUser?.username || 'ک').charAt(0)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-50 truncate">
                        {currentUser?.fullName || currentUser?.username || 'کاربر سیستم'}
                      </div>
                      <div className="text-[10.5px] text-zinc-500 dark:text-zinc-400 truncate">
                        پروژه: {activeProjectTitle}
                      </div>
                    </div>
                  </div>

                  {/* Navigation Tabs */}
                  <div className="flex md:flex-col gap-1 overflow-x-auto no-scrollbar">
                    <button
                      type="button"
                      onClick={() => setActiveSection('appearance')}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        activeSection === 'appearance'
                          ? 'shadow-shadcn'
                          : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
                      }`}
                      style={
                        activeSection === 'appearance'
                          ? { backgroundColor: themeColor, color: accentContrast }
                          : undefined
                      }
                    >
                      <Sparkles size={15} />
                      <span>ظاهر، قلم و شفافیت</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveSection('desktop_compact')}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        activeSection === 'desktop_compact'
                          ? 'shadow-shadcn'
                          : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
                      }`}
                      style={
                        activeSection === 'desktop_compact'
                          ? { backgroundColor: themeColor, color: accentContrast }
                          : undefined
                      }
                    >
                      <Minimize2 size={15} />
                      <span>میز کار، تراکم و اعلان‌ها</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveSection('colors')}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        activeSection === 'colors'
                          ? 'shadow-shadcn'
                          : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
                      }`}
                      style={
                        activeSection === 'colors'
                          ? { backgroundColor: themeColor, color: accentContrast }
                          : undefined
                      }
                    >
                      <Palette size={15} />
                      <span>پالت رنگ و پیش‌نمایش زنده</span>
                    </button>

                    {isSystemAdmin && (
                      <button
                        type="button"
                        onClick={() => setActiveSection('database')}
                        className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          activeSection === 'database'
                            ? 'shadow-shadcn'
                            : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/70'
                        }`}
                        style={
                          activeSection === 'database'
                            ? { backgroundColor: themeColor, color: accentContrast }
                            : undefined
                        }
                      >
                        <Database size={15} />
                        <span>دیتابیس و پشتیبان‌گیری</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Reset Defaults Button */}
                <div className="hidden md:block pt-3 border-t border-zinc-200 dark:border-zinc-800">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    fullWidth
                    onClick={handleResetDefaults}
                    leftIcon={<RotateCw size={13} />}
                  >
                    بازنشانی به تنظیمات پیش‌فرض
                  </Button>
                </div>
              </div>

              {/* Left Content Pane */}
              <div className="flex-1 p-5 md:p-6 overflow-y-auto space-y-5 custom-scrollbar bg-zinc-50/40 dark:bg-[#111113]">
                <motion.div
                  key={activeSection}
                  variants={TAB_CONTENT_VARIANTS}
                  initial="hidden"
                  animate="visible"
                >
                {/* SECTION 1: APPEARANCE, FONT SCALE & TRANSLUCENT BACKGROUNDS */}
                {activeSection === 'appearance' && (
                  <div className="space-y-4">
                <div>
                  <h3 className="text-base font-bold text-[#1d1d1f] dark:text-white">
                    ظاهر سامانه، مقیاس قلم و شفافیت پنجره‌ها
                  </h3>
                  <p className="text-xs text-[#6e6e73] dark:text-[#98989d] mt-0.5">
                    حالت نمایش روشن، تیره یا همگام با سیستم‌عامل، اندازه نوشته‌ها و افکت شیشه‌ای پنجره‌ها را تنظیم کنید.
                  </p>
                </div>

                {/* 3-Way Light / Dark / System Auto Visual Preview Cards */}
                <div className="bg-white dark:bg-[#2c2c2e] rounded-2xl p-4 border border-black/10 dark:border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#1d1d1f] dark:text-white">
                      حالت نمایش پوسته (Appearance Mode)
                    </span>
                    <span className="text-[10.5px] font-semibold text-[#6e6e73] dark:text-[#98989d]">
                      {modePref === 'system'
                        ? `خودکار سیستم‌عامل (در حال حاضر: ${isDarkMode ? 'تیره' : 'روشن'})`
                        : modePref === 'dark'
                        ? 'ظاهر تیره فعال'
                        : 'ظاهر روشن فعال'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {/* Light Mode Card */}
                    <button
                      type="button"
                      onClick={() => handleSelectThemeMode('light')}
                      className={`p-3 rounded-2xl border-2 text-right transition-all cursor-pointer flex flex-col gap-2.5 ${
                        modePref === 'light'
                          ? 'bg-[#f5f5f7] dark:bg-white/10 shadow-sm'
                          : 'bg-[#f5f5f7]/50 dark:bg-white/5 border-transparent opacity-75 hover:opacity-100'
                      }`}
                      style={{
                        borderColor: modePref === 'light' ? themeColor : 'transparent',
                      }}
                    >
                      <div className="w-full h-14 rounded-xl bg-white border border-black/10 p-2 flex flex-col justify-between shadow-2xs">
                        <div className="flex items-center gap-1" dir="ltr">
                          <span className="w-2 h-2 rounded-full bg-[#ff5f57]" />
                          <span className="w-2 h-2 rounded-full bg-[#febc2e]" />
                          <span className="w-2 h-2 rounded-full bg-[#28c840]" />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <div className="w-5 h-2.5 rounded-sm" style={{ backgroundColor: themeColor }} />
                          <div className="flex-1 h-2 rounded-sm bg-black/10" />
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#1d1d1f] dark:text-white">
                          <Sun size={14} className="text-amber-500 semantic-amber" />
                          <span>روشن (Light)</span>
                        </div>
                        {modePref === 'light' && (
                          <span
                            className="w-4 h-4 rounded-full flex items-center justify-center"
                            style={{ backgroundColor: themeColor, color: accentContrast }}
                          >
                            <Check size={10} strokeWidth={3} />
                          </span>
                        )}
                      </div>
                    </button>

                    {/* Dark Mode Card */}
                    <button
                      type="button"
                      onClick={() => handleSelectThemeMode('dark')}
                      className={`p-3 rounded-2xl border-2 text-right transition-all cursor-pointer flex flex-col gap-2.5 ${
                        modePref === 'dark'
                          ? 'bg-[#1c1c1e] text-white shadow-sm'
                          : 'bg-black/5 dark:bg-white/5 border-transparent opacity-75 hover:opacity-100'
                      }`}
                      style={{
                        borderColor: modePref === 'dark' ? themeColor : 'transparent',
                      }}
                    >
                      <div className="w-full h-14 rounded-xl bg-[#161618] border border-white/15 p-2 flex flex-col justify-between shadow-2xs">
                        <div className="flex items-center gap-1" dir="ltr">
                          <span className="w-2 h-2 rounded-full bg-[#ff5f57]" />
                          <span className="w-2 h-2 rounded-full bg-[#febc2e]" />
                          <span className="w-2 h-2 rounded-full bg-[#28c840]" />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <div className="w-5 h-2.5 rounded-sm" style={{ backgroundColor: themeColor }} />
                          <div className="flex-1 h-2 rounded-sm bg-white/20" />
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#1d1d1f] dark:text-white">
                          <Moon size={14} className="text-indigo-400" />
                          <span>تیره (Dark)</span>
                        </div>
                        {modePref === 'dark' && (
                          <span
                            className="w-4 h-4 rounded-full flex items-center justify-center"
                            style={{ backgroundColor: themeColor, color: accentContrast }}
                          >
                            <Check size={10} strokeWidth={3} />
                          </span>
                        )}
                      </div>
                    </button>

                    {/* Auto / System OS Mode Card */}
                    <button
                      type="button"
                      onClick={() => handleSelectThemeMode('system')}
                      className={`p-3 rounded-2xl border-2 text-right transition-all cursor-pointer flex flex-col gap-2.5 ${
                        modePref === 'system'
                          ? 'bg-[#f5f5f7] dark:bg-[#242426] shadow-sm'
                          : 'bg-black/5 dark:bg-white/5 border-transparent opacity-75 hover:opacity-100'
                      }`}
                      style={{
                        borderColor: modePref === 'system' ? themeColor : 'transparent',
                      }}
                    >
                      <div className="w-full h-14 rounded-xl overflow-hidden border border-black/15 dark:border-white/15 flex shadow-2xs">
                        <div className="w-1/2 bg-white p-2 flex flex-col justify-between">
                          <div className="flex items-center gap-1" dir="ltr">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#ff5f57]" />
                            <span className="w-1.5 h-1.5 rounded-full bg-[#febc2e]" />
                          </div>
                          <div className="h-2 rounded-sm" style={{ backgroundColor: themeColor }} />
                        </div>
                        <div className="w-1/2 bg-[#161618] p-2 flex flex-col justify-between">
                          <div className="flex justify-end" dir="ltr">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#28c840]" />
                          </div>
                          <div className="h-2 rounded-sm bg-white/25" />
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#1d1d1f] dark:text-white">
                          <Monitor size={14} className="text-sky-500" />
                          <span>خودکار سیستم</span>
                        </div>
                        {modePref === 'system' && (
                          <span
                            className="w-4 h-4 rounded-full flex items-center justify-center"
                            style={{ backgroundColor: themeColor, color: accentContrast }}
                          >
                            <Check size={10} strokeWidth={3} />
                          </span>
                        )}
                      </div>
                    </button>
                  </div>
                </div>

                {/* Font Size / Typography Scale Control */}
                <div className="bg-white dark:bg-[#2c2c2e] rounded-2xl p-4 border border-black/10 dark:border-white/10 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                        style={{ backgroundColor: themeColor, color: accentContrast }}
                      >
                        <Type size={16} />
                      </div>
                      <div>
                        <div className="text-xs md:text-sm font-bold text-[#1d1d1f] dark:text-white">
                          اندازه نوشته و مقیاس متون (Font Scale)
                        </div>
                        <p className="text-[11px] text-[#6e6e73] dark:text-[#98989d]">
                          تنظیم اندازه فونت جداول، فرم‌ها و متون در سراسر سامانه
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1">
                    {(
                      [
                        { id: 'small', label: 'کوچک و فشرده', sample: '14.5px' },
                        { id: 'normal', label: 'استاندارد (پیش‌فرض)', sample: '16px' },
                        { id: 'large', label: 'بزرگ و خوانا', sample: '17.25px' },
                      ] as const
                    ).map((opt) => {
                      const active = prefs.fontScale === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleFontScaleChange(opt.id)}
                          className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center gap-1 ${
                            active
                              ? 'shadow-xs font-bold'
                              : 'bg-[#f5f5f7] dark:bg-[#1c1c1e] text-[#1d1d1f] dark:text-[#e5e5ea] border-black/10 dark:border-white/10 hover:bg-black/5 dark:hover:bg-white/5'
                          }`}
                          style={
                            active
                              ? { backgroundColor: themeColor, color: accentContrast, borderColor: themeColor }
                              : undefined
                          }
                        >
                          <span className="text-xs font-bold">{opt.label}</span>
                          <span className="text-[10px] font-mono opacity-80">{opt.sample}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Translucent Backgrounds Toggle Card */}
                <div className="bg-white dark:bg-[#2c2c2e] rounded-2xl p-4 border border-black/10 dark:border-white/10 space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                        style={{ backgroundColor: themeColor, color: accentContrast }}
                      >
                        <Eye size={18} />
                      </div>
                      <div>
                        <div className="text-xs md:text-sm font-bold text-[#1d1d1f] dark:text-white">
                          پس‌زمینه‌های نیمه‌شفاف شیشه‌ای
                        </div>
                        <p className="text-[11px] text-[#6e6e73] dark:text-[#98989d] mt-0.5 leading-relaxed">
                          فعال‌سازی افکت بلور و شفافیت در نوار بالا، نوار کناری، نوار ابزار پایین و کارت‌ها.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.translucentBackgrounds}
                      onClick={() => handleTogglePreference('translucentBackgrounds')}
                      className={`w-12 h-7 rounded-full p-0.5 transition-colors duration-200 cursor-pointer shrink-0 flex items-center ${
                        prefs.translucentBackgrounds
                          ? 'justify-start'
                          : 'bg-black/20 dark:bg-white/20 justify-end'
                      }`}
                      style={
                        prefs.translucentBackgrounds ? { backgroundColor: '#34c759' } : undefined
                      }
                    >
                      <span className="w-6 h-6 rounded-full bg-white shadow-md block transition-transform" />
                    </button>
                  </div>

                  {/* Quick Accent Dots Strip */}
                  <div className="pt-3 border-t border-black/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-semibold text-[#1d1d1f] dark:text-white">
                      رنگ تاکیدی سریع (Accent Color):
                    </span>
                    <div className="flex items-center gap-2">
                      {CURATED_THEMES.slice(0, 7).map((t) => {
                        const selected = themeColor.toLowerCase() === t.color.toLowerCase();
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => onColorChange(t.color)}
                            className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                              selected
                                ? 'scale-115 ring-2 ring-offset-1 ring-[#1d1d1f] dark:ring-white'
                                : 'hover:scale-110 opacity-85 hover:opacity-100'
                            }`}
                            style={{ backgroundColor: t.color, color: getContrastTextColor(t.color) }}
                            title={t.name}
                          >
                            {selected && <Check size={12} strokeWidth={3} />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* SECTION 2: COMPACT MODE, DOCK, MOTION & NOTIFICATIONS */}
            {activeSection === 'desktop_compact' && (
              <div className="space-y-4 animate-fadeIn">
                <div>
                  <h3 className="text-base font-bold text-[#1d1d1f] dark:text-white">
                    میز کار، حالت فشرده و تنظیمات اعلان‌ها
                  </h3>
                  <p className="text-xs text-[#6e6e73] dark:text-[#98989d] mt-0.5">
                    تراکم جداول مهندسی، رفتار نوار ابزار، انیمیشن‌ها و نحوه اطلاع‌رسانی کارتابل آنلاین را مدیریت کنید.
                  </p>
                </div>

                {/* Desktop & Layout Toggles */}
                <div className="bg-white dark:bg-[#2c2c2e] rounded-2xl border border-black/10 dark:border-white/10 divide-y divide-black/10 dark:divide-white/10">
                  {/* Toggle 1: Compact Mode */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                        style={{ backgroundColor: themeColor, color: accentContrast }}
                      >
                        <Minimize2 size={18} />
                      </div>
                      <div>
                        <div className="text-xs md:text-sm font-bold text-[#1d1d1f] dark:text-white">
                          حالت فشرده مهندسی
                        </div>
                        <p className="text-[11px] text-[#6e6e73] dark:text-[#98989d] mt-0.5 leading-relaxed">
                          کاهش فاصله‌های خالی، فشرده‌سازی ردیف‌های جداول متره/برآورد، کارت‌ها و فرم‌ها برای نمایش حداکثر اطلاعات.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.compactMode}
                      onClick={() => handleTogglePreference('compactMode')}
                      className={`w-12 h-7 rounded-full p-0.5 transition-colors duration-200 cursor-pointer shrink-0 flex items-center ${
                        prefs.compactMode
                          ? 'justify-start'
                          : 'bg-black/20 dark:bg-white/20 justify-end'
                      }`}
                      style={prefs.compactMode ? { backgroundColor: '#34c759' } : undefined}
                    >
                      <span className="w-6 h-6 rounded-full bg-white shadow-md block transition-transform" />
                    </button>
                  </div>

                  {/* Toggle 2: Show Floating Quick Bar */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                        style={{ backgroundColor: themeColor, color: accentContrast }}
                      >
                        <Layers size={18} />
                      </div>
                      <div>
                        <div className="text-xs md:text-sm font-bold text-[#1d1d1f] dark:text-white">
                          نمایش نوار ابزار شناور پایین صفحه (Dock)
                        </div>
                        <p className="text-[11px] text-[#6e6e73] dark:text-[#98989d] mt-0.5 leading-relaxed">
                          نمایش نوار شیشه‌ای پایین صفحه برای دسترسی سریع به ماژول‌های پرکاربرد پروژه.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.showDock}
                      onClick={() => handleTogglePreference('showDock')}
                      className={`w-12 h-7 rounded-full p-0.5 transition-colors duration-200 cursor-pointer shrink-0 flex items-center ${
                        prefs.showDock
                          ? 'justify-start'
                          : 'bg-black/20 dark:bg-white/20 justify-end'
                      }`}
                      style={prefs.showDock ? { backgroundColor: '#34c759' } : undefined}
                    >
                      <span className="w-6 h-6 rounded-full bg-white shadow-md block transition-transform" />
                    </button>
                  </div>

                  {/* Toggle 3: Auto-Hide Top Menu Bar in Forms */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                        style={{ backgroundColor: themeColor, color: accentContrast }}
                      >
                        <Monitor size={18} />
                      </div>
                      <div>
                        <div className="text-xs md:text-sm font-bold text-[#1d1d1f] dark:text-white">
                          مخفی‌سازی خودکار نوار بالا هنگام باز شدن فرم‌ها
                        </div>
                        <p className="text-[11px] text-[#6e6e73] dark:text-[#98989d] mt-0.5 leading-relaxed">
                          هنگام باز شدن فرم‌ها، نوار بالای برنامه مخفی شده و با بردن ماوس به لبه بالا یا لمس دکمه نمایش داده می‌شود.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.autoHideHeader}
                      onClick={() => handleTogglePreference('autoHideHeader')}
                      className={`w-12 h-7 rounded-full p-0.5 transition-colors duration-200 cursor-pointer shrink-0 flex items-center ${
                        prefs.autoHideHeader
                          ? 'justify-start'
                          : 'bg-black/20 dark:bg-white/20 justify-end'
                      }`}
                      style={prefs.autoHideHeader ? { backgroundColor: '#34c759' } : undefined}
                    >
                      <span className="w-6 h-6 rounded-full bg-white shadow-md block transition-transform" />
                    </button>
                  </div>

                  {/* Toggle 4: Reduce Motion */}
                  <div className="p-4 flex items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                        style={{ backgroundColor: themeColor, color: accentContrast }}
                      >
                        <Zap size={18} />
                      </div>
                      <div>
                        <div className="text-xs md:text-sm font-bold text-[#1d1d1f] dark:text-white">
                          کاهش حرکت و انیمیشن‌ها (Reduce Motion)
                        </div>
                        <p className="text-[11px] text-[#6e6e73] dark:text-[#98989d] mt-0.5 leading-relaxed">
                          غیرفعال‌سازی انیمیشن‌های بزرگ‌نمایی و تغییر وضعیت‌ها برای افزایش سرعت در سیستم‌های ضعیف‌تر.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.reduceMotion}
                      onClick={() => handleTogglePreference('reduceMotion')}
                      className={`w-12 h-7 rounded-full p-0.5 transition-colors duration-200 cursor-pointer shrink-0 flex items-center ${
                        prefs.reduceMotion
                          ? 'justify-start'
                          : 'bg-black/20 dark:bg-white/20 justify-end'
                      }`}
                      style={prefs.reduceMotion ? { backgroundColor: '#34c759' } : undefined}
                    >
                      <span className="w-6 h-6 rounded-full bg-white shadow-md block transition-transform" />
                    </button>
                  </div>
                </div>

                {/* Notification & Referral Cartable Settings */}
                <div className="bg-white dark:bg-[#2c2c2e] rounded-2xl border border-black/10 dark:border-white/10 divide-y divide-black/10 dark:divide-white/10">
                  <div className="p-4 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                        style={{ backgroundColor: themeColor, color: accentContrast }}
                      >
                        {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
                      </div>
                      <div>
                        <div className="text-xs md:text-sm font-bold text-[#1d1d1f] dark:text-white">
                          پخش صدای زنگ اعلان هنگام دریافت سند جدید
                        </div>
                        <p className="text-[11px] text-[#6e6e73] dark:text-[#98989d] mt-0.5 leading-relaxed">
                          پخش هشدار صوتی ملایم هنگام دریافت مکاتبات، صورت‌وضعیت‌ها یا اسناد ارجاعی در کارتابل.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          NotificationService.playChimeSound(true);
                          appToast.info('صدای اعلان تست شد.');
                        }}
                      >
                        تست صدا
                      </Button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={soundEnabled}
                        onClick={handleToggleSound}
                        className={`w-12 h-7 rounded-full p-0.5 transition-colors duration-200 cursor-pointer shrink-0 flex items-center ${
                          soundEnabled
                            ? 'justify-start'
                            : 'bg-black/20 dark:bg-white/20 justify-end'
                        }`}
                        style={soundEnabled ? { backgroundColor: '#34c759' } : undefined}
                      >
                        <span className="w-6 h-6 rounded-full bg-white shadow-md block transition-transform" />
                      </button>
                    </div>
                  </div>

                  <div className="p-4 flex items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                        style={{ backgroundColor: themeColor, color: accentContrast }}
                      >
                        <Bell size={18} />
                      </div>
                      <div>
                        <div className="text-xs md:text-sm font-bold text-[#1d1d1f] dark:text-white">
                          باز شدن خودکار پنجره کارتابل اعلان‌ها
                        </div>
                        <p className="text-[11px] text-[#6e6e73] dark:text-[#98989d] mt-0.5 leading-relaxed">
                          در صورت غیرفعال کردن (حالت مزاحم نشوید)، اعلان‌های جدید فقط روی نشانگر زنگوله ثبت می‌شوند و مزاحم فرم فعال شما نمی‌گردند.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoPopupEnabled}
                      onClick={handleToggleAutoPopup}
                      className={`w-12 h-7 rounded-full p-0.5 transition-colors duration-200 cursor-pointer shrink-0 flex items-center ${
                        autoPopupEnabled
                          ? 'justify-start'
                          : 'bg-black/20 dark:bg-white/20 justify-end'
                      }`}
                      style={autoPopupEnabled ? { backgroundColor: '#34c759' } : undefined}
                    >
                      <span className="w-6 h-6 rounded-full bg-white shadow-md block transition-transform" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* SECTION 3: CUSTOM THEME COLOR PICKER, LIVE PREVIEW & CURATED PALETTES */}
            {activeSection === 'colors' && (
              <div className="space-y-4 animate-fadeIn">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-[#1d1d1f] dark:text-white">
                      پالت رنگ سامانه، قطره‌چکان و پیش‌نمایش زنده
                    </h3>
                    <p className="text-xs text-[#6e6e73] dark:text-[#98989d] mt-0.5">
                      رنگ سازمانی دلخواه یا یکی از پالت‌های استاندارد مهندسی را انتخاب کنید.
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[#1d1d1f] dark:text-white flex items-center gap-1.5 bg-white dark:bg-[#2c2c2e] px-3 py-1.5 rounded-xl border border-black/10 dark:border-white/10">
                    <span
                      className="w-3 h-3 rounded-full inline-block"
                      style={{ backgroundColor: themeColor }}
                    />
                    {activeThemeObj?.name || `رنگ سفارشی (${themeColor.toUpperCase()})`}
                  </span>
                </div>

                {/* Custom Color Picker + ColorWell Eyedropper Card */}
                <div className="bg-white dark:bg-[#2c2c2e] p-4 rounded-2xl border border-black/10 dark:border-white/10 space-y-4">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center shadow-sm shrink-0"
                        style={{ backgroundColor: themeColor, color: accentContrast }}
                      >
                        <Sliders size={18} />
                      </div>
                      <div>
                        <h4 className="text-xs md:text-sm font-bold text-[#1d1d1f] dark:text-white">
                          انتخابگر پیشرفته رنگ، کد Hex و ابزار قطره‌چکان
                        </h4>
                        <p className="text-[11px] text-[#6e6e73] dark:text-[#98989d]">
                          کد هگزادسیمال را وارد کنید یا از پالت پیشرفته و قطره‌چکان صفحه نمایش استفاده نمایید
                        </p>
                        {accentContrast === '#1d1d1f' && (
                          <span className="inline-block mt-1 text-[10px] font-bold text-amber-600 semantic-amber">
                            رنگ روشن انتخاب شده: رنگ نوشتار روی دکمه‌ها برای خوانایی کامل به تیره تنظیم شد (کنتراست {contrastRatioWithText.toFixed(1)}:1).
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <ColorWell
                        color={normalizeHexColor(themeColor) || DEFAULT_MACOS_ACCENT}
                        onChange={(newColor) => {
                          const norm = normalizeHexColor(newColor);
                          if (norm) {
                            setCustomHex(norm);
                            onColorChange(norm);
                          }
                        }}
                        presets={CURATED_THEMES.map((t) => t.color)}
                      />

                      <div className="flex items-center border border-black/15 dark:border-white/15 rounded-xl overflow-hidden bg-[#f5f5f7] dark:bg-[#1c1c1e] px-2.5 py-1.5">
                        <input
                          type="text"
                          value={customHex}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCustomHex(val);
                            const normalized = normalizeHexColor(val);
                            if (normalized) {
                              onColorChange(normalized);
                            }
                          }}
                          placeholder="#007AFF"
                          dir="ltr"
                          className="w-20 text-xs font-mono font-bold text-center uppercase bg-transparent outline-none text-[#1d1d1f] dark:text-white"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Live Mini UI Preview Strip */}
                  <div className="pt-3 border-t border-black/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-3 bg-[#f5f5f7]/70 dark:bg-[#1c1c1e]/70 p-3 rounded-xl">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-[#6e6e73] dark:text-[#98989d]">
                        پیش‌نمایش زنده المان‌ها:
                      </span>
                      <span
                        className="px-3 py-1.5 rounded-xl text-xs font-bold shadow-xs inline-flex items-center gap-1.5"
                        style={{ backgroundColor: themeColor, color: accentContrast }}
                      >
                        <Check size={13} strokeWidth={2.5} />
                        <span>دکمه اصلی سامانه</span>
                      </span>
                      <span
                        className="px-2.5 py-1 rounded-lg text-[11px] font-bold border"
                        style={{
                          backgroundColor: 'var(--primary-accent-light)',
                          color: 'var(--primary-accent-color)',
                          borderColor: 'var(--primary-accent-border)',
                        }}
                      >
                        برچسب وضعیت فعال
                      </span>
                    </div>
                    <span className="text-[10.5px] font-mono font-bold text-[#6e6e73] dark:text-[#98989d]">
                      کنتراست خوانایی: {contrastRatioWithText.toFixed(1)}:1
                    </span>
                  </div>
                </div>

                {/* Category Filter Pills */}
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  {(['all', 'modern', 'engineering', 'nature', 'executive', 'vibrant'] as const).map(
                    (cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setThemeCategoryFilter(cat)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                          themeCategoryFilter === cat
                            ? 'shadow-xs'
                            : 'bg-white dark:bg-[#2c2c2e] text-[#6e6e73] dark:text-[#98989d] hover:text-[#1d1d1f] dark:hover:text-white border border-black/5 dark:border-white/10'
                        }`}
                        style={
                          themeCategoryFilter === cat
                            ? { backgroundColor: themeColor, color: accentContrast }
                            : undefined
                        }
                      >
                        {cat === 'all'
                          ? 'همه پالت‌ها'
                          : CATEGORY_LABELS[cat as keyof typeof CATEGORY_LABELS]}
                      </button>
                    )
                  )}
                </div>

                {/* Curated Themes Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {filteredThemes.map((theme) => {
                    const isSelected =
                      themeColor.toLowerCase() === theme.color.toLowerCase();
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => {
                          setCustomHex(theme.color);
                          onColorChange(theme.color);
                        }}
                        className={`p-3 rounded-2xl border text-right transition-all cursor-pointer flex items-start justify-between gap-3 ${
                          isSelected
                            ? 'bg-white dark:bg-[#2c2c2e] border-2 shadow-sm'
                            : 'bg-white/70 dark:bg-[#2c2c2e]/60 border-black/10 dark:border-white/10 hover:bg-white dark:hover:bg-[#2c2c2e]'
                        }`}
                        style={{
                          borderColor: isSelected ? theme.color : undefined,
                        }}
                      >
                        <div className="flex items-start gap-2.5">
                          <div
                            className="w-8 h-8 rounded-xl shrink-0 flex items-center justify-center shadow-xs mt-0.5"
                            style={{ backgroundColor: theme.color, color: getContrastTextColor(theme.color) }}
                          >
                            {isSelected && <Check size={15} strokeWidth={3} />}
                          </div>
                          <div>
                            <div className="text-xs font-bold text-[#1d1d1f] dark:text-white">
                              {theme.name}
                            </div>
                            <p className="text-[10.5px] text-[#6e6e73] dark:text-[#98989d] mt-0.5 leading-relaxed">
                              {theme.description}
                            </p>
                          </div>
                        </div>
                        <span className="text-[10px] font-mono text-[#8e8e93] uppercase shrink-0">
                          {theme.color}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* SECTION 4: DATABASE & BACKUP (SYSTEM ADMIN ONLY) */}
            {activeSection === 'database' && isSystemAdmin && (
              <div className="space-y-4 animate-fadeIn">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-[#1d1d1f] dark:text-white">
                      مدیریت دیتابیس، پشتیبان‌گیری و خام‌سازی اطلاعات
                    </h3>
                    <p className="text-xs text-[#6e6e73] dark:text-[#98989d] mt-0.5">
                      ابزارهای مدیریتی ویژه راهبر کل سامانه برای مدیریت پایگاه داده و فایل‌های پشتیبان.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-600 border border-amber-500/30 semantic-amber">
                    <ShieldCheck size={12} />
                    مدیر کل سیستم
                  </span>
                </div>

                {/* Live Database Telemetry Summary Card */}
                <div className="bg-white dark:bg-[#2c2c2e] p-4 rounded-2xl border border-black/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <HardDrive size={20} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs md:text-sm font-bold text-[#1d1d1f] dark:text-white">
                          وضعیت موتور ذخیره‌سازی سرور
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            dbStatus.status === 'CONNECTED'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 semantic-amber'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              dbStatus.status === 'CONNECTED' ? 'bg-emerald-500' : 'bg-amber-500'
                            }`}
                          />
                          {dbStatus.status === 'CONNECTED'
                            ? `متصل (${dbStatus.engine || 'SQLite WAL'})`
                            : 'حالت محلی / بررسی اتصال'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] text-[#6e6e73] dark:text-[#98989d]">
                        <span>
                          جداول و کلیدهای فعال: <strong className="font-mono text-[#1d1d1f] dark:text-white">{dbStatus.recordsCount || 0}</strong>
                        </span>
                        {typeof dbStatus.snapshotsCount === 'number' && (
                          <span>
                            اسنپ‌شات‌های خودکار: <strong className="font-mono text-[#1d1d1f] dark:text-white">{dbStatus.snapshotsCount}</strong>
                          </span>
                        )}
                        {typeof dbStatus.sizeKB === 'number' && dbStatus.sizeKB > 0 && (
                          <span>
                            حجم پایگاه داده: <strong className="font-mono text-[#1d1d1f] dark:text-white">{dbStatus.sizeKB} KB</strong>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleRefreshDbStatus}
                    isLoading={isRefreshingDb}
                    loadingText="در حال بررسی..."
                    leftIcon={<RefreshCw size={13} />}
                  >
                    بروزرسانی وضعیت
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDatabaseModal('BACKUP');
                    }}
                    className="flex items-start gap-3 p-4 rounded-2xl bg-white dark:bg-[#2c2c2e] hover:bg-black/[0.02] dark:hover:bg-white/[0.08] border border-black/10 dark:border-white/10 text-right transition-all cursor-pointer group"
                  >
                    <div
                      className="p-2.5 rounded-xl shadow-xs shrink-0"
                      style={{ backgroundColor: themeColor, color: accentContrast }}
                    >
                      <Download size={18} />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[#1d1d1f] dark:text-white">
                        پشتیبان‌گیری از اطلاعات (Backup)
                      </div>
                      <p className="text-[10.5px] text-[#6e6e73] dark:text-[#98989d] mt-0.5 leading-relaxed">
                        دریافت فایل پشتیبان (JSON / SQL) و مدیریت اسنپ‌شات‌های سرور
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDatabaseModal('RESTORE');
                    }}
                    className="flex items-start gap-3 p-4 rounded-2xl bg-white dark:bg-[#2c2c2e] hover:bg-black/[0.02] dark:hover:bg-white/[0.08] border border-black/10 dark:border-white/10 text-right transition-all cursor-pointer group"
                  >
                    <div className="p-2.5 rounded-xl bg-[#34c759] text-white shadow-xs shrink-0">
                      <Upload size={18} />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[#1d1d1f] dark:text-white">
                        بارگذاری فایل پشتیبان (Restore)
                      </div>
                      <p className="text-[10.5px] text-[#6e6e73] dark:text-[#98989d] mt-0.5 leading-relaxed">
                        بازگردانی اطلاعات از فایل پشتیبان به صورت جایگزینی یا ادغام هوشمند
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDatabaseModal('RESET');
                    }}
                    className="flex items-start gap-3 p-4 rounded-2xl bg-white dark:bg-[#2c2c2e] hover:bg-black/[0.02] dark:hover:bg-white/[0.08] border border-black/10 dark:border-white/10 text-right transition-all cursor-pointer group"
                  >
                    <div className="p-2.5 rounded-xl bg-[#ff3b30] text-white shadow-xs shrink-0">
                      <RotateCcw size={18} />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[#1d1d1f] dark:text-white">
                        حذف اطلاعات و خام‌سازی نرم‌افزار
                      </div>
                      <p className="text-[10.5px] text-[#6e6e73] dark:text-[#98989d] mt-0.5 leading-relaxed">
                        پاک‌سازی کلیه اطلاعات عملیاتی و آماده‌سازی اولیه با امکان حفظ کارگزینی
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDatabaseModal('INFINITYFREE');
                    }}
                    className="flex items-start gap-3 p-4 rounded-2xl bg-white dark:bg-[#2c2c2e] hover:bg-black/[0.02] dark:hover:bg-white/[0.08] border border-black/10 dark:border-white/10 text-right transition-all cursor-pointer group"
                  >
                    <div className="p-2.5 rounded-xl bg-[#5856d6] text-white shadow-xs shrink-0 relative">
                      <Server size={18} />
                      <span
                        className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-[#1c1c1e] ${
                          dbStatus.status === 'CONNECTED' ? 'bg-[#34c759]' : 'bg-[#ff9500]'
                        }`}
                      />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-[#1d1d1f] dark:text-white">
                        تنظیمات دیتابیس و سرور ابری
                      </div>
                      <p className="text-[10.5px] text-[#6e6e73] dark:text-[#98989d] mt-0.5 leading-relaxed">
                        پیکربندی اتصال دیتابیس MySQL و همگام‌سازی سرور ابری
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            )}
                </motion.div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-4 sm:px-6 py-3.5 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#111113] shrink-0">
              <div className="flex items-center gap-2.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                {resetSuccessMsg ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                    <Check size={13} strokeWidth={2.5} />
                    <span>تنظیمات ظاهری و اعلان‌ها به حالت پیش‌فرض بازنشانی شد.</span>
                  </span>
                ) : (
                  <>
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: themeColor }}
                    />
                    <span>تغییرات ظاهری به‌صورت آنی و اختصاصی برای دستگاه شما ذخیره می‌شوند.</span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 mr-auto">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleResetDefaults}
                  leftIcon={<RotateCw size={12} />}
                  className="md:hidden"
                >
                  پیش‌فرض
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={onClose}
                  style={{ backgroundColor: themeColor, color: accentContrast, borderColor: themeColor }}
                >
                  تایید و بستن
                </Button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
