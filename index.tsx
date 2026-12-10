import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

interface RootErrorBoundaryProps {
  children: React.ReactNode;
}

interface RootErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class RootErrorBoundary extends React.Component<RootErrorBoundaryProps, RootErrorBoundaryState> {
  constructor(props: RootErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): RootErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("Critical Root Exception Caught:", error, errorInfo);
    // Auto-heal stale bundle / hook mismatch error by purging cache and service worker once
    if (
      error.message?.includes('useState') || 
      error.message?.includes('Invalid hook call') ||
      error.message?.includes('chunk-')
    ) {
      if (!sessionStorage.getItem('hamyar_sw_auto_purge')) {
        sessionStorage.setItem('hamyar_sw_auto_purge', 'true');
        try {
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.getRegistrations().then((regs) => {
              regs.forEach((r) => r.unregister());
            });
          }
          if ('caches' in window) {
            caches.keys().then((keys) => {
              keys.forEach((k) => caches.delete(k));
            });
          }
        } catch (e) {}
        setTimeout(() => {
          window.location.reload();
        }, 200);
      }
    }
  }

  handleReload = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  handleHardReset = () => {
    try {
      localStorage.removeItem('hamyar_session');
      localStorage.removeItem('current_username');
      localStorage.removeItem('user_role');
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations().then((regs) => {
          regs.forEach((r) => r.unregister());
        });
      }
      if ('caches' in window) {
        caches.keys().then((keys) => {
          keys.forEach((k) => caches.delete(k));
        });
      }
    } catch (e) {
      console.warn('Error during reset:', e);
    }
    window.location.href = window.location.pathname;
  };

  render() {
    if (this.state.hasError) {
      return (
        <div 
          className="min-h-screen w-full flex items-center justify-center p-6 bg-slate-900 text-white font-['Vazirmatn']" 
          dir="rtl"
        >
          <div className="w-full max-w-lg bg-slate-800/90 backdrop-blur-md border border-slate-700/80 rounded-3xl p-8 shadow-2xl text-center space-y-6 animate-fadeIn">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center font-black text-2xl shadow-lg">
              ⚠️
            </div>
            
            <div className="space-y-2">
              <h2 className="text-xl font-black text-white">سامانه همیار در حال بازیابی است</h2>
              <p className="text-xs text-slate-300 leading-relaxed font-bold">
                به دلیل یک خطای موقت در بارگذاری یا حافظه کش مرورگر، صفحه متوقف شد. برای ادامه یکی از گزینه‌های زیر را انتخاب نمایید:
              </p>
            </div>

            {this.state.error?.message && (
              <div className="p-3 bg-slate-950/70 border border-slate-700 rounded-xl text-[11px] text-amber-300 font-mono text-left overflow-x-auto max-h-24">
                {this.state.error.message}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                onClick={this.handleReload}
                className="flex-1 py-3.5 px-4 bg-amber-500 hover:bg-amber-400 text-stone-950 font-black rounded-xl text-xs transition-all shadow-md shadow-amber-500/20 cursor-pointer active:scale-95"
              >
                تلاش مجدد و بارگذاری صفحه
              </button>
              <button
                onClick={this.handleHardReset}
                className="py-3.5 px-4 bg-slate-700 hover:bg-slate-600 text-slate-200 font-bold rounded-xl text-xs transition-all cursor-pointer border border-slate-600 active:scale-95"
              >
                پاکسازی کش و ورود مجدد
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

// One-time migration: Clear all entered data in all sections EXCEPT Human Resources (منابع انسانی)
try {
  const PURGE_FLAG = 'hamyar_purge_non_hr_data_v1';
  if (!localStorage.getItem(PURGE_FLAG)) {
    const preservedKeys = new Set([
      PURGE_FLAG,
      // Human Resources & Organization Users / Structure
      'hamyar_hr_personnel',
      'system_admin_users',
      'system_admin_organizations',
      'system_admin_access',
      'hamyar_deleted_accounts',
      'system_admin_seed_initialized_v7',
      'system_admin_seed_initialized',
      // Active session & UI preferences
      'hamyar_session',
      'current_username',
      'user_role',
      'hamyar_theme',
      'hamyar_sidebar_collapsed',
      'hamyar_db_server_config',
      'hamyar_db_backup_history'
    ]);

    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && !preservedKeys.has(k)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));

    // Clean stale project references in preserved HR personnel so they remain visible when projects are blank
    const hrRaw = localStorage.getItem('hamyar_hr_personnel');
    if (hrRaw) {
      try {
        const hrList = JSON.parse(hrRaw);
        if (Array.isArray(hrList)) {
          const cleanedHr = hrList.map((p: any) => ({
            ...p,
            projectId: undefined,
            projectIds: []
          }));
          localStorage.setItem('hamyar_hr_personnel', JSON.stringify(cleanedHr));
        }
      } catch (e) {}
    }

    // Clean stale projectIds in preserved organization users
    const usersRaw = localStorage.getItem('system_admin_users');
    if (usersRaw) {
      try {
        const usersList = JSON.parse(usersRaw);
        if (Array.isArray(usersList)) {
          const cleanedUsers = usersList.map((u: any) => ({
            ...u,
            projectIds: []
          }));
          localStorage.setItem('system_admin_users', JSON.stringify(cleanedUsers));
        }
      } catch (e) {}
    }

    // Reset project-organization access links and initialize empty project/log stores
    localStorage.setItem('system_admin_access', JSON.stringify([]));
    localStorage.setItem('hamyar_projects', JSON.stringify([]));
    localStorage.setItem('hamyar_system_audit_logs', JSON.stringify([]));
    localStorage.setItem('hamyar_selected_project_id', 'ALL');
    localStorage.setItem(PURGE_FLAG, 'true');
    localStorage.setItem('hamyar_purge_non_hr_sync_pending', 'true');
  }
} catch (e) {
  console.warn('Error during non-HR data purge:', e);
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = createRoot(rootElement);
root.render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>
);
