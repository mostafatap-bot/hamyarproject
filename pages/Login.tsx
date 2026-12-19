import React, { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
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
  Sun,
  Moon,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { SystemAdminService } from '../services/systemAdminService';
import { DatabaseBackupService } from '../services/databaseBackupService';
import { GlobalCacheService } from '../services/globalCacheService';
import {
  warmUpCoreCache,
  startBackgroundCacheWarmup,
  resetAppHydrationState,
} from '../services/appCacheBootstrap';
import {
  preloadCoreModules,
  startBackgroundModulePreload,
} from '../src/utils/appModuleLoader';
import { getSavedThemeMode, setSavedThemeMode } from '../src/utils/theme';
import {
  Button,
  FormField,
  Input,
  MotionModal,
  MotionFormContainer,
  BUTTON_TAP_EFFECT,
  SPRING_UNIFIED,
  appToast,
} from '../components/ui';

interface LoginProps {
  onLogin: () => void;
}

interface LoginFormValues {
  username: string;
  password: string;
}

interface ForcedPassFormValues {
  newAdminPass: string;
  confirmAdminPass: string;
}

interface ForgotPassFormValues {
  username: string;
  fullName: string;
  securityCode: string;
  newPass: string;
  confirmPass: string;
}

const Login: React.FC<LoginProps> = ({ onLogin }) => {
  const [isLoading, setIsLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('لطفاً منتظر بمانید...');
  const [loadProgress, setLoadProgress] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState('');
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');
  const [isResettingPass, setIsResettingPass] = useState(false);
  const [mustChangePassMode, setMustChangePassMode] = useState(false);
  const [currentTempPass, setCurrentTempPass] = useState('');
  const [forcePassError, setForcePassError] = useState('');
  const [isChangingForcedPass, setIsChangingForcedPass] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => getSavedThemeMode() === 'dark');

  const loginForm = useForm<LoginFormValues>({
    defaultValues: { username: '', password: '' },
    mode: 'onSubmit',
  });

  const forcedPassForm = useForm<ForcedPassFormValues>({
    defaultValues: { newAdminPass: '', confirmAdminPass: '' },
    mode: 'onSubmit',
  });

  const forgotForm = useForm<ForgotPassFormValues>({
    defaultValues: {
      username: '',
      fullName: '',
      securityCode: '',
      newPass: '',
      confirmPass: '',
    },
    mode: 'onSubmit',
  });

  useEffect(() => {
    loginForm.reset({ username: '', password: '' });
    const savedError = localStorage.getItem('login_error');
    if (savedError) {
      setErrorMessage(savedError);
      localStorage.removeItem('login_error');
    }
    const handleModeSync = (e: any) => {
      if (e?.detail?.mode) {
        setIsDarkMode(e.detail.mode === 'dark');
      } else {
        setIsDarkMode(getSavedThemeMode() === 'dark');
      }
    };
    window.addEventListener('hamyar_theme_mode_changed', handleModeSync);
    return () => window.removeEventListener('hamyar_theme_mode_changed', handleModeSync);
  }, []);

  const handleToggleTheme = () => {
    const next = isDarkMode ? 'light' : 'dark';
    setIsDarkMode(next === 'dark');
    setSavedThemeMode(next);
  };

  const handleForgotSubmit = async (values: ForgotPassFormValues) => {
    setForgotError('');
    setForgotSuccess('');
    setIsResettingPass(true);
    try {
      await SystemAdminService.verifyAndResetPassword(
        values.username.trim(),
        values.fullName.trim(),
        values.securityCode.trim(),
        values.newPass
      );
      setForgotSuccess('کلمه عبور با موفقیت تغییر کرد. اکنون می‌توانید وارد شوید.');
      appToast.success('کلمه عبور با موفقیت بازیابی و تغییر یافت.');
      setTimeout(() => {
        setShowForgotModal(false);
        forgotForm.reset();
        setForgotSuccess('');
      }, 1800);
    } catch (err: any) {
      const msg = err?.message || 'خطایی در بازیابی کلمه عبور رخ داد.';
      setForgotError(msg);
      appToast.error(msg);
    } finally {
      setIsResettingPass(false);
    }
  };

  const handleForcePasswordChangeSubmit = async (values: ForcedPassFormValues) => {
    setForcePassError('');
    setIsChangingForcedPass(true);
    try {
      const res = await DatabaseBackupService.changePasswordOnServer(currentTempPass, values.newAdminPass);
      if (!res.success) {
        const msg = res.error || 'خطا در تغییر کلمه عبور.';
        setForcePassError(msg);
        appToast.error(msg);
        return;
      }
      sessionStorage.removeItem('hamyar_must_change_password');
      DatabaseBackupService.clearDirtyKeys();
      GlobalCacheService.clearAll();
      resetAppHydrationState();
      await Promise.all([
        DatabaseBackupService.pullFromServer('OVERWRITE').catch(() => {}),
        preloadCoreModules('dashboard'),
      ]);
      await warmUpCoreCache();
      startBackgroundCacheWarmup(900);
      startBackgroundModulePreload(1500);
      setCurrentTempPass('');
      forcedPassForm.reset();
      setMustChangePassMode(false);
      appToast.success('کلمه عبور جدید ثبت شد. خوش آمدید!');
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
    forcedPassForm.reset();
    setForcePassError('');
  };

  const handleSubmit = async (values: LoginFormValues) => {
    setErrorMessage('');
    const cleanInputUsername = values.username.trim();
    const password = values.password;

    setIsLoading(true);
    setLoadProgress(5);
    setLoadingText('لطفاً منتظر بمانید... در حال احراز هویت');
    // Yield one frame so the spinning loader paints immediately before network/storage work
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    try {
      const res = await DatabaseBackupService.loginWithServer(cleanInputUsername, password);
      if (!res.success || !res.user) {
        const errMsg = res.error || 'نام کاربری یا کلمه عبور اشتباه است.';
        setErrorMessage(errMsg);
        appToast.error(errMsg);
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

      setLoadProgress(20);
      setLoadingText('لطفاً منتظر بمانید... در حال همگام‌سازی اطلاعات و آماده‌سازی میز کار');
      // Clear any previous user's cache, then pull authoritative server snapshot AND preload Dashboard in parallel
      DatabaseBackupService.clearDirtyKeys();
      GlobalCacheService.clearAll();
      resetAppHydrationState();
      if (res.mustChangePassword) {
        await DatabaseBackupService.pullFromServer('OVERWRITE').catch(() => {});
      } else {
        await Promise.all([
          DatabaseBackupService.pullFromServer('OVERWRITE').catch(() => {}),
          preloadCoreModules('dashboard', (percent) => {
            const mapped = Math.min(70, Math.max(20, Math.round(20 + percent * 0.5)));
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
        loginForm.setValue('password', '');
        setMustChangePassMode(true);
        appToast.warning('تغییر کلمه عبور پیش‌فرض پیش از ورود الزامی است.');
        return;
      }

      // Warm only the minimal core caches required for immediate Dashboard entry;
      // remaining modules and operational caches warm gently in the background.
      setLoadingText('لطفاً منتظر بمانید... در حال آماده‌سازی داده‌های پایه');
      await warmUpCoreCache((cachePercent, stageLabel) => {
        const mapped = Math.min(100, Math.max(70, Math.round(70 + cachePercent * 0.3)));
        setLoadProgress(mapped);
        if (stageLabel) {
          setLoadingText(`لطفاً منتظر بمانید... ${stageLabel}`);
        }
      });

      setLoadProgress(100);
      sessionStorage.removeItem('hamyar_must_change_password');
      loginForm.reset({ username: '', password: '' });
      appToast.success(`خوش آمدید، ${loggedUser.fullName || loggedUser.username}`);
      startBackgroundCacheWarmup(900);
      startBackgroundModulePreload(1500);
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
      className="relative min-h-screen lg:h-screen w-screen overflow-x-hidden lg:overflow-hidden grid grid-cols-1 lg:grid-cols-12 bg-sidebar text-foreground select-none transition-colors duration-200"
      dir="rtl"
    >
      {/* RIGHT HALF (5 Columns on Large Screens): Login Form Panel */}
      <div className="relative lg:col-span-5 min-h-screen lg:h-full flex flex-col justify-between px-6 sm:px-12 xl:px-16 py-8 bg-background border-l border-border z-10 overflow-y-auto">
        {/* Top Brand Header + Theme Switcher */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-primary text-primary-foreground flex items-center justify-center font-bold text-base">
              H
            </div>
            <div>
              <span className="text-sm sm:text-base font-semibold text-foreground tracking-tight block">
                سامانه جامع همیار
              </span>
              <span className="text-[11px] font-normal text-muted-foreground block">
                مدیریت و کنترل هوشمند پروژه‌های عمرانی
              </span>
            </div>
          </div>

          {/* Dark / Light Mode Toggle */}
          <motion.button
            type="button"
            whileTap={BUTTON_TAP_EFFECT}
            transition={SPRING_UNIFIED}
            onClick={handleToggleTheme}
            aria-label={isDarkMode ? 'تغییر به حالت روشن' : 'تغییر به حالت تاریک'}
            title={isDarkMode ? 'حالت روشن' : 'حالت تاریک'}
            className="h-8 px-2.5 rounded-lg border border-border bg-card hover:bg-accent text-foreground flex items-center gap-2 text-xs font-medium transition-colors cursor-pointer"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={isDarkMode ? 'sun' : 'moon'}
                initial={{ opacity: 0, rotate: -45, scale: 0.8 }}
                animate={{ opacity: 1, rotate: 0, scale: 1 }}
                exit={{ opacity: 0, rotate: 45, scale: 0.8 }}
                transition={SPRING_UNIFIED}
                className="flex items-center"
              >
                {isDarkMode ? <Sun size={14} strokeWidth={1.5} /> : <Moon size={14} strokeWidth={1.5} />}
              </motion.span>
            </AnimatePresence>
            <span className="hidden sm:inline">{isDarkMode ? 'روشن' : 'تاریک'}</span>
          </motion.button>
        </div>

        {/* Center Login Form Workspace */}
        <MotionFormContainer className="w-full max-w-[400px] mx-auto my-auto py-8 space-y-6">
          {mustChangePassMode ? (
            <>
              <div className="space-y-2.5">
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 text-xs font-medium">
                  <ShieldCheck size={14} strokeWidth={1.5} />
                  <span>الزام امنیتی تغییر رمز عبور پیش‌فرض</span>
                </div>
                <h1 className="text-2xl font-semibold text-foreground tracking-tight">
                  تنظیم کلمه عبور جدید مدیر کل
                </h1>
                <p className="text-muted-foreground text-xs sm:text-sm font-normal leading-relaxed">
                  به دلیل استفاده از کلمه عبور پیش‌فرض اولیه، برای ورود به محیط عملیاتی سامانه لازم است ابتدا یک کلمه عبور امن جدید (حداقل ۶ کاراکتر) تعیین نمایید.
                </p>
              </div>

              <form
                noValidate
                onSubmit={forcedPassForm.handleSubmit(handleForcePasswordChangeSubmit)}
                className="space-y-4"
                autoComplete="off"
              >
                {forcePassError && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-destructive/10 text-destructive p-3 rounded-lg flex items-center gap-2.5 text-xs font-medium border border-destructive/20"
                  >
                    <AlertCircle size={15} strokeWidth={1.5} className="shrink-0" />
                    <p>{forcePassError}</p>
                  </motion.div>
                )}

                <FormField
                  label="کلمه عبور جدید"
                  htmlFor="forced-new-pass"
                  required
                  hint="حداقل ۶ کاراکتر و متفاوت از مقدار پیش‌فرض"
                  error={forcedPassForm.formState.errors.newAdminPass?.message}
                >
                  <Input
                    id="forced-new-pass"
                    type="password"
                    autoComplete="new-password"
                    placeholder="کلمه عبور امن جدید را وارد نمایید"
                    hasError={Boolean(forcedPassForm.formState.errors.newAdminPass)}
                    startIcon={<Lock size={15} strokeWidth={1.5} />}
                    className="h-10 text-sm"
                    {...forcedPassForm.register('newAdminPass', {
                      required: 'وارد کردن کلمه عبور جدید الزامی است.',
                      minLength: {
                        value: 6,
                        message: 'کلمه عبور جدید باید حداقل ۶ کاراکتر باشد.',
                      },
                      validate: (val) =>
                        val !== 'admin' || 'کلمه عبور جدید نمی‌تواند مقدار پیش‌فرض admin باشد.',
                    })}
                  />
                </FormField>

                <FormField
                  label="تکرار کلمه عبور جدید"
                  htmlFor="forced-confirm-pass"
                  required
                  error={forcedPassForm.formState.errors.confirmAdminPass?.message}
                >
                  <Input
                    id="forced-confirm-pass"
                    type="password"
                    autoComplete="new-password"
                    placeholder="تکرار کلمه عبور جدید را وارد نمایید"
                    hasError={Boolean(forcedPassForm.formState.errors.confirmAdminPass)}
                    startIcon={<Lock size={15} strokeWidth={1.5} />}
                    className="h-10 text-sm"
                    {...forcedPassForm.register('confirmAdminPass', {
                      required: 'تکرار کلمه عبور جدید الزامی است.',
                      validate: (val) =>
                        val === forcedPassForm.getValues('newAdminPass') ||
                        'تکرار کلمه عبور جدید مطابقت ندارد.',
                    })}
                  />
                </FormField>

                <div className="flex gap-2.5 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={handleCancelForcedPasswordChange}
                    disabled={isChangingForcedPass}
                  >
                    انصراف
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    isLoading={isChangingForcedPass}
                    loadingText="در حال آماده‌سازی سامانه..."
                    className="flex-1"
                  >
                    ثبت رمز جدید و ورود به سامانه
                  </Button>
                </div>
              </form>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <h1 className="text-2xl sm:text-3xl font-semibold text-foreground tracking-tight">
                  ورود به حساب کاربری
                </h1>
                <p className="text-muted-foreground text-xs sm:text-sm font-normal leading-relaxed">
                  جهت دسترسی به میز کار مهندسی و پرونده پروژه‌ها، مشخصات کاربری خود را وارد نمایید.
                </p>
              </div>

              <form
                noValidate
                onSubmit={loginForm.handleSubmit(handleSubmit)}
                className="space-y-4"
                autoComplete="off"
              >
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
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-destructive/10 text-destructive p-3 rounded-lg flex items-center gap-2.5 text-xs font-medium border border-destructive/20"
                  >
                    <AlertCircle size={15} strokeWidth={1.5} className="shrink-0" />
                    <p>{errorMessage}</p>
                  </motion.div>
                )}

                {/* Username Field */}
                <FormField
                  label="نام کاربری"
                  htmlFor="login-username"
                  required
                  error={loginForm.formState.errors.username?.message}
                >
                  <Input
                    id="login-username"
                    type="text"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    placeholder="نام کاربری خود را وارد نمایید"
                    hasError={Boolean(loginForm.formState.errors.username)}
                    startIcon={<User size={15} strokeWidth={1.5} />}
                    className="h-10 text-sm"
                    {...loginForm.register('username', {
                      required: 'وارد کردن نام کاربری الزامی است.',
                      validate: (val) => val.trim().length > 0 || 'نام کاربری نمی‌تواند خالی باشد.',
                    })}
                  />
                </FormField>

                {/* Password Field */}
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <label
                      htmlFor="login-password"
                      className="text-xs font-medium text-foreground"
                    >
                      کلمه عبور <span className="text-destructive mr-0.5 font-bold">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowForgotModal(true)}
                      className="text-xs font-medium text-muted-foreground hover:text-foreground hover:underline cursor-pointer transition-colors"
                    >
                      فراموشی کلمه عبور؟
                    </button>
                  </div>
                  <FormField error={loginForm.formState.errors.password?.message}>
                    <Input
                      id="login-password"
                      type="password"
                      autoComplete="new-password"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      placeholder="کلمه عبور حساب کاربری"
                      hasError={Boolean(loginForm.formState.errors.password)}
                      startIcon={<Lock size={15} strokeWidth={1.5} />}
                      className="h-10 text-sm"
                      {...loginForm.register('password', {
                        required: 'وارد کردن کلمه عبور الزامی است.',
                      })}
                    />
                  </FormField>
                </div>

                {/* Submit Button */}
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  isLoading={isLoading}
                  loadingText="لطفاً منتظر بمانید..."
                  rightIcon={<ArrowLeft size={16} strokeWidth={1.5} />}
                  className="mt-2"
                >
                  ورود به سامانه
                </Button>

                {isLoading && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-muted/40 border border-border rounded-xl p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between text-[11.5px] font-medium text-foreground">
                      <div className="flex items-center gap-2">
                        <Loader2 size={14} strokeWidth={1.5} className="animate-spin transform-gpu shrink-0 text-muted-foreground" />
                        <span>{loadingText}</span>
                      </div>
                      <span className="font-mono font-semibold tabular-nums text-foreground">
                        {loadProgress.toLocaleString('fa-IR')}٪
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                      <div
                        className="h-full bg-foreground rounded-full transition-all duration-200 ease-out"
                        style={{ width: `${Math.max(8, loadProgress)}%` }}
                      />
                    </div>
                  </motion.div>
                )}
              </form>
            </>
          )}

          {/* Security Notice */}
          <div className="pt-4 border-t border-border flex items-center gap-2.5 text-[11.5px] text-muted-foreground">
            <ShieldCheck size={16} strokeWidth={1.5} className="shrink-0 text-foreground" />
            <span>کلیه نشست‌های کاربری و تبادل اسناد تحت پروتکل امنیتی سازمان ثبت و رهگیری می‌شوند.</span>
          </div>
        </MotionFormContainer>

        {/* Footer Copyright & About Us Link */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground pt-4 border-t border-border">
          <span>© ۱۴۰۵ سامانه جامع مدیریت و کنترل پروژه همیار</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowAboutModal(true)}
              className="hover:underline font-medium text-foreground flex items-center gap-1 cursor-pointer"
            >
              <Info size={13} strokeWidth={1.5} />
              <span>درباره ما و ارتباط با توسعه‌دهنده</span>
            </button>
            <span className="font-mono tabular-nums text-muted-foreground" dir="ltr">v0.0.1</span>
          </div>
        </div>
      </div>

      {/* LEFT HALF (7 Columns on Large Screens): Monochrome Executive Showcase */}
      <div className="hidden lg:flex lg:col-span-7 h-full relative overflow-hidden bg-sidebar text-foreground flex-col justify-center p-12 xl:p-16">
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none opacity-40 dark:opacity-20"
          style={{
            backgroundImage:
              'linear-gradient(to right, hsl(var(--border)) 1px, transparent 1px), linear-gradient(to bottom, hsl(var(--border)) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />

        {/* Center Hero Description & Monochrome Feature Architecture Grid */}
        <div className="relative z-10 my-auto space-y-8 max-w-3xl">
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={SPRING_UNIFIED}
            className="space-y-4"
          >
            <h2 className="text-3xl xl:text-4xl font-semibold tracking-tight leading-snug text-foreground">
              مرکز فرماندهی و مدیریت جامع
              <br />
              <span className="text-muted-foreground">
                پروژه‌های عمرانی، صنعتی و زیربنایی
              </span>
            </h2>
            <p className="text-muted-foreground text-sm xl:text-base leading-relaxed font-normal max-w-2xl">
              سامانه همیار کلیه فرآیندهای چرخه حیات پروژه از مرحله ثبت قرارداد، برآورد اولیه و برنامه زمان‌بندی مبنا تا رسیدگی به صورت‌وضعیت‌ها، کنترل کیفیت کارگاهی و آرشیو مدارک مهندسی را در یک محیط یکپارچه، دقیق و بلادرنگ متمرکز می‌سازد.
            </p>
          </motion.div>

          {/* 2x2 Flat Monochrome Feature Cards Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
            {modulesShowcase.map((item, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...SPRING_UNIFIED, delay: 0.04 + idx * 0.04 }}
                className="p-4 rounded-xl bg-card border border-border hover:border-foreground/20 transition-colors flex items-start gap-3.5"
              >
                <div className="w-9 h-9 rounded-lg bg-muted border border-border flex items-center justify-center text-foreground shrink-0 mt-0.5">
                  {item.icon}
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-foreground tracking-tight">{item.title}</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed font-normal">
                    {item.desc}
                  </p>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </div>

      {/* Forgot Password Modal */}
      <MotionModal
        isOpen={showForgotModal}
        onClose={() => {
          if (isResettingPass) return;
          setShowForgotModal(false);
          setForgotError('');
          setForgotSuccess('');
          forgotForm.reset();
        }}
        maxWidthClass="max-w-md"
        overlayClassName="z-[100]"
        className="overflow-hidden text-card-foreground"
      >
        <div className="px-5 py-4 border-b border-border flex justify-between items-center">
          <h3 className="text-sm font-semibold text-foreground">بازیابی کلمه عبور حساب کاربری</h3>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => {
              setShowForgotModal(false);
              setForgotError('');
              setForgotSuccess('');
              forgotForm.reset();
            }}
            disabled={isResettingPass}
            className="h-8 w-8"
            title="بستن"
          >
            <X size={16} strokeWidth={1.5} />
          </Button>
        </div>

        <div className="p-5">
          <MotionFormContainer>
            <form
              noValidate
              onSubmit={forgotForm.handleSubmit(handleForgotSubmit)}
              className="space-y-3.5"
            >
              {forgotError && (
                <div className="bg-destructive/10 text-destructive p-3 rounded-lg text-xs font-medium border border-destructive/20 flex items-center gap-2">
                  <AlertCircle size={15} strokeWidth={1.5} className="shrink-0" />
                  <span>{forgotError}</span>
                </div>
              )}
              {forgotSuccess && (
                <div className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 p-3 rounded-lg text-xs font-medium border border-emerald-500/20 flex items-center gap-2">
                  <ShieldCheck size={15} strokeWidth={1.5} className="shrink-0" />
                  <span>{forgotSuccess}</span>
                </div>
              )}

              <FormField
                label="نام کاربری"
                htmlFor="forgot-username"
                required
                error={forgotForm.formState.errors.username?.message}
              >
                <Input
                  id="forgot-username"
                  type="text"
                  placeholder="نام کاربری خود را وارد نمایید"
                  hasError={Boolean(forgotForm.formState.errors.username)}
                  {...forgotForm.register('username', {
                    required: 'وارد کردن نام کاربری الزامی است.',
                  })}
                />
              </FormField>

              <FormField
                label="نام و نام خانوادگی کامل"
                htmlFor="forgot-fullname"
                required
                error={forgotForm.formState.errors.fullName?.message}
              >
                <Input
                  id="forgot-fullname"
                  type="text"
                  placeholder="مطابق با اطلاعات ثبت شده در سامانه"
                  hasError={Boolean(forgotForm.formState.errors.fullName)}
                  {...forgotForm.register('fullName', {
                    required: 'وارد کردن نام و نام خانوادگی الزامی است.',
                  })}
                />
              </FormField>

              <FormField
                label="کد امنیتی دو مرحله‌ای"
                htmlFor="forgot-security-code"
                required
                error={forgotForm.formState.errors.securityCode?.message}
              >
                <Input
                  id="forgot-security-code"
                  type="text"
                  placeholder="کد امنیتی ثبت شده توسط مدیر"
                  className="text-center"
                  dir="ltr"
                  hasError={Boolean(forgotForm.formState.errors.securityCode)}
                  {...forgotForm.register('securityCode', {
                    required: 'ورود کد امنیتی دو مرحله‌ای الزامی است.',
                  })}
                />
              </FormField>

              <div className="pt-2 border-t border-border space-y-3.5">
                <FormField
                  label="کلمه عبور جدید"
                  htmlFor="forgot-new-pass"
                  required
                  hint="حداقل ۴ کاراکتر"
                  error={forgotForm.formState.errors.newPass?.message}
                >
                  <Input
                    id="forgot-new-pass"
                    type="password"
                    placeholder="کلمه عبور جدید را وارد نمایید"
                    hasError={Boolean(forgotForm.formState.errors.newPass)}
                    {...forgotForm.register('newPass', {
                      required: 'وارد کردن کلمه عبور جدید الزامی است.',
                      minLength: {
                        value: 4,
                        message: 'کلمه عبور باید حداقل ۴ کاراکتر باشد.',
                      },
                    })}
                  />
                </FormField>

                <FormField
                  label="تکرار کلمه عبور جدید"
                  htmlFor="forgot-confirm-pass"
                  required
                  error={forgotForm.formState.errors.confirmPass?.message}
                >
                  <Input
                    id="forgot-confirm-pass"
                    type="password"
                    placeholder="تکرار کلمه عبور جدید را وارد نمایید"
                    hasError={Boolean(forgotForm.formState.errors.confirmPass)}
                    {...forgotForm.register('confirmPass', {
                      required: 'تکرار کلمه عبور جدید الزامی است.',
                      validate: (val) =>
                        val === forgotForm.getValues('newPass') ||
                        'تکرار کلمه عبور مطابقت ندارد.',
                    })}
                  />
                </FormField>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setShowForgotModal(false);
                    setForgotError('');
                    setForgotSuccess('');
                    forgotForm.reset();
                  }}
                  disabled={isResettingPass}
                >
                  انصراف
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={isResettingPass}
                  loadingText="در حال ثبت..."
                >
                  ثبت و تغییر کلمه عبور
                </Button>
              </div>
            </form>
          </MotionFormContainer>
        </div>
      </MotionModal>

      {/* About Us Modal */}
      <MotionModal
        isOpen={showAboutModal}
        onClose={() => setShowAboutModal(false)}
        maxWidthClass="max-w-lg"
        overlayClassName="z-[110]"
        className="p-5 md:p-6 space-y-5 text-card-foreground"
      >
        {/* Modal Header */}
        <div className="flex justify-between items-center pb-4 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary text-primary-foreground flex items-center justify-center font-bold text-base">
              H
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-foreground tracking-tight">
                درباره ما · سامانه جامع مدیریت و کنترل پروژه همیار
              </h3>
              <span className="text-xs font-medium text-muted-foreground block mt-0.5">
                نسخه <span className="font-mono tabular-nums" dir="ltr">v0.0.1</span>
              </span>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => setShowAboutModal(false)}
            title="بستن"
          >
            <X size={16} strokeWidth={1.5} />
          </Button>
        </div>

        {/* Software Overview */}
        <div className="bg-muted/40 p-4 rounded-xl border border-border text-xs leading-relaxed space-y-2">
          <p className="font-semibold text-foreground flex items-center gap-1.5">
            <Building2 size={15} strokeWidth={1.5} className="text-muted-foreground" />
            معرفی سامانه:
          </p>
          <p className="text-justify text-muted-foreground leading-relaxed">
            سامانه جامع همیار، راهکار مدرن، استاندارد و یکپارچه برای برنامه‌ریزی و کنترل پروژه، مدیریت پیمان‌ها و قراردادها، محاسبات دفتر فنی، رسیدگی به صورت‌وضعیت‌ها و تعدیل، مکاتبات رسمی، آرشیو فنی و مهندسی (DCC)، کنترل کیفیت کارگاهی (QC) و پایش جامع ایمنی، بهداشت و محیط‌زیست (HSE) ویژه کارفرمایان، مهندسین مشاور و پیمانکاران اجرایی می‌باشد.
          </p>
        </div>

        {/* Developer & Contact Information */}
        <div className="bg-muted/40 p-4 rounded-xl border border-border space-y-2.5 text-xs">
          <div className="flex items-center gap-2 text-foreground font-semibold mb-1">
            <Code size={15} strokeWidth={1.5} className="text-muted-foreground" />
            <span>مشخصات طراح و توسعه‌دهنده و راه‌های ارتباطی:</span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 p-2.5 bg-card rounded-lg border border-border">
            <span className="font-medium text-muted-foreground">نام توسعه‌دهنده:</span>
            <div className="text-right sm:text-left">
              <div className="font-semibold text-foreground">
                مصطفی نصراله نژادقمی
              </div>
              <div className="text-[11px] font-normal text-muted-foreground mt-0.5">
                کارشناس ارشد عمران-مهندسی و مدیریت ساخت
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-card rounded-lg border border-border">
            <span className="font-medium text-muted-foreground flex items-center gap-1.5">
              <Mail size={14} strokeWidth={1.5} /> پست الکترونیکی:
            </span>
            <a
              href="mailto:mostafa.nasrollahnejad@gmail.com"
              className="font-mono font-medium text-foreground hover:underline text-xs"
              dir="ltr"
            >
              mostafa.nasrollahnejad@gmail.com
            </a>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-card rounded-lg border border-border">
            <span className="font-medium text-muted-foreground flex items-center gap-1.5">
              <Phone size={14} strokeWidth={1.5} /> شماره تماس و پشتیبانی:
            </span>
            <a
              href="tel:09118922979"
              className="font-mono tabular-nums font-medium text-foreground hover:underline text-xs tracking-wider"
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
          onClick={() => setShowAboutModal(false)}
        >
          بستن پنجره
        </Button>
      </MotionModal>
    </div>
  );
};

export default Login;
