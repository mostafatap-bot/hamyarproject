import React, { useEffect, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { getSavedThemeMode } from '../../src/utils/theme';

export const appToast = {
  success: (title: string, description?: string) =>
    toast.success(title, { description }),
  error: (title: string, description?: string) =>
    toast.error(title, { description }),
  info: (title: string, description?: string) =>
    toast.info(title, { description }),
  warning: (title: string, description?: string) =>
    toast.warning(title, { description }),
};

export const AppToaster: React.FC = () => {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    getSavedThemeMode() === 'dark' ? 'dark' : 'light'
  );

  useEffect(() => {
    const syncTheme = (e?: Event) => {
      const custom = e as CustomEvent<{ mode?: 'light' | 'dark' }>;
      const mode = custom?.detail?.mode || getSavedThemeMode();
      setTheme(mode === 'dark' ? 'dark' : 'light');
    };

    window.addEventListener('hamyar_theme_mode_changed', syncTheme);
    window.addEventListener('storage', syncTheme);
    return () => {
      window.removeEventListener('hamyar_theme_mode_changed', syncTheme);
      window.removeEventListener('storage', syncTheme);
    };
  }, []);

  return (
    <Toaster
      dir="rtl"
      theme={theme}
      position="bottom-left"
      richColors
      closeButton
      expand={false}
      duration={3600}
      toastOptions={{
        style: {
          fontFamily: "'Vazirmatn', 'Plus Jakarta Sans', system-ui, sans-serif",
          borderRadius: '0.75rem',
        },
        classNames: {
          toast:
            'rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-white/90 dark:bg-zinc-900/85 backdrop-blur-xl shadow-lg dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08),0_16px_40px_-8px_rgba(0,0,0,0.65)] text-xs font-medium text-zinc-900 dark:text-zinc-50',
          title: 'text-xs font-semibold leading-snug',
          description: 'text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed',
          closeButton:
            'border border-zinc-200/80 dark:border-white/10 bg-white/90 dark:bg-zinc-900 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-50',
        },
      }}
    />
  );
};

export default AppToaster;
