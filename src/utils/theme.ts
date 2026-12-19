export function normalizeHexColor(input: string): string | null {
  if (!input || typeof input !== 'string') return null;
  let cleaned = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    cleaned = cleaned.split('').map((x) => x + x).join('');
  }
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  return `#${cleaned.toLowerCase()}`;
}

export function hexToRgb(hex: string) {
  const normalized = normalizeHexColor(hex) || '#007aff';
  const c = normalized.slice(1);
  const num = parseInt(c, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const linearize = (ch: number) => {
    const s = ch / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

export function getContrastRatio(hex1: string, hex2: string): number {
  const l1 = getRelativeLuminance(hex1);
  const l2 = getRelativeLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Picks crisp accessible text color (#ffffff or #1d1d1f) for a given accent background
 * according to WCAG contrast thresholds.
 */
export function getContrastTextColor(bgHex: string): '#ffffff' | '#1d1d1f' {
  const whiteContrast = getContrastRatio(bgHex, '#ffffff');
  const darkContrast = getContrastRatio(bgHex, '#1d1d1f');
  return whiteContrast >= 3.1 || whiteContrast >= darkContrast ? '#ffffff' : '#1d1d1f';
}

export function adjustColorBrightness(hex: string, percent: number) {
  const { r, g, b } = hexToRgb(hex);
  const adjust = (val: number) => {
    const newVal = Math.round(val * (1 + percent / 100));
    return Math.min(255, Math.max(0, newVal));
  };
  const rNew = adjust(r).toString(16).padStart(2, '0');
  const gNew = adjust(g).toString(16).padStart(2, '0');
  const bNew = adjust(b).toString(16).padStart(2, '0');
  return `#${rNew}${gNew}${bNew}`;
}

export function mixWithWhite(hex: string, ratio: number): string {
  const { r, g, b } = hexToRgb(hex);
  const blend = (ch: number) => Math.round(ch + (255 - ch) * ratio);
  return `#${blend(r).toString(16).padStart(2, '0')}${blend(g).toString(16).padStart(2, '0')}${blend(b).toString(16).padStart(2, '0')}`;
}

/**
 * Ensures dark/muted accent colors (like Graphite #636366) maintain legible contrast on Dark Mode cards (#1c1c1e).
 */
export function getDarkSafeAccent(hex: string): string {
  if (getContrastRatio(hex, '#1c1c1e') < 3.5) {
    return mixWithWhite(hex, 0.28);
  }
  return hex;
}

export interface CuratedTheme {
  id: string;
  name: string;
  category: 'engineering' | 'modern' | 'nature' | 'executive' | 'vibrant';
  color: string;
  accentSecondary?: string;
  description: string;
  darkSurfaceHint?: string;
}

export type ThemeModePreference = 'light' | 'dark' | 'system';
export type FontScalePreference = 'small' | 'normal' | 'large';

export interface MacOSSystemPreferences {
  translucentBackgrounds: boolean;
  compactMode: boolean;
  showDock: boolean;
  autoHideHeader: boolean;
  fontScale: FontScalePreference;
  reduceMotion: boolean;
}

export const DEFAULT_MACOS_ACCENT = '#007aff';

export const DEFAULT_MACOS_PREFERENCES: MacOSSystemPreferences = {
  translucentBackgrounds: true,
  compactMode: false,
  showDock: true,
  autoHideHeader: true,
  fontScale: 'normal',
  reduceMotion: false,
};

export const CURATED_THEMES: CuratedTheme[] = [
  {
    id: 'macos-blue',
    name: 'آبی سیستم (پیش‌فرض)',
    category: 'modern',
    color: '#007aff',
    description: 'رنگ استاندارد و رسمی سامانه با کنتراست و خوانایی بالا در محیط دسکتاپ',
  },
  {
    id: 'macos-indigo',
    name: 'نیلی مهندسی',
    category: 'modern',
    color: '#5856d6',
    description: 'تم رسمی نیلی برای محیط‌های کاری حرفه‌ای و دفاتر فنی مهندسی',
  },
  {
    id: 'macos-purple',
    name: 'بنفش مدرن',
    category: 'modern',
    color: '#af52de',
    description: 'رنگ تاکیدی بنفش استاندارد برای محیط‌های مدیریتی و برنامه‌ریزی',
  },
  {
    id: 'macos-pink',
    name: 'رزگلد / یاقوتی',
    category: 'vibrant',
    color: '#ff2d55',
    description: 'رنگ تاکیدی پرانرژی و مدرن با کنتراست بالا',
  },
  {
    id: 'macos-orange',
    name: 'نارنجی کارگاهی',
    category: 'engineering',
    color: '#ff9500',
    description: 'نارنجی گرم، هماهنگ با استانداردهای ایمنی و کارگاه‌های اجرایی',
  },
  {
    id: 'macos-green',
    name: 'سبز پایداری (HSE)',
    category: 'nature',
    color: '#34c759',
    description: 'سبز استاندارد، نماد پایداری، تایید کیفیت و محیط‌زیست (HSE)',
  },
  {
    id: 'macos-graphite',
    name: 'گرافیت مدیریتی',
    category: 'executive',
    color: '#636366',
    description: 'پوسته مینیمال و خنثی خاکستری فضایی ویژه مدیران ارشد',
  },
  {
    id: 'amber-construction',
    name: 'طلایی عمرانی',
    category: 'engineering',
    color: '#d97706',
    description: 'تم مهندسی کارگاه، یادآور تجهیزات و ایمنی پروژه‌های عمرانی',
  },
  {
    id: 'steel-blue',
    name: 'آبی متالیک فولاد',
    category: 'engineering',
    color: '#0a84ff',
    description: 'الهام‌گرفته از نقشه‌های اجرایی و محیط‌های طراحی مهندسی',
  },
  {
    id: 'cyan-petrochemical',
    name: 'فیروزه‌ای پتروشیمی',
    category: 'engineering',
    color: '#00c7be',
    description: 'تمیز و صنعتی متناسب با پروژه‌های نیروگاهی و پالایشگاهی',
  },
  {
    id: 'forest-teal',
    name: 'یشمی مهندسی آب',
    category: 'nature',
    color: '#0d9488',
    description: 'رنگ وزین مهندسی آب، سدسازی، راه‌سازی و منابع طبیعی',
  },
  {
    id: 'crimson-executive',
    name: 'قرمز سازمانی',
    category: 'executive',
    color: '#ff3b30',
    description: 'رنگ رسمی هشدار، کنترل ریسک و مدیریت بحران در پروژه‌ها',
  },
];

export function applyThemeColor(color: string) {
  const safeColor = normalizeHexColor(color) || DEFAULT_MACOS_ACCENT;
  const isDarkMode = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  const effectiveAccent = isDarkMode ? getDarkSafeAccent(safeColor) : safeColor;
  const { r, g, b } = hexToRgb(effectiveAccent);
  const hoverColor = adjustColorBrightness(effectiveAccent, isDarkMode ? 10 : -12);
  const contrastText = getContrastTextColor(effectiveAccent);

  if (typeof document !== 'undefined') {
    const vars: Record<string, string> = {
      '--primary-accent-color': effectiveAccent,
      '--primary-accent-raw': safeColor,
      '--primary-accent-hover': hoverColor,
      '--primary-accent-contrast': contrastText,
      '--primary-accent-light': `rgba(${r}, ${g}, ${b}, ${isDarkMode ? 0.16 : 0.12})`,
      '--primary-accent-lighter': `rgba(${r}, ${g}, ${b}, ${isDarkMode ? 0.09 : 0.06})`,
      '--primary-accent-border': `rgba(${r}, ${g}, ${b}, ${isDarkMode ? 0.38 : 0.32})`,
      '--primary-accent-ring': `rgba(${r}, ${g}, ${b}, 0.35)`,
      '--primary-accent-rgb': `${r}, ${g}, ${b}`,
    };

    const root = document.documentElement;
    for (const [k, v] of Object.entries(vars)) {
      root.style.setProperty(k, v);
      if (document.body) {
        document.body.style.setProperty(k, v);
      }
    }
  }
}

export function getSavedThemeColor(): string {
  if (typeof window === 'undefined') return DEFAULT_MACOS_ACCENT;
  const migrated = localStorage.getItem('hamyar_macos_theme_v1');
  if (!migrated) {
    localStorage.setItem('hamyar_macos_theme_v1', 'true');
    localStorage.setItem('hamyar_theme_color', DEFAULT_MACOS_ACCENT);
    return DEFAULT_MACOS_ACCENT;
  }
  const saved = localStorage.getItem('hamyar_theme_color') || DEFAULT_MACOS_ACCENT;
  return normalizeHexColor(saved) || DEFAULT_MACOS_ACCENT;
}

export function setSavedThemeColor(color: string) {
  const safeColor = normalizeHexColor(color) || DEFAULT_MACOS_ACCENT;
  if (typeof window !== 'undefined') {
    localStorage.setItem('hamyar_theme_color', safeColor);
    localStorage.setItem('hamyar_macos_theme_v1', 'true');
    window.dispatchEvent(new CustomEvent('hamyar_theme_color_changed', { detail: { color: safeColor } }));
  }
  applyThemeColor(safeColor);
}

export function getSavedThemeModePreference(): ThemeModePreference {
  if (typeof window === 'undefined') return 'system';
  const saved = localStorage.getItem('theme');
  if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  return 'system';
}

export function resolveEffectiveThemeMode(pref?: ThemeModePreference): 'dark' | 'light' {
  const p = pref || getSavedThemeModePreference();
  if (p === 'dark') return 'dark';
  if (p === 'light') return 'light';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function getSavedThemeMode(): 'dark' | 'light' {
  return resolveEffectiveThemeMode(getSavedThemeModePreference());
}

export function applyThemeMode(modeOrPref: ThemeModePreference) {
  if (typeof document === 'undefined') return;
  const effectiveMode = resolveEffectiveThemeMode(modeOrPref);
  const isDark = effectiveMode === 'dark';
  if (isDark) {
    document.documentElement.classList.add('dark');
    if (document.body) document.body.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
    if (document.body) document.body.classList.remove('dark');
  }

  // Re-evaluate dark-safe accent contrast & surface transparency whenever mode changes
  applyThemeColor(getSavedThemeColor());

  const metaThemeColor = document.querySelector('meta[name="theme-color"]');
  if (metaThemeColor) {
    metaThemeColor.setAttribute('content', isDark ? '#09090b' : '#fafafa');
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('hamyar_theme_mode_changed', {
        detail: { mode: effectiveMode, preference: modeOrPref },
      })
    );
  }
}

export function setSavedThemeMode(modeOrPref: ThemeModePreference) {
  if (typeof window !== 'undefined') {
    localStorage.setItem('theme', modeOrPref);
  }
  applyThemeMode(modeOrPref);
}

export function getMacOSPreferences(): MacOSSystemPreferences {
  if (typeof window === 'undefined') return DEFAULT_MACOS_PREFERENCES;
  try {
    const raw = localStorage.getItem('hamyar_macos_preferences');
    if (raw) {
      const parsed = JSON.parse(raw);
      const validFontScale: FontScalePreference =
        parsed.fontScale === 'small' || parsed.fontScale === 'large' || parsed.fontScale === 'normal'
          ? parsed.fontScale
          : DEFAULT_MACOS_PREFERENCES.fontScale;
      return {
        translucentBackgrounds:
          typeof parsed.translucentBackgrounds === 'boolean'
            ? parsed.translucentBackgrounds
            : DEFAULT_MACOS_PREFERENCES.translucentBackgrounds,
        compactMode:
          typeof parsed.compactMode === 'boolean'
            ? parsed.compactMode
            : DEFAULT_MACOS_PREFERENCES.compactMode,
        showDock:
          typeof parsed.showDock === 'boolean'
            ? parsed.showDock
            : DEFAULT_MACOS_PREFERENCES.showDock,
        autoHideHeader:
          typeof parsed.autoHideHeader === 'boolean'
            ? parsed.autoHideHeader
            : DEFAULT_MACOS_PREFERENCES.autoHideHeader,
        fontScale: validFontScale,
        reduceMotion:
          typeof parsed.reduceMotion === 'boolean'
            ? parsed.reduceMotion
            : DEFAULT_MACOS_PREFERENCES.reduceMotion,
      };
    }
  } catch {}
  return DEFAULT_MACOS_PREFERENCES;
}

export function applyMacOSPreferences(prefs: MacOSSystemPreferences) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const body = document.body;

  if (prefs.translucentBackgrounds) {
    root.classList.add('macos-translucent');
    root.classList.remove('macos-opaque');
    body?.classList.add('macos-translucent');
    body?.classList.remove('macos-opaque');
  } else {
    root.classList.add('macos-opaque');
    root.classList.remove('macos-translucent');
    body?.classList.add('macos-opaque');
    body?.classList.remove('macos-translucent');
  }

  if (prefs.compactMode) {
    root.classList.add('macos-compact');
    body?.classList.add('macos-compact');
  } else {
    root.classList.remove('macos-compact');
    body?.classList.remove('macos-compact');
  }

  if (prefs.reduceMotion) {
    root.classList.add('macos-reduce-motion');
    body?.classList.add('macos-reduce-motion');
  } else {
    root.classList.remove('macos-reduce-motion');
    body?.classList.remove('macos-reduce-motion');
  }

  root.classList.remove('font-scale-sm', 'font-scale-md', 'font-scale-lg');
  if (prefs.fontScale === 'small') {
    root.classList.add('font-scale-sm');
    root.style.fontSize = '14.5px';
  } else if (prefs.fontScale === 'large') {
    root.classList.add('font-scale-lg');
    root.style.fontSize = '17.25px';
  } else {
    root.classList.add('font-scale-md');
    root.style.fontSize = '16px';
  }
}

export function setMacOSPreferences(nextPrefs: Partial<MacOSSystemPreferences>): MacOSSystemPreferences {
  const current = getMacOSPreferences();
  const updated: MacOSSystemPreferences = {
    ...current,
    ...nextPrefs,
  };
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem('hamyar_macos_preferences', JSON.stringify(updated));
      localStorage.setItem('hamyar_macos_translucent', String(updated.translucentBackgrounds));
      localStorage.setItem('hamyar_macos_compact', String(updated.compactMode));
      localStorage.setItem('hamyar_macos_font_scale', String(updated.fontScale));
      localStorage.setItem('hamyar_macos_reduce_motion', String(updated.reduceMotion));
    } catch {}
    applyMacOSPreferences(updated);
    window.dispatchEvent(new CustomEvent('hamyar_macos_prefs_changed', { detail: updated }));
  }
  return updated;
}

let systemSchemeListenerRegistered = false;

export function initTheme() {
  if (typeof window === 'undefined') return;
  const savedPref = getSavedThemeModePreference();
  const savedPrefs = getMacOSPreferences();
  applyThemeMode(savedPref);
  applyMacOSPreferences(savedPrefs);

  if (!systemSchemeListenerRegistered && typeof window.matchMedia === 'function') {
    systemSchemeListenerRegistered = true;
    try {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      const handleSystemChange = () => {
        if (getSavedThemeModePreference() === 'system') {
          applyThemeMode('system');
        }
      };
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', handleSystemChange);
      }
    } catch {}
  }
}

// =========================================================================
// SHARED LIGHTWEIGHT MODAL / OVERLAY OBSERVER
// Replaces duplicate full-DOM MutationObservers in Header & MacOSDock,
// ignoring mutations inside tables/forms/inputs to eliminate layout reflows.
// =========================================================================
const modalSubscribers = new Set<(isOpen: boolean) => void>();
let sharedObserver: MutationObserver | null = null;
let modalCheckRaf: number | null = null;
let lastModalOpenState = false;

const IGNORED_MUTATION_TAGS = new Set([
  'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'SPAN', 'P', 'TD', 'TH', 'TR', 'TBODY', 'THEAD',
  'SVG', 'PATH', 'G', 'RECT', 'CIRCLE', 'LINE', 'POLYLINE', 'TEXT', 'TSPAN', 'BUTTON', 'A', 'LABEL', 'IMG'
]);

function isRelevantModalMutation(mutations: MutationRecord[]): boolean {
  for (let idx = 0; idx < mutations.length; idx++) {
    const m = mutations[idx];
    const targetEl = m.target instanceof Element ? m.target : null;
    if (!targetEl) continue;

    if (m.type === 'attributes') {
      if (IGNORED_MUTATION_TAGS.has(targetEl.tagName)) continue;
      if (
        targetEl.matches('[data-modal="true"], [role="dialog"], [aria-modal="true"], .fixed.inset-0')
      ) {
        return true;
      }
      continue;
    }

    if (
      targetEl.tagName === 'TBODY' ||
      targetEl.tagName === 'TR' ||
      targetEl.tagName === 'SVG' ||
      targetEl.id === 'header-top-sensor' ||
      targetEl.id === 'macos-spotlight-backdrop' ||
      targetEl.id === 'toast-container' ||
      targetEl.closest('header, aside, table')
    ) {
      continue;
    }

    if (m.type === 'childList') {
      const checkNodes = (list: NodeList) => {
        for (let i = 0; i < list.length; i++) {
          const n = list[i];
          if (!(n instanceof Element)) continue;
          if (IGNORED_MUTATION_TAGS.has(n.tagName)) continue;
          if (
            n.matches('[data-modal="true"], [role="dialog"], [aria-modal="true"], .fixed.inset-0') ||
            n.querySelector('[data-modal="true"], [role="dialog"], [aria-modal="true"], .fixed.inset-0')
          ) {
            return true;
          }
        }
        return false;
      };
      if (checkNodes(m.addedNodes) || checkNodes(m.removedNodes)) {
        return true;
      }
    }
  }
  return false;
}

function evaluateActiveModalState(): boolean {
  if (typeof document === 'undefined') return false;
  const modalElements = document.querySelectorAll(
    '[data-modal="true"], [role="dialog"], [aria-modal="true"], .fixed.inset-0'
  );

  for (let i = 0; i < modalElements.length; i++) {
    const htmlEl = modalElements[i] as HTMLElement;
    if (
      htmlEl.id === 'toast-container' ||
      htmlEl.id === 'header-top-sensor' ||
      htmlEl.id === 'macos-spotlight-backdrop' ||
      htmlEl.classList.contains('ai-assistant-modal') ||
      htmlEl.closest('header') ||
      htmlEl.closest('aside')
    ) {
      continue;
    }
    if (
      htmlEl.classList.contains('fixed') &&
      htmlEl.classList.contains('inset-0') &&
      htmlEl.children.length === 0
    ) {
      continue;
    }
    const style = htmlEl.style;
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      continue;
    }
    if (htmlEl.getAttribute('aria-hidden') === 'true' || htmlEl.hasAttribute('hidden')) {
      continue;
    }
    if (htmlEl.offsetHeight > 120 && htmlEl.offsetWidth > 240) {
      return true;
    }
  }
  return false;
}

function scheduleModalCheck() {
  if (modalCheckRaf !== null) return;
  modalCheckRaf = requestAnimationFrame(() => {
    modalCheckRaf = null;
    const nextState = evaluateActiveModalState();
    if (nextState !== lastModalOpenState) {
      lastModalOpenState = nextState;
      modalSubscribers.forEach((cb) => cb(nextState));
    }
  });
}

export function subscribeActiveModalOpen(callback: (isOpen: boolean) => void): () => void {
  modalSubscribers.add(callback);

  if (typeof document !== 'undefined' && !sharedObserver) {
    lastModalOpenState = evaluateActiveModalState();
    sharedObserver = new MutationObserver((mutations) => {
      if (isRelevantModalMutation(mutations)) {
        scheduleModalCheck();
      }
    });
    sharedObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'open', 'data-modal', 'role'],
    });
  }

  callback(lastModalOpenState);

  return () => {
    modalSubscribers.delete(callback);
    if (modalSubscribers.size === 0 && sharedObserver) {
      sharedObserver.disconnect();
      sharedObserver = null;
      if (modalCheckRaf !== null) {
        cancelAnimationFrame(modalCheckRaf);
        modalCheckRaf = null;
      }
    }
  };
}
