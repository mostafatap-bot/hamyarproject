import React, { useState, useEffect } from 'react';
import {
  User,
  Lock,
  ArrowLeft,
  ShieldCheck,
  Building2,
  BarChart3,
  Calculator,
  HardHat,
  AlertCircle,
  FolderKanban,
  Info,
  Code,
  Mail,
  Phone,
  X,
  Loader2,
} from 'lucide-react';
import { SystemAdminService } from '../services/systemAdminService';
import { DatabaseBackupService } from '../services/databaseBackupService';
import { GlobalCacheService } from '../services/globalCacheService';
import { warmUpGlobalCache } from '../services/appCacheBootstrap';
import { preloadAllAppModules } from '../src/utils/appModuleLoader';

interface LoginProps {
  onLogin: () => void;
}

const Login: React.FC<LoginProps> = ({ onLogin }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('لطفاً منتظر بمانید...');
  const [loadProgress, setLoadProgress] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState('');
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [forgotData, setForgotData] = useState({
    username: '',
    fullName: '',
    securityCode: '',
    newPass: '',
    confirmPass: '',
  });
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');
  const [mustChangePassMode, setMustChangePassMode] = useState(false);
  const [currentTempPass, setCurrentTempPass] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');
  const [confirmAdminPass, setConfirmAdminPass] = useState('');
  const [forcePassError, setForcePassError] = useState('');
  const [isChangingForcedPass, setIsChangingForcedPass] = useState(false);

  useEffect(() => {
    setUsername('');
    setPassword('');
    const savedError = localStorage.getItem('login_error');
    if (savedError) {
      setErrorMessage(savedError);
      localStorage.removeItem('login_error');
    }
  }, []);

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError('');
    setForgotSuccess('');

    if (!forgotData.securityCode.trim()) {
      setForgotError('ورود کد امنیتی دو مرحله‌ای الزامی است.');
      return;
    }

    if (forgotData.newPass !== forgotData.confirmPass) {
      setForgotError('تکرار کلمه عبور مطابقت ندارد.');
      return;
    }

    if (forgotData.newPass.length < 4) {
      setForgotError('کلمه عبور باید حداقل ۴ کاراکتر باشد.');
      return;
    }

    try {
      await SystemAdminService.verifyAndResetPassword(
        forgotData.username.trim(),
        forgotData.fullName.trim(),
        forgotData.securityCode.trim(),
        forgotData.newPass
      );
      setForgotSuccess('کلمه عبور با موفقیت تغییر کرد. اکنون می‌توانید وارد شوید.');
      setTimeout(() => {
        setShowForgotModal(false);
        setForgotData({
          username: '',
          fullName: '',
          securityCode: '',
          newPass: '',
          confirmPass: '',
        });
        setForgotSuccess('');
      }, 2500);
    } catch (err: any) {
      setForgotError(err.message || 'خطایی رخ داد.');
    }
  };

  const handleForcePasswordChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForcePassError('');

    if (newAdminPass.length < 6) {
      setForcePassError('کلمه عبور جدید باید حداقل ۶ کاراکتر باشد.');
      return;
    }
    if (newAdminPass === 'admin') {
      setForcePassError('کلمه عبور جدید نمی‌تواند مقدار پیش‌فرض admin باشد.');
      return;
    }
    if (newAdminPass !== confirmAdminPass) {
      setForcePassError('تکرار کلمه عبور جدید مطابقت ندارد.');
      return;
    }

    setIsChangingForcedPass(true);
    try {
      const res = await DatabaseBackupService.changePasswordOnServer(currentTempPass, newAdminPass);
      if (!res.success) {
        setForcePassError(res.error || 'خطا در تغییر کلمه عبور.');
        return;
      }
      sessionStorage.removeItem('hamyar_must_change_password');
      DatabaseBackupService.clearDirtyKeys();
      GlobalCacheService.clearAll();
      await Promise.all([
        DatabaseBackupService.pullFromServer('OVERWRITE').catch(() => {}),
        preloadAllAppModules(),
      ]);
      await warmUpGlobalCache();
      setCurrentTempPass('');
      setNewAdminPass('');
      setConfirmAdminPass('');
      setMustChangePassMode(false);
      onLogin();
    } finally {
      setIsChangingForcedPass(false);
    }
  };

  const handleCancelForcedPasswordChange = () => {
    const activeUser = sessionStorage.getItem('current_username') || 'admin';
    const activeToken = sessionStorage.getItem('hamyar_session_token') || undefined;
    DatabaseBackupService.logoutUserSession(activeUser, activeToken);
    DatabaseBackupService.setAuthToken(null);
    sessionStorage.clear();
    localStorage.removeItem('hamyar_session');
    localStorage.removeItem('hamyar_session_token');
    localStorage.removeItem('user_role');
    localStorage.removeItem('current_username');
    localStorage.removeItem('user_org_id');
    setMustChangePassMode(false);
    setCurrentTempPass('');
    setNewAdminPass('');
    setConfirmAdminPass('');
    setForcePassError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    const cleanInputUsername = username.trim();
    if (!cleanInputUsername || !password) {
      setErrorMessage('لطفاً نام کاربری و کلمه عبور را وارد نمایید.');
      return;
    }

    setIsLoading(true);
    setLoadProgress(5);
    setLoadingText('لطفاً منتظر بمانید... در حال احراز هویت');
    // Yield one frame so the spinning loader paints immediately before network/storage work
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    try {
      const res = await DatabaseBackupService.loginWithServer(cleanInputUsername, password);
      if (!res.success || !res.user) {
        setErrorMessage(res.error || 'نام کاربری یا کلمه عبور اشتباه است.');
        return;
      }

      const loggedUser = res.user;
      const sessionToken = res.sessionToken || ('sess_' + Date.now());

      sessionStorage.setItem('hamyar_session', 'true');
      sessionStorage.setItem('hamyar_session_token', sessionToken);
      sessionStorage.setItem('current_username', loggedUser.username);
      sessionStorage.setItem('user_role', loggedUser.role || 'USER');

      localStorage.setItem('hamyar_session', 'true');
      localStorage.setItem('hamyar_session_token', sessionToken);
      localStorage.setItem('current_username', loggedUser.username);
      localStorage.setItem('user_role', loggedUser.role || 'USER');

      if (
        loggedUser.role === 'ORG_ADMIN' ||
        loggedUser.role === 'ORG_MANAGER' ||
        loggedUser.role === 'ORG_USER'
      ) {
        if (loggedUser.orgId) {
          sessionStorage.setItem('user_org_id', loggedUser.orgId);
          localStorage.setItem('user_org_id', loggedUser.orgId);
        }
      } else {
        sessionStorage.removeItem('user_org_id');
        localStorage.removeItem('user_org_id');
      }

      // Reset project filter on login so another user's selected project does not hide records
      localStorage.setItem('hamyar_selected_project_id', 'ALL');

      setLoadProgress(15);
      setLoadingText('لطفاً منتظر بمانید... در حال بارگذاری کامل ماژول‌های سامانه');
      // Clear any previous user's cache, then pull authoritative server snapshot AND preload all app modules in parallel
      DatabaseBackupService.clearDirtyKeys();
      GlobalCacheService.clearAll();
      if (res.mustChangePassword) {
        await DatabaseBackupService.pullFromServer('OVERWRITE').catch(() => {});
      } else {
        await Promise.all([
          DatabaseBackupService.pullFromServer('OVERWRITE').catch(() => {}),
          preloadAllAppModules((_done, _total, percent) => {
            const mapped = Math.min(65, Math.max(15, Math.round(15 + percent * 0.5)));
            setLoadProgress(mapped);
          }),
        ]);
      }

      // Ensure sanitized profile exists locally if not yet present in pulled list
      if (String(loggedUser.username || '').toLowerCase() !== 'admin') {
        try {
          const rawUsers = localStorage.getItem('system_admin_users');
          const list = rawUsers ? JSON.parse(rawUsers) : [];
          if (Array.isArray(list)) {
            const idx = list.findIndex(
              (u: any) => String(u?.username || '').trim().toLowerCase() === String(loggedUser.username).trim().toLowerCase()
            );
            if (idx < 0) {
              list.push({
                ...loggedUser,
                password: '',
                securityCode: '',
                hasPassword: true
              });
              localStorage.setItem('system_admin_users', JSON.stringify(list));
            }
          }
        } catch {}
      }

      SystemAdminService.addAuditLog({
        user: loggedUser.username,
        action: 'LOGIN',
        details: `ورود موفق کاربر ${loggedUser.fullName || loggedUser.username} (${loggedUser.username}) به سامانه`,
        source: 'احراز هویت و ورود',
        sourceType: 'AUTH',
      });

      if (res.mustChangePassword) {
        sessionStorage.setItem('hamyar_must_change_password', 'true');
        setCurrentTempPass(password);
        setPassword('');
        setMustChangePassMode(true);
        return;
      }

      // Hydrate Global Cache State across all core services before entering the main workspace
      setLoadingText('لطفاً منتظر بمانید... در حال کش‌گذاری و آماده‌سازی داده‌های سامانه');
      await warmUpGlobalCache((cachePercent, stageLabel) => {
        const mapped = Math.min(100, Math.max(65, Math.round(65 + cachePercent * 0.35)));
        setLoadProgress(mapped);
        if (stageLabel) {
          setLoadingText(`لطفاً منتظر بمانید... ${stageLabel}`);
        }
      });

      setLoadProgress(100);
      sessionStorage.removeItem('hamyar_must_change_password');
      setUsername('');
      setPassword('');
      onLogin();
    } finally {
      setIsLoading(false);
    }
  };

  const modulesShowcase = [
    {
      icon: <FolderKanban size={20} />,
      title: 'مدیریت یکپارچه پیمان‌ها و قراردادها',
      desc: 'پشتیبانی از قراردادهای فهرست‌بهایی، ساختار شکست هزینه (CBS)، سرجمع و مدیریت پیمان به همراه کنترل ماده ۲۹ و تضامین',
    },
    {
      icon: <Calculator size={20} />,
      title: 'دفتر فنی، متره و صورت‌وضعیت‌نویسی',
      desc: 'محاسبه خودکار ضرایب پیمان، صورت‌جلسات کارکرد، تعدیل، مابه‌التفاوت مصالح و رسیدگی به صورت‌وضعیت‌های موقت و قطعی',
    },
    {
      icon: <BarChart3 size={20} />,
      title: 'برنامه‌ریزی و کنترل پروژه (WBS / CPM)',
      desc: 'منحنی‌های پیشرفت برنامه‌ای و واقعی (S-Curve)، گانت چارت تعاملی و پایش انحراف زمان‌بندی فعالیت‌ها',
    },
    {
      icon: <HardHat size={20} />,
      title: 'گزارش‌های روزانه کارگاه، QC و HSE',
      desc: 'ثبت آنلاین گزارش‌های اجرایی، بازرسی‌های کنترل کیفیت (RFI/NCR)، مجوزهای کار (PTW) و آرشیو فنی مهندسی (DCC)',
    },
  ];

  return (
    <div
      className="h-screen w-screen overflow-hidden grid grid-cols-1 lg:grid-cols-12 bg-[#f5f5f7] text-[#1d1d1f] select-none"
      dir="rtl"
    >
      {/* RIGHT HALF (5 Columns on Large Screens): Login Form Panel */}
      <div className="lg:col-span-5 h-full flex flex-col justify-between px-8 sm:px-14 xl:px-20 py-10 bg-white border-l border-black/[0.08] shadow-[10px_0_40px_rgba(0,0,0,0.03)] z-10 overflow-y-auto">
        {/* Top Brand Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-[13px] bg-gradient-to-b from-[#0a84ff] to-[#0062cc] flex items-center justify-center text-white font-bold text-xl shadow-[0_6px_16px_rgba(0,122,255,0.3),inset_0_1px_0.5px_rgba(255,255,255,0.45)]">
              H
            </div>
            <div>
              <span className="text-base font-bold text-[#1d1d1f] tracking-tight block">
                سامانه جامع همیار
              </span>
              <span className="text-[11px] font-medium text-[#6e6e73] block">
                مدیریت و کنترل هوشمند پروژه‌های عمرانی
              </span>
            </div>
          </div>

        </div>

        {/* Center Login Form Workspace */}
        <div className="w-full max-w-[400px] mx-auto my-auto py-8 space-y-7 animate-fadeIn">
          {mustChangePassMode ? (
            <>
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-xs font-bold">
                  <ShieldCheck size={16} />
                  <span>الزام امنیتی تغییر رمز عبور پیش‌فرض</span>
                </div>
                <h1 className="text-2xl font-bold text-[#1d1d1f] tracking-tight">
                  تنظیم کلمه عبور جدید مدیر کل
                </h1>
                <p className="text-[#6e6e73] text-xs sm:text-sm font-normal leading-relaxed">
                  به دلیل استفاده از کلمه عبور پیش‌فرض اولیه، برای ورود به محیط عملیاتی سامانه لازم است ابتدا یک کلمه عبور امن جدید (حداقل ۶ کاراکتر) تعیین نمایید.
                </p>
              </div>

              <form onSubmit={handleForcePasswordChangeSubmit} className="space-y-4" autoComplete="off">
                {forcePassError && (
                  <div className="bg-red-50 text-red-600 p-3.5 rounded-xl flex items-center gap-2.5 text-xs font-semibold border border-red-200">
                    <AlertCircle size={18} className="shrink-0" />
                    <p>{forcePassError}</p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#1d1d1f] block pr-1">
                    کلمه عبور جدید (حداقل ۶ کاراکتر)
                  </label>
                  <div className="relative">
                    <Lock className="absolute right-4 top-1/2 -translate-y-1/2 text-[#8e8e93] pointer-events-none" size={18} />
                    <input
                      required
                      type="password"
                      autoComplete="new-password"
                      value={newAdminPass}
                      onChange={(e) => setNewAdminPass(e.target.value)}
                      style={{ color: '#1d1d1f', WebkitTextFillColor: '#1d1d1f' }}
                      className="login-input w-full pr-11 pl-4 py-3.5 bg-[#f5f5f7] focus:bg-white border border-black/12 rounded-xl focus:outline-none text-sm font-medium !text-[#1d1d1f]"
                      placeholder="کلمه عبور امن جدید"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#1d1d1f] block pr-1">
                    تکرار کلمه عبور جدید
                  </label>
                  <div className="relative">
                    <Lock className="absolute right-4 top-1/2 -translate-y-1/2 text-[#8e8e93] pointer-events-none" size={18} />
                    <input
                      required
                      type="password"
                      autoComplete="new-password"
                      value={confirmAdminPass}
                      onChange={(e) => setConfirmAdminPass(e.target.value)}
                      style={{ color: '#1d1d1f', WebkitTextFillColor: '#1d1d1f' }}
                      className="login-input w-full pr-11 pl-4 py-3.5 bg-[#f5f5f7] focus:bg-white border border-black/12 rounded-xl focus:outline-none text-sm font-medium !text-[#1d1d1f]"
                      placeholder="تکرار کلمه عبور جدید"
                    />
                  </div>
                </div>

                <div className="flex gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handleCancelForcedPasswordChange}
                    className="px-4 py-3.5 rounded-xl font-bold text-xs bg-slate-100 hover:bg-slate-200 text-stone-700 transition-colors cursor-pointer"
                  >
                    انصراف
                  </button>
                  <button
                    disabled={isChangingForcedPass}
                    type="submit"
                    className="flex-1 py-3.5 rounded-xl font-bold text-sm text-white bg-gradient-to-b from-[#0a84ff] to-[#007aff] hover:from-[#007aff] hover:to-[#0062cc] shadow-[0_6px_20px_rgba(0,122,255,0.28)] flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {isChangingForcedPass ? (
                      <>
                        <Loader2 size={18} className="animate-spin transform-gpu shrink-0" />
                        <span>لطفاً منتظر بمانید... در حال آماده‌سازی سامانه</span>
                      </>
                    ) : (
                      <span>ثبت رمز جدید و ورود به سامانه</span>
                    )}
                  </button>
                </div>
              </form>
            </>
          ) : (
            <>
              <div className="space-y-2">
                <h1 className="text-2xl sm:text-3xl font-bold text-[#1d1d1f] tracking-tight">
                  ورود به حساب کاربری
                </h1>
                <p className="text-[#6e6e73] text-xs sm:text-sm font-normal leading-relaxed">
                  جهت دسترسی به میز کار مهندسی و پرونده پروژه‌ها، مشخصات کاربری خود را وارد نمایید.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-5" autoComplete="off">
                {/* Hidden trap inputs to prevent browser autofill from populating fields */}
                <input
                  type="text"
                  name="prevent_autofill_user"
                  style={{ display: 'none' }}
                  tabIndex={-1}
                  aria-hidden="true"
                  autoComplete="off"
                />
                <input
                  type="password"
                  name="prevent_autofill_pass"
                  style={{ display: 'none' }}
                  tabIndex={-1}
                  aria-hidden="true"
                  autoComplete="new-password"
                />

                {errorMessage && (
                  <div className="bg-red-50 text-red-600 p-3.5 rounded-xl flex items-center gap-2.5 text-xs font-semibold border border-red-200 animate-fadeIn">
                    <AlertCircle size={18} className="shrink-0" />
                    <p>{errorMessage}</p>
                  </div>
                )}

                {/* Username Field */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#1d1d1f] block pr-1">
                    نام کاربری
                  </label>
                  <div className="relative group">
                    <User
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-[#8e8e93] group-focus-within:text-[#007aff] transition-colors pointer-events-none"
                      size={18}
                    />
                    <input
                      required
                      type="text"
                      name="hamyar_user_field_clean"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      style={{ color: '#1d1d1f', WebkitTextFillColor: '#1d1d1f' }}
                      className="login-input w-full pr-11 pl-4 py-3.5 bg-[#f5f5f7] hover:bg-[#efeff4] focus:bg-white border border-black/12 rounded-xl focus:outline-none transition-all text-sm font-medium !text-[#1d1d1f]"
                    />
                  </div>
                </div>

                {/* Password Field */}
                <div className="space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-semibold text-[#1d1d1f] pr-1">
                      کلمه عبور
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowForgotModal(true)}
                      className="text-xs text-[#007aff] font-semibold hover:underline cursor-pointer"
                    >
                      فراموشی کلمه عبور؟
                    </button>
                  </div>
                  <div className="relative group">
                    <Lock
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-[#8e8e93] group-focus-within:text-[#007aff] transition-colors pointer-events-none"
                      size={18}
                    />
                    <input
                      required
                      type="password"
                      name="hamyar_secret_field_clean"
                      autoComplete="new-password"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      style={{ color: '#1d1d1f', WebkitTextFillColor: '#1d1d1f' }}
                      className="login-input w-full pr-11 pl-4 py-3.5 bg-[#f5f5f7] hover:bg-[#efeff4] focus:bg-white border border-black/12 rounded-xl focus:outline-none transition-all text-sm font-medium !text-[#1d1d1f]"
                    />
                  </div>
                </div>

                {/* Submit Button */}
                <button
                  disabled={isLoading}
                  type="submit"
                  className={`w-full py-3.5 rounded-xl font-bold text-white shadow-[0_6px_20px_rgba(0,122,255,0.28),inset_0_1px_0_rgba(255,255,255,0.35)] flex items-center justify-center gap-2.5 transition-colors active:scale-[0.99] mt-3 ${
                    isLoading
                      ? 'bg-[#007aff]/85 cursor-wait'
                      : 'bg-gradient-to-b from-[#0a84ff] to-[#007aff] hover:from-[#007aff] hover:to-[#0062cc] cursor-pointer'
                  }`}
                >
                  {isLoading ? (
                    <>
                      <Loader2 size={19} className="animate-spin transform-gpu shrink-0 text-white" />
                      <span className="text-sm">لطفاً منتظر بمانید...</span>
                    </>
                  ) : (
                    <>
                      <span className="text-sm">ورود به سامانه</span>
                      <ArrowLeft size={18} />
                    </>
                  )}
                </button>

                {isLoading && (
                  <div className="bg-[#f5f5f7] border border-black/[0.08] rounded-xl p-3 space-y-2 animate-fadeIn">
                    <div className="flex items-center justify-between text-[11.5px] font-semibold text-[#1d1d1f]">
                      <div className="flex items-center gap-2">
                        <Loader2 size={14} className="animate-spin transform-gpu text-[#007aff] shrink-0" />
                        <span>{loadingText}</span>
                      </div>
                      <span className="font-mono text-[#007aff] font-bold">
                        {loadProgress.toLocaleString('fa-IR')}٪
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-black/[0.08] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-l from-[#0a84ff] to-[#007aff] rounded-full transition-all duration-200 ease-out"
                        style={{ width: `${Math.max(8, loadProgress)}%` }}
                      />
                    </div>
                  </div>
                )}
              </form>
            </>
          )}

          {/* Security Notice */}
          <div className="pt-4 border-t border-black/[0.06] flex items-center gap-2.5 text-[11.5px] text-[#6e6e73]">
            <ShieldCheck size={17} className="text-[#007aff] shrink-0" />
            <span>کلیه نشست‌های کاربری و تبادل اسناد تحت پروتکل امنیتی سازمان ثبت و رهگیری می‌شوند.</span>
          </div>
        </div>

        {/* Footer Copyright & About Us Link */}
        <div className="flex items-center justify-between text-[11px] text-[#8e8e93] pt-4 border-t border-black/[0.06]">
          <span>© ۱۴۰۵ سامانه جامع مدیریت و کنترل پروژه همیار</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowAboutModal(true)}
              className="text-[#007aff] hover:underline font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Info size={13} />
              <span>درباره ما و ارتباط با توسعه‌دهنده</span>
            </button>
            <span className="font-mono" dir="ltr">v0.0.1</span>
          </div>
        </div>
      </div>

      {/* LEFT HALF (7 Columns on Large Screens): Software Description & Executive Showcase */}
      <div className="hidden lg:flex lg:col-span-7 h-full relative overflow-hidden bg-gradient-to-br from-[#0b132b] via-[#0f172a] to-[#111c3a] text-white flex-col justify-center p-12 xl:p-16">
        {/* Lightweight Radial Ambient Glows & Subtle Grid (Zero heavy GPU blur filters) */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage:
              'radial-gradient(circle at 12% 14%, rgba(10,132,255,0.34) 0%, transparent 45%), radial-gradient(circle at 52% 52%, rgba(56,189,248,0.22) 0%, transparent 50%), radial-gradient(circle at 88% 88%, rgba(99,102,241,0.30) 0%, transparent 48%), radial-gradient(circle at 80% 24%, rgba(34,211,238,0.16) 0%, transparent 32%)',
          }}
        />
        <div
          className="absolute inset-0 pointer-events-none opacity-[0.11]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(148,163,184,0.45) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.45) 1px, transparent 1px)',
            backgroundSize: '36px 36px',
          }}
        />

        {/* Center Hero Description & Module Architecture Grid */}
        <div className="relative z-10 my-auto space-y-8 max-w-3xl">
          <div className="space-y-4">
            <h2 className="text-3xl xl:text-4xl font-bold tracking-tight leading-snug text-white">
              مرکز فرماندهی و مدیریت جامع
              <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-l from-sky-400 via-blue-400 to-indigo-300">
                پروژه‌های عمرانی، صنعتی و زیربنایی
              </span>
            </h2>
            <p className="text-slate-300 text-sm xl:text-base leading-relaxed font-normal max-w-2xl">
              سامانه همیار کلیه فرآیندهای چرخه حیات پروژه از مرحله ثبت قرارداد، برآورد اولیه و برنامه زمان‌بندی مبنا تا رسیدگی به صورت‌وضعیت‌ها، کنترل کیفیت کارگاهی و آرشیو مدارک مهندسی را در یک محیط یکپارچه، دقیق و بلادرنگ متمرکز می‌سازد.
            </p>
          </div>

          {/* 2x2 Frosted Glass Feature Cards Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {modulesShowcase.map((item, idx) => (
              <div
                key={idx}
                className="p-5 rounded-2xl bg-white/[0.08] hover:bg-white/[0.13] border border-white/20 shadow-[0_8px_24px_rgba(2,6,23,0.24),inset_0_1px_0_rgba(255,255,255,0.18)] transition-colors flex items-start gap-4"
              >
                <div className="w-11 h-11 rounded-xl bg-white/[0.11] border border-sky-300/35 flex items-center justify-center text-sky-300 shrink-0 mt-0.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]">
                  {item.icon}
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-white">{item.title}</h3>
                  <p className="text-xs text-slate-200/90 leading-relaxed font-normal">
                    {item.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-md"
            onClick={() => setShowForgotModal(false)}
          />
          <div className="relative w-full max-w-md bg-[#f5f5f7] rounded-[22px] shadow-[0_30px_80px_rgba(0,0,0,0.5)] border border-white/70 overflow-hidden animate-scaleIn text-[#1d1d1f]">
            <div className="px-6 py-4 bg-white/90 border-b border-black/10 flex justify-between items-center">
              <h3 className="text-sm font-bold text-[#1d1d1f]">بازیابی کلمه عبور حساب کاربری</h3>
              <button
                type="button"
                onClick={() => setShowForgotModal(false)}
                className="px-2.5 py-1 rounded-lg bg-black/5 hover:bg-black/10 text-xs font-semibold text-[#1d1d1f] cursor-pointer"
              >
                بستن
              </button>
            </div>

            <div className="p-6">
              <form onSubmit={handleForgotSubmit} className="space-y-3.5">
                {forgotError && (
                  <div className="bg-red-50 text-red-600 p-3 rounded-xl text-xs font-semibold border border-red-200 flex items-center gap-2">
                    <AlertCircle size={16} />
                    {forgotError}
                  </div>
                )}
                {forgotSuccess && (
                  <div className="bg-emerald-50 text-emerald-700 p-3 rounded-xl text-xs font-semibold border border-emerald-200 flex items-center gap-2">
                    <ShieldCheck size={16} />
                    {forgotSuccess}
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#6e6e73] pr-1">
                    نام کاربری
                  </label>
                  <input
                    required
                    type="text"
                    value={forgotData.username}
                    onChange={(e) =>
                      setForgotData({ ...forgotData, username: e.target.value })
                    }
                    style={{ color: '#1d1d1f', WebkitTextFillColor: '#1d1d1f' }}
                    className="login-input w-full px-3.5 py-2.5 bg-white border border-black/15 rounded-xl text-xs font-semibold !text-[#1d1d1f]"
                    placeholder="نام کاربری خود را وارد نمایید"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#6e6e73] pr-1">
                    نام و نام خانوادگی کامل
                  </label>
                  <input
                    required
                    type="text"
                    value={forgotData.fullName}
                    onChange={(e) =>
                      setForgotData({ ...forgotData, fullName: e.target.value })
                    }
                    style={{ color: '#1d1d1f', WebkitTextFillColor: '#1d1d1f' }}
                    className="login-input w-full px-3.5 py-2.5 bg-white border border-black/15 rounded-xl text-xs font-semibold !text-[#1d1d1f]"
                    placeholder="مطابق با اطلاعات ثبت شده در سامانه"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#6e6e73] pr-1">
                    کد امنیتی دو مرحله‌ای
                  </label>
                  <input
                    required
                    type="text"
                    value={forgotData.securityCode}
                    onChange={(e) =>
                      setForgotData({ ...forgotData, securityCode: e.target.value })
                    }
                    style={{ color: '#1d1d1f', WebkitTextFillColor: '#1d1d1f' }}
                    className="login-input w-full px-3.5 py-2.5 bg-white border border-black/15 rounded-xl text-xs font-semibold text-center dir-ltr !text-[#1d1d1f]"
                    placeholder="کد امنیتی ثبت شده توسط مدیر"
                  />
                </div>

                <div className="space-y-1 pt-2 border-t border-black/10">
                  <label className="text-xs font-semibold text-[#6e6e73] pr-1">
                    کلمه عبور جدید
                  </label>
                  <input
                    required
                    type="password"
                    value={forgotData.newPass}
                    onChange={(e) =>
                      setForgotData({ ...forgotData, newPass: e.target.value })
                    }
                    style={{ color: '#1d1d1f', WebkitTextFillColor: '#1d1d1f' }}
                    className="login-input w-full px-3.5 py-2.5 bg-white border border-black/15 rounded-xl text-xs font-semibold !text-[#1d1d1f]"
                    placeholder="کلمه عبور جدید را وارد نمایید"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#6e6e73] pr-1">
                    تکرار کلمه عبور جدید
                  </label>
                  <input
                    required
                    type="password"
                    value={forgotData.confirmPass}
                    onChange={(e) =>
                      setForgotData({ ...forgotData, confirmPass: e.target.value })
                    }
                    style={{ color: '#1d1d1f', WebkitTextFillColor: '#1d1d1f' }}
                    className="login-input w-full px-3.5 py-2.5 bg-white border border-black/15 rounded-xl text-xs font-semibold !text-[#1d1d1f]"
                    placeholder="تکرار کلمه عبور جدید را وارد نمایید"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-3 bg-[#007aff] hover:bg-[#0062cc] text-white rounded-xl font-bold text-xs shadow-md transition-all active:scale-95 mt-2 cursor-pointer"
                >
                  ثبت و تغییر کلمه عبور
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* About Us Modal */}
      {showAboutModal && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center p-4 animate-fadeIn"
          dir="rtl"
        >
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-md"
            onClick={() => setShowAboutModal(false)}
          />
          <div className="relative w-full max-w-lg bg-[#f5f5f7] rounded-[24px] shadow-[0_30px_80px_rgba(0,0,0,0.5)] p-6 md:p-7 border border-white/80 animate-scaleIn space-y-5 text-[#1d1d1f]">
            {/* Modal Header */}
            <div className="flex justify-between items-center pb-4 border-b border-black/10">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-[14px] bg-gradient-to-b from-[#0a84ff] to-[#0062cc] text-white flex items-center justify-center font-bold text-xl shadow-[0_6px_16px_rgba(0,122,255,0.3)]">
                  H
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#1d1d1f]">
                    درباره ما • سامانه جامع مدیریت و کنترل پروژه همیار
                  </h3>
                  <span className="text-xs font-semibold text-[#007aff] block mt-0.5">
                    نسخه <span className="font-mono" dir="ltr">v0.0.1</span>
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAboutModal(false)}
                className="p-2 hover:bg-black/5 rounded-xl transition-colors text-[#6e6e73] hover:text-[#1d1d1f] cursor-pointer"
                title="بستن"
              >
                <X size={18} />
              </button>
            </div>

            {/* Software Overview */}
            <div className="bg-white p-4 rounded-2xl border border-black/[0.08] text-xs text-[#1d1d1f] leading-relaxed space-y-2 shadow-2xs">
              <p className="font-bold text-[#1d1d1f] flex items-center gap-1.5 text-xs">
                <Building2 size={16} className="text-[#007aff]" />
                معرفی سامانه:
              </p>
              <p className="text-justify text-[#3a3a3c] leading-relaxed">
                سامانه جامع همیار، راهکار مدرن، استاندارد و یکپارچه برای برنامه‌ریزی و کنترل پروژه، مدیریت پیمان‌ها و قراردادها، محاسبات دفتر فنی، رسیدگی به صورت‌وضعیت‌ها و تعدیل، مکاتبات رسمی، آرشیو فنی و مهندسی (DCC)، کنترل کیفیت کارگاهی (QC) و پایش جامع ایمنی، بهداشت و محیط‌زیست (HSE) ویژه کارفرمایان، مهندسین مشاور و پیمانکاران اجرایی می‌باشد.
              </p>
            </div>

            {/* Developer & Contact Information */}
            <div className="bg-white p-4 rounded-2xl border border-black/[0.08] space-y-2.5 text-xs shadow-2xs">
              <div className="flex items-center gap-2 text-[#1d1d1f] font-bold text-xs mb-1">
                <Code size={16} className="text-[#007aff]" />
                <span>مشخصات طراح و توسعه‌دهنده و راه‌های ارتباطی:</span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 p-2.5 bg-[#f5f5f7] rounded-xl border border-black/[0.06]">
                <span className="font-semibold text-[#6e6e73]">نام توسعه‌دهنده:</span>
                <div className="text-right sm:text-left">
                  <div className="font-bold text-[#1d1d1f] text-xs">
                    مصطفی نصراله نژادقمی
                  </div>
                  <div className="text-[11px] font-medium text-[#6e6e73] mt-0.5">
                    کارشناس ارشد عمران-مهندسی و مدیریت ساخت
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-[#f5f5f7] rounded-xl border border-black/[0.06]">
                <span className="font-semibold text-[#6e6e73] flex items-center gap-1.5">
                  <Mail size={14} className="text-[#007aff]" /> پست الکترونیکی:
                </span>
                <a
                  href="mailto:mostafa.nasrollahnejad@gmail.com"
                  className="font-mono font-bold text-[#007aff] hover:underline text-xs"
                  dir="ltr"
                >
                  mostafa.nasrollahnejad@gmail.com
                </a>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-[#f5f5f7] rounded-xl border border-black/[0.06]">
                <span className="font-semibold text-[#6e6e73] flex items-center gap-1.5">
                  <Phone size={14} className="text-emerald-600" /> شماره تماس و پشتیبانی:
                </span>
                <a
                  href="tel:09118922979"
                  className="font-mono font-bold text-emerald-600 hover:underline text-xs tracking-wider"
                  dir="ltr"
                >
                  09118922979
                </a>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowAboutModal(false)}
              className="w-full py-3 bg-gradient-to-b from-[#0a84ff] to-[#007aff] hover:from-[#007aff] hover:to-[#0062cc] text-white rounded-xl font-bold text-xs shadow-[0_4px_14px_rgba(0,122,255,0.28)] transition-all active:scale-95 cursor-pointer"
            >
              بستن پنجره
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Login;
