import React, { useState, useEffect } from 'react';
import { 
  X, Database, Download, Upload, Server, RefreshCw, CheckCircle2, 
  AlertTriangle, HardDrive, ShieldCheck, FileCode, Check, Globe, 
  Clock, FileText, ArrowUpDown, Terminal, BookOpen, Activity, Zap, Cpu,
  Cloud, ExternalLink, HelpCircle, Eye, EyeOff, Edit3, Lock, Trash2, RotateCcw,
  History, ShieldAlert
} from 'lucide-react';
import {
  DatabaseBackupService,
  DatabaseBackupStats,
  CustomServerConfig,
  DbStatusInfo,
  ServerSnapshotMeta,
  SnapshotIntegrityResult
} from '../../services/databaseBackupService';
import { SystemAdminService } from '../../services/systemAdminService';

export type DatabaseModalTab = 'BACKUP' | 'RESTORE' | 'RESET' | 'INFINITYFREE' | 'SERVER_SYNC' | 'DEPLOY_GUIDE' | 'CONCURRENCY';

interface DatabaseServerManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: DatabaseModalTab;
}

export const DatabaseServerManagerModal: React.FC<DatabaseServerManagerModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'BACKUP'
}) => {
  const [activeTab, setActiveTab] = useState<DatabaseModalTab>(initialTab);
  const [stats, setStats] = useState<DatabaseBackupStats | null>(null);
  const [serverConfig, setServerConfig] = useState<CustomServerConfig>(DatabaseBackupService.getServerConfig());
  
  // InfinityFree / MySQL state
  const [dbStatus, setDbStatus] = useState<DbStatusInfo | null>(null);
  const [ifHost, setIfHost] = useState(() => localStorage.getItem('hamyar_saved_mysql_host') || 'localhost');
  const [ifUser, setIfUser] = useState(() => localStorage.getItem('hamyar_saved_mysql_user') || '');
  const [ifPass, setIfPass] = useState('');
  const [ifDbName, setIfDbName] = useState(() => localStorage.getItem('hamyar_saved_mysql_dbname') || '');
  const [showPassword, setShowPassword] = useState(false);
  const [isEditingConfig, setIsEditingConfig] = useState(false);
  const [ifTesting, setIfTesting] = useState(false);
  const [ifSaving, setIfSaving] = useState(false);
  const [ifResult, setIfResult] = useState<{ success: boolean; message: string; permissionError?: boolean; configContent?: string } | null>(null);

  // Test connection state
  const [testingConnection, setTestingConnection] = useState(false);
  const [connectionResult, setConnectionResult] = useState<{ success: boolean; message: string; latencyMs: number } | null>(null);
  
  // Sync state
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<{ success: boolean; message: string } | null>(null);

  // Restore state
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [parsedSnapshot, setParsedSnapshot] = useState<any | null>(null);
  const [integrityResult, setIntegrityResult] = useState<SnapshotIntegrityResult | null>(null);
  const [restoreMode, setRestoreMode] = useState<'OVERWRITE' | 'MERGE'>('OVERWRITE');
  const [restoreResult, setRestoreResult] = useState<{ success: boolean; message: string } | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  // Server Snapshots & Rollback state
  const [snapshots, setSnapshots] = useState<ServerSnapshotMeta[]>([]);
  const [loadingSnapshots, setLoadingSnapshots] = useState(false);
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [creatingSnapshot, setCreatingSnapshot] = useState(false);
  const [confirmRestoreSnapshotId, setConfirmRestoreSnapshotId] = useState<string | null>(null);
  const [restoringSnapshotId, setRestoringSnapshotId] = useState<string | null>(null);
  const [confirmDeleteSnapshotId, setConfirmDeleteSnapshotId] = useState<string | null>(null);
  const [snapshotFeedback, setSnapshotFeedback] = useState<{ success: boolean; message: string } | null>(null);

  // Concurrency benchmark state
  const [isTestingLoad, setIsTestingLoad] = useState(false);
  const [concurrencyInfo, setConcurrencyInfo] = useState<any>(null);
  const [loadTestResults, setLoadTestResults] = useState<{
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    avgLatencyMs: number;
    minLatencyMs: number;
    maxLatencyMs: number;
    requestsPerSecond: number;
  } | null>(null);

  // Wipe / Factory Reset state
  const [wipeKeepHR, setWipeKeepHR] = useState<boolean>(false);
  const [confirmWipeStep, setConfirmWipeStep] = useState<boolean>(false);
  const [isWiping, setIsWiping] = useState<boolean>(false);
  const [wipeResult, setWipeResult] = useState<{ success: boolean; message: string } | null>(null);
  const [backupSuccessMsg, setBackupSuccessMsg] = useState<string | null>(null);

  // Copy helper
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadSnapshots = async () => {
    setLoadingSnapshots(true);
    try {
      const res = await DatabaseBackupService.listServerSnapshots();
      if (res.success) {
        setSnapshots(res.snapshots);
      }
    } finally {
      setLoadingSnapshots(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setConfirmWipeStep(false);
      setWipeResult(null);
      setBackupSuccessMsg(null);
      setSnapshotFeedback(null);
      setConfirmRestoreSnapshotId(null);
      setConfirmDeleteSnapshotId(null);
      refreshData();
      loadSnapshots();
    }
  }, [isOpen, initialTab]);

  const refreshData = () => {
    setStats(DatabaseBackupService.getStats());
    setServerConfig(DatabaseBackupService.getServerConfig());
    setConnectionResult(null);
    setSyncResult(null);
    setIfResult(null);

    DatabaseBackupService.checkDatabaseStatus().then(st => {
      setDbStatus(st);
      if (st.serverHost && st.serverHost !== 'not_set') setIfHost(st.serverHost);
      if (st.dbuser && st.dbuser !== 'not_set' && st.dbuser !== 'root') setIfUser(st.dbuser);
      if (st.dbname && st.dbname !== 'not_set' && st.dbname !== 'hamyar_project_db') setIfDbName(st.dbname);
    });
  };

  const handleTestInfinityFree = async () => {
    setIfTesting(true);
    setIfResult(null);
    try {
      const res = await DatabaseBackupService.testMySQLDirect(ifHost, ifUser, ifPass, ifDbName);
      setIfResult(res);
    } finally {
      setIfTesting(false);
    }
  };

  const handleSaveInfinityFree = async () => {
    setIfSaving(true);
    setIfResult(null);
    try {
      const res = await DatabaseBackupService.saveMySQLConfig(ifHost, ifUser, ifPass, ifDbName);
      setIfResult(res);
      if (res.success) {
        const st = await DatabaseBackupService.checkDatabaseStatus();
        setDbStatus(st);
        // Automatically sync initial snapshot if remote is empty
        await DatabaseBackupService.syncWithServer();
      }
    } finally {
      setIfSaving(false);
    }
  };

  const handleDownloadConfigFile = () => {
    DatabaseBackupService.downloadConfigFile(ifHost, ifUser, ifPass, ifDbName);
  };

  const handleDownloadSchemaFile = async () => {
    try {
      const res = await fetch('/hamyar_schema.sql');
      if (res.ok) {
        const text = await res.text();
        const blob = new Blob([text], { type: 'text/sql;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'hamyar_schema.sql';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return;
      }
    } catch {}
    DatabaseBackupService.downloadSQLScript();
  };

  const currentUser = SystemAdminService.getCurrentUser();
  const isSystemAdmin = Boolean(currentUser && (currentUser.role === 'SYSTEM_ADMIN' || currentUser.username === 'admin'));

  const handleTestConnection = async () => {
    setTestingConnection(true);
    setConnectionResult(null);
    try {
      const res = await DatabaseBackupService.testServerConnection(serverConfig.serverUrl, serverConfig.apiKey);
      setConnectionResult(res);
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSaveServerConfig = () => {
    DatabaseBackupService.saveServerConfig(serverConfig);
    setSyncResult({ success: true, message: 'تنظیمات سرور اختصاصی با موفقیت ذخیره شد.' });
  };

  const handleManualSync = async () => {
    setSyncing(true);
    setSyncResult(null);
    try {
      const res = await DatabaseBackupService.syncWithServer();
      setSyncResult(res);
      setServerConfig(DatabaseBackupService.getServerConfig());
    } finally {
      setSyncing(false);
    }
  };

  const fetchConcurrencyInfo = async () => {
    try {
      const res = await fetch('/api/server/concurrency-info', {
        credentials: 'include',
        headers: DatabaseBackupService.getAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        setConcurrencyInfo(data);
      }
    } catch (e) {
      console.warn('Could not fetch concurrency info', e);
    }
  };

  useEffect(() => {
    if (isOpen && activeTab === 'CONCURRENCY') {
      fetchConcurrencyInfo();
    }
  }, [isOpen, activeTab]);

  const runConcurrencyBenchmark = async () => {
    setIsTestingLoad(true);
    setLoadTestResults(null);
    const BURST_COUNT = 50;
    const tStart = performance.now();
    const latencies: number[] = [];
    let success = 0;
    let failed = 0;

    const promises = Array.from({ length: BURST_COUNT }).map(async () => {
      const reqStart = performance.now();
      try {
        const res = await fetch('/api/health?test=' + Math.random(), { cache: 'no-store' });
        const reqEnd = performance.now();
        if (res.ok) {
          success++;
          latencies.push(reqEnd - reqStart);
        } else {
          failed++;
        }
      } catch (err) {
        failed++;
      }
    });

    await Promise.allSettled(promises);
    const tEnd = performance.now();
    const durationSec = (tEnd - tStart) / 1000;
    const avg = latencies.length > 0 ? latencies.reduce((a, b) => a + b, 0) / latencies.length : 0;
    const min = latencies.length > 0 ? Math.min(...latencies) : 0;
    const max = latencies.length > 0 ? Math.max(...latencies) : 0;

    setLoadTestResults({
      totalRequests: BURST_COUNT,
      successfulRequests: success,
      failedRequests: failed,
      avgLatencyMs: Math.round(avg),
      minLatencyMs: Math.round(min),
      maxLatencyMs: Math.round(max),
      requestsPerSecond: Math.round(BURST_COUNT / (durationSec || 0.001))
    });
    setIsTestingLoad(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadedFile(file);
    setRestoreResult(null);
    setIntegrityResult(null);

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const json = JSON.parse(event.target?.result as string);
        setParsedSnapshot(json);
        const integrity = await DatabaseBackupService.verifySnapshotIntegrity(json);
        setIntegrityResult(integrity);
      } catch {
        setRestoreResult({ success: false, message: 'فایل بارگذاری شده فرمت JSON معتبر ندارد.' });
        setParsedSnapshot(null);
        setIntegrityResult(null);
      }
    };
    reader.readAsText(file);
  };

  const handleConfirmRestore = async () => {
    if (!parsedSnapshot) return;
    if (integrityResult?.status === 'INVALID') {
      setRestoreResult({
        success: false,
        message: 'بازیابی مسدود شد: امضای یکپارچگی SHA-256 این فایل پشتیبان نامعتبر است و احتمال تغییر یا خرابی فایل وجود دارد.'
      });
      return;
    }
    setIsRestoring(true);
    try {
      const res = DatabaseBackupService.restoreFromSnapshot(parsedSnapshot, restoreMode);
      if (res.success) {
        await DatabaseBackupService.syncWithServer({ replaceAll: restoreMode === 'OVERWRITE' });
        refreshData();
        loadSnapshots();
      }
      setRestoreResult(res);
    } finally {
      setIsRestoring(false);
    }
  };

  const handleExecuteWipe = async () => {
    setIsWiping(true);
    setWipeResult(null);
    try {
      const res = await DatabaseBackupService.wipeAllApplicationData({ keepHR: wipeKeepHR });
      setWipeResult({ success: res.success, message: res.message });
      setConfirmWipeStep(false);
      refreshData();
      loadSnapshots();
    } finally {
      setIsWiping(false);
    }
  };

  const handleDownloadBackupWithToast = async () => {
    await DatabaseBackupService.downloadJSONBackup();
    setBackupSuccessMsg('فایل پشتیبان کامل به همراه امضای یکپارچگی SHA-256 با موفقیت ایجاد و دانلود شد.');
    refreshData();
    setTimeout(() => setBackupSuccessMsg(null), 5000);
  };

  const handleCreateServerSnapshot = async () => {
    setCreatingSnapshot(true);
    setSnapshotFeedback(null);
    try {
      const res = await DatabaseBackupService.createServerSnapshot(snapshotLabel.trim() || undefined);
      if (res.success) {
        setSnapshotLabel('');
        setSnapshotFeedback({ success: true, message: 'اسنپ‌شات جدید با امضای SHA-256 با موفقیت در دیتابیس سرور ثبت شد.' });
        await loadSnapshots();
        refreshData();
      } else {
        setSnapshotFeedback({ success: false, message: res.error || 'خطا در ثبت اسنپ‌شات سرور.' });
      }
    } finally {
      setCreatingSnapshot(false);
    }
  };

  const handleRestoreServerSnapshot = async (id: string) => {
    setRestoringSnapshotId(id);
    setSnapshotFeedback(null);
    try {
      const res = await DatabaseBackupService.restoreServerSnapshot(id);
      setSnapshotFeedback({ success: res.success, message: res.message });
      setConfirmRestoreSnapshotId(null);
      if (res.success) {
        refreshData();
        await loadSnapshots();
      }
    } finally {
      setRestoringSnapshotId(null);
    }
  };

  const handleDeleteServerSnapshot = async (id: string) => {
    setSnapshotFeedback(null);
    const res = await DatabaseBackupService.deleteServerSnapshot(id);
    if (res.success) {
      setConfirmDeleteSnapshotId(null);
      setSnapshotFeedback({ success: true, message: 'اسنپ‌شات انتخابی از سرور حذف شد.' });
      await loadSnapshots();
      refreshData();
    } else {
      setSnapshotFeedback({ success: false, message: res.error || 'خطا در حذف اسنپ‌شات.' });
    }
  };

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2500);
  };

  if (!isOpen || !isSystemAdmin) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-black/80 backdrop-blur-md animate-fadeIn" dir="rtl">
      <div className="bg-white dark:bg-slate-900 w-full max-w-4xl rounded-3xl shadow-2xl border border-stone-200 dark:border-slate-800 flex flex-col max-h-[92vh] overflow-hidden">
        
        {/* Header */}
        <div className="p-4 md:px-6 md:py-4 border-b border-stone-200 dark:border-slate-800 flex items-center justify-between bg-stone-50 dark:bg-slate-800/60 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500/10 text-amber-600 rounded-2xl border border-amber-500/20">
              <Database size={20} />
            </div>
            <div>
              <h2 className="font-black text-sm md:text-base text-stone-900 dark:text-white flex items-center gap-2">
                پشتیبان‌گیری، بارگذاری پشتیبان و خام‌سازی اطلاعات سامانه (مخصوص مدیر کل سیستم)
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-slate-400 font-bold">
                تهیه فایل پشتیبان از کلیه اطلاعات، بازیابی فایل پشتیبان، حذف کلیه اطلاعات تمامی بخش‌ها و تنظیمات دیتابیس سرور
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-stone-200 dark:hover:bg-slate-700 text-stone-500 dark:text-slate-400 transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center border-b border-stone-200 dark:border-slate-800 px-4 md:px-6 bg-white dark:bg-slate-900 gap-2 shrink-0 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setActiveTab('BACKUP')}
            className={`py-3 px-4 font-black text-xs border-b-2 flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'BACKUP'
                ? 'border-amber-500 text-amber-600 dark:text-amber-400'
                : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-slate-200'
            }`}
          >
            <Download size={15} />
            پشتیبان‌گیری از کلیه اطلاعات
          </button>

          <button
            onClick={() => setActiveTab('RESTORE')}
            className={`py-3 px-4 font-black text-xs border-b-2 flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'RESTORE'
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-slate-200'
            }`}
          >
            <Upload size={15} />
            بارگذاری فایل پشتیبان
          </button>

          <button
            onClick={() => {
              setConfirmWipeStep(false);
              setActiveTab('RESET');
            }}
            className={`py-3 px-4 font-black text-xs border-b-2 flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'RESET'
                ? 'border-rose-500 text-rose-600 dark:text-rose-400'
                : 'border-transparent text-stone-500 hover:text-rose-600 dark:hover:text-rose-400'
            }`}
          >
            <Trash2 size={15} />
            حذف کلیه اطلاعات و خام‌سازی نرم‌افزار
          </button>

          <button
            onClick={() => setActiveTab('INFINITYFREE')}
            className={`py-3 px-4 font-black text-xs border-b-2 flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'INFINITYFREE'
                ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-slate-200'
            }`}
          >
            <Cloud size={15} />
            اتصال دیتابیس ابری (MySQL)
          </button>

          <button
            onClick={() => setActiveTab('SERVER_SYNC')}
            className={`py-3 px-4 font-black text-xs border-b-2 flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'SERVER_SYNC'
                ? 'border-amber-500 text-amber-600 dark:text-amber-400'
                : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-slate-200'
            }`}
          >
            <Server size={15} />
            اتصال به سرور اختصاصی
          </button>

          <button
            onClick={() => setActiveTab('DEPLOY_GUIDE')}
            className={`py-3 px-4 font-black text-xs border-b-2 flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'DEPLOY_GUIDE'
                ? 'border-amber-500 text-amber-600 dark:text-amber-400'
                : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-slate-200'
            }`}
          >
            <Terminal size={15} />
            راهنمای استقرار (Deploy Guide)
          </button>

          <button
            onClick={() => setActiveTab('CONCURRENCY')}
            className={`py-3 px-4 font-black text-xs border-b-2 flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'CONCURRENCY'
                ? 'border-amber-500 text-amber-600 dark:text-amber-400'
                : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-slate-200'
            }`}
          >
            <Activity size={15} />
            ظرفیت و بار هم‌زمان (۱۰۰۰ کاربر)
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-5 bg-stone-50/60 dark:bg-slate-950 text-stone-900 dark:text-slate-100">
          
          {/* Quick Storage Stats Strip */}
          {stats && (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-3 text-center shadow-xs">
                <div className="text-[10px] text-stone-500 dark:text-slate-400 font-bold">تعداد کل رکوردها</div>
                <div className="text-base font-black text-amber-600 dark:text-amber-400 mt-0.5">{stats.totalRecords.toLocaleString('fa-IR')}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-3 text-center shadow-xs">
                <div className="text-[10px] text-stone-500 dark:text-slate-400 font-bold">تعداد پروژه‌ها</div>
                <div className="text-base font-black text-blue-600 dark:text-blue-400 mt-0.5">{stats.projectCount.toLocaleString('fa-IR')}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-3 text-center shadow-xs">
                <div className="text-[10px] text-stone-500 dark:text-slate-400 font-bold">صورت‌وضعیت‌ها</div>
                <div className="text-base font-black text-emerald-600 dark:text-emerald-400 mt-0.5">{stats.statementCount.toLocaleString('fa-IR')}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-3 text-center shadow-xs">
                <div className="text-[10px] text-stone-500 dark:text-slate-400 font-bold">مکاتبات و اندیکاتور</div>
                <div className="text-base font-black text-purple-600 dark:text-purple-400 mt-0.5">{stats.letterCount.toLocaleString('fa-IR')}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-3 text-center shadow-xs">
                <div className="text-[10px] text-stone-500 dark:text-slate-400 font-bold">کاربران و پرسنل</div>
                <div className="text-base font-black text-rose-600 dark:text-rose-400 mt-0.5">{stats.userCount.toLocaleString('fa-IR')}</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-3 text-center shadow-xs">
                <div className="text-[10px] text-stone-500 dark:text-slate-400 font-bold">حجم تقریبی دیتابیس</div>
                <div className="text-base font-black text-stone-900 dark:text-slate-100 mt-0.5">{stats.totalSizeKB.toLocaleString('fa-IR')} KB</div>
              </div>
            </div>
          )}

          {/* TAB 0: INFINITYFREE MYSQL SETUP */}
          {activeTab === 'INFINITYFREE' && (
            <div className="space-y-5">
              {/* Status Banner */}
              <div className={`p-4 md:p-5 rounded-3xl border flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-xs ${
                dbStatus?.status === 'CONNECTED'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-950 dark:text-emerald-200'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-950 dark:text-amber-200'
              }`}>
                <div className="flex items-start gap-3">
                  <div className={`p-2.5 rounded-2xl ${
                    dbStatus?.status === 'CONNECTED'
                      ? 'bg-emerald-500 text-white'
                      : 'bg-amber-500 text-white'
                  }`}>
                    <Database size={22} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-black text-sm md:text-base text-stone-900 dark:text-white">
                        {dbStatus?.status === 'CONNECTED'
                          ? 'پایگاه داده ابری MySQL متصل است'
                          : 'پایگاه داده هنوز متصل نشده است (حالت محلی / آفلاین)'}
                      </h3>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        dbStatus?.status === 'CONNECTED'
                          ? 'bg-emerald-200 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200'
                          : 'bg-amber-200 text-amber-800 dark:bg-amber-900 dark:text-amber-200'
                      }`}>
                        {dbStatus?.status === 'CONNECTED' ? 'آنلاین' : 'نیازمند تنظیم'}
                      </span>
                    </div>
                    <p className="text-xs text-stone-600 dark:text-slate-300 mt-1 leading-relaxed">
                      {dbStatus?.status === 'CONNECTED'
                        ? `متصل به سرور ${dbStatus.serverHost || ''} و دیتابیس ${dbStatus.dbname || ''} | تعداد رکوردهای ثبت‌شده: ${dbStatus.recordsCount.toLocaleString('fa-IR')} عدد | همگام‌سازی خودکار فعال است.`
                        : 'برای ذخیره دائمی پروژه‌ها، نامه‌ها و داده‌های کاربران در هاست InfinityFree، مراحل زیر را دنبال نمایید.'}
                    </p>
                    {dbStatus?.error && dbStatus?.status !== 'CONNECTED' && (
                      <div className="mt-2 text-[11px] text-rose-600 dark:text-rose-400 font-mono font-bold dir-ltr text-right">
                        Error: {dbStatus.error}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                  <button
                    onClick={() => {
                      refreshData();
                      if (dbStatus?.status === 'CONNECTED') handleManualSync();
                    }}
                    disabled={syncing}
                    className="px-4 py-2 bg-white dark:bg-slate-800 hover:bg-stone-100 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-200 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-xs shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
                  >
                    <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
                    بررسی مجدد وضعیت
                  </button>
                  {dbStatus?.status === 'CONNECTED' && (
                    <button
                      onClick={handleManualSync}
                      disabled={syncing}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
                    >
                      <ArrowUpDown size={14} className={syncing ? 'animate-spin' : ''} />
                      همگام‌سازی فوری دیتابیس
                    </button>
                  )}
                </div>
              </div>

              {/* Step-by-Step Visual InfinityFree Guide */}
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 md:p-6 border border-stone-200 dark:border-slate-800 space-y-4 shadow-xs">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-blue-500"></div>
                  <h3 className="font-black text-sm md:text-base text-stone-900 dark:text-white">
                    آموزش گام‌به‌گام ساخت پایگاه داده در InfinityFree و اتصال به سامانه
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Step 1 */}
                  <div className="bg-stone-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 space-y-2">
                    <div className="flex items-center gap-2 font-black text-xs text-blue-600 dark:text-blue-400">
                      <span className="w-5 h-5 rounded-full bg-blue-500 text-white flex items-center justify-center text-[11px]">۱</span>
                      گام اول: ساخت دیتابیس در کنترل‌پنل هاست
                    </div>
                    <ol className="text-xs text-stone-600 dark:text-slate-300 space-y-1.5 list-decimal list-inside pr-1 leading-relaxed">
                      <li>وارد پنل کاربری خود در <a href="https://dash.infinityfree.com" target="_blank" rel="noreferrer" className="text-blue-600 underline font-bold inline-flex items-center gap-0.5">infinityfree.com <ExternalLink size={10} /></a> شوید.</li>
                      <li>روی اکانت خود کلیک کرده و وارد <b>Control Panel</b> (vPanel) شوید.</li>
                      <li>به بخش <b>Databases</b> رفته و روی <b>MySQL Databases</b> کلیک کنید.</li>
                      <li>در کادر <b>Create a New Database</b> نامی دلخواه بنویسید (مثلاً <code className="text-amber-600 font-mono">hamyardb</code>) و کلید ساخت را بزنید.</li>
                    </ol>
                  </div>

                  {/* Step 2 */}
                  <div className="bg-stone-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-stone-200/80 dark:border-slate-800 space-y-2">
                    <div className="flex items-center gap-2 font-black text-xs text-blue-600 dark:text-blue-400">
                      <span className="w-5 h-5 rounded-full bg-blue-500 text-white flex items-center justify-center text-[11px]">۲</span>
                      گام دوم: دریافت ۴ مشخصه اتصال از جدول MySQL
                    </div>
                    <p className="text-xs text-stone-600 dark:text-slate-300 leading-relaxed">
                      پس از ایجاد، جدول اطلاعات اتصال ظاهر می‌شود. این ۴ مقدار را بردارید:
                    </p>
                    <div className="text-[11px] space-y-1 bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-stone-200 dark:border-slate-800 font-mono">
                      <div><b className="font-sans text-stone-700 dark:text-slate-300">Hostname:</b> <span className="text-amber-600 font-bold">sql100.infinityfree.com</span> (نباید localhost باشد!)</div>
                      <div><b className="font-sans text-stone-700 dark:text-slate-300">Username:</b> <span className="text-blue-600">epiz_XXXXXXXX</span></div>
                      <div><b className="font-sans text-stone-700 dark:text-slate-300">Password:</b> رمز کنترل‌پنل vPanel (در تب Details اکانت)</div>
                      <div><b className="font-sans text-stone-700 dark:text-slate-300">DB Name:</b> <span className="text-emerald-600">epiz_XXXXXXXX_hamyardb</span></div>
                    </div>
                  </div>
                </div>

                {/* Step 3: Interactive Configuration Form & Connection Status */}
                {dbStatus?.status === 'CONNECTED' && !isEditingConfig ? (
                  <div className="border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 p-5 rounded-2xl space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                          <CheckCircle2 size={16} />
                        </div>
                        <div>
                          <h4 className="font-black text-sm text-emerald-900 dark:text-emerald-200">
                            پایگاه داده MySQL شما با موفقیت متصل است و در سرور ثبت گردیده است
                          </h4>
                          <span className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                            تنظیمات در فایل config.php سرور ذخیره شده و در تمامی مرورگرها و دستگاه‌ها فعال و پایدار است.
                          </span>
                        </div>
                      </div>

                      <button
                        onClick={() => setIsEditingConfig(true)}
                        className="px-3.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-stone-100 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 rounded-xl font-bold text-xs border border-stone-200 dark:border-slate-700 transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
                      >
                        <Edit3 size={13} />
                        تغییر یا ویرایش مشخصات دیتابیس
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1 text-xs font-mono">
                      <div className="bg-white/80 dark:bg-slate-900/80 p-3 rounded-xl border border-emerald-100 dark:border-emerald-900/40">
                        <div className="font-sans text-[10px] text-stone-500 dark:text-slate-400 font-bold mb-0.5">آدرس سرور (Hostname):</div>
                        <div className="font-bold text-stone-800 dark:text-slate-100 truncate dir-ltr text-right">{ifHost || 'sql100.infinityfree.com'}</div>
                      </div>

                      <div className="bg-white/80 dark:bg-slate-900/80 p-3 rounded-xl border border-emerald-100 dark:border-emerald-900/40">
                        <div className="font-sans text-[10px] text-stone-500 dark:text-slate-400 font-bold mb-0.5">نام کاربری دیتابیس (User):</div>
                        <div className="font-bold text-blue-600 dark:text-blue-400 truncate dir-ltr text-right">{ifUser || 'تنظیم‌شده در config.php'}</div>
                      </div>

                      <div className="bg-white/80 dark:bg-slate-900/80 p-3 rounded-xl border border-emerald-100 dark:border-emerald-900/40">
                        <div className="font-sans text-[10px] text-stone-500 dark:text-slate-400 font-bold mb-0.5">نام دیتابیس (Database):</div>
                        <div className="font-bold text-emerald-600 dark:text-emerald-400 truncate dir-ltr text-right">{ifDbName || 'تنظیم‌شده'}</div>
                      </div>

                      <div className="bg-white/80 dark:bg-slate-900/80 p-3 rounded-xl border border-emerald-100 dark:border-emerald-900/40">
                        <div className="font-sans text-[10px] text-stone-500 dark:text-slate-400 font-bold mb-0.5">رکوردهای ثبت‌شده:</div>
                        <div className="font-black text-stone-900 dark:text-white font-sans">{dbStatus.recordsCount} رکورد داده</div>
                      </div>
                    </div>

                    <div className="p-3 bg-white/60 dark:bg-slate-900/50 rounded-xl border border-emerald-200/50 dark:border-emerald-800/40 text-[11px] text-stone-600 dark:text-slate-300 leading-relaxed font-medium flex items-center gap-2">
                      <ShieldCheck size={16} className="text-emerald-600 shrink-0" />
                      <span>
                        همگام‌سازی لحظه‌ای فعال است: هر کاربری که در سیستم سندی ثبت کند یا پروژه‌ای را تغییر دهد، به صورت آنی و خودکار در این دیتابیس MySQL ابری ذخیره می‌شود.
                      </span>
                    </div>
                  </div>
                ) : (
                  <form 
                    autoComplete="off" 
                    onSubmit={(e) => e.preventDefault()} 
                    className="border border-blue-200 dark:border-blue-900/40 bg-blue-50/30 dark:bg-blue-950/20 p-5 rounded-2xl space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 font-black text-xs md:text-sm text-stone-900 dark:text-white">
                        <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[11px]">۳</span>
                        گام سوم: ثبت مشخصات و اتصال پایدار خودکار
                      </div>
                      <div className="flex items-center gap-2">
                        {isEditingConfig && (
                          <button
                            type="button"
                            onClick={() => setIsEditingConfig(false)}
                            className="text-xs text-stone-500 hover:text-stone-700 dark:text-slate-400 underline cursor-pointer"
                          >
                            انصراف از ویرایش
                          </button>
                        )}
                        <a
                          href="api/setup.php"
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-blue-600 dark:text-blue-400 font-bold hover:underline inline-flex items-center gap-1"
                        >
                          ویزارد تحت وب (api/setup.php)
                          <ExternalLink size={12} />
                        </a>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-stone-700 dark:text-slate-300 mb-1">
                          آدرس سرور MySQL (MySQL Hostname):
                        </label>
                        <input
                          type="text"
                          name="if_db_host_config_no_autofill"
                          autoComplete="off"
                          spellCheck={false}
                          value={ifHost}
                          onChange={(e) => setIfHost(e.target.value)}
                          placeholder="مثال: sql100.infinityfree.com یا sql205.epizy.com"
                          className="w-full px-3 py-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-mono dir-ltr focus:outline-hidden focus:border-blue-500"
                        />
                        <div className="text-[10px] text-stone-400 mt-1">در هاست‌های رایگان هرگز localhost وارد نکنید.</div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-700 dark:text-slate-300 mb-1">
                          نام کاربری دیتابیس هاست (MySQL Username):
                        </label>
                        <input
                          type="text"
                          name="if_db_user_config_no_autofill"
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="off"
                          spellCheck={false}
                          data-lpignore="true"
                          data-1p-ignore="true"
                          value={ifUser}
                          onChange={(e) => setIfUser(e.target.value)}
                          placeholder="مثال: epiz_38291028"
                          className="w-full px-3 py-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-mono dir-ltr focus:outline-hidden focus:border-blue-500"
                        />
                        <div className="text-[10px] text-stone-400 mt-1">نام کاربری ارائه‌شده توسط InfinityFree (مانند epiz_...)</div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-700 dark:text-slate-300 mb-1">
                          رمز عبور هاست (vPanel Password):
                        </label>
                        <div className="relative">
                          <input
                            type={showPassword ? 'text' : 'password'}
                            name="if_db_pass_config_no_autofill"
                            autoComplete="new-password"
                            spellCheck={false}
                            data-lpignore="true"
                            data-1p-ignore="true"
                            value={ifPass}
                            onChange={(e) => setIfPass(e.target.value)}
                            placeholder="کلمه عبور کنترل‌پنل InfinityFree شما"
                            className="w-full pl-9 pr-3 py-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-mono dir-ltr focus:outline-hidden focus:border-blue-500"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute left-2.5 top-2.5 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-pointer"
                            title={showPassword ? 'مخفی‌سازی رمز' : 'نمایش رمز'}
                          >
                            {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                          </button>
                        </div>
                        <div className="text-[10px] text-stone-400 mt-1">رمز عبور ورود به کنترل‌پنل هاست InfinityFree</div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-700 dark:text-slate-300 mb-1">
                          نام کامل دیتابیس (MySQL Database Name):
                        </label>
                        <input
                          type="text"
                          name="if_db_name_config_no_autofill"
                          autoComplete="off"
                          spellCheck={false}
                          value={ifDbName}
                          onChange={(e) => setIfDbName(e.target.value)}
                          placeholder="مثال: epiz_38291028_hamyardb"
                          className="w-full px-3 py-2.5 bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-mono dir-ltr focus:outline-hidden focus:border-blue-500"
                        />
                        <div className="text-[10px] text-stone-400 mt-1">نام کامل با پیشوند (مثلاً epiz_12345_hamyardb)</div>
                      </div>
                    </div>

                    {/* Action buttons */}
                    <div className="flex flex-wrap items-center gap-2.5 pt-2">
                      <button
                        type="button"
                        onClick={handleTestInfinityFree}
                        disabled={ifTesting || !ifHost || !ifUser || !ifDbName}
                        className="px-4 py-2.5 bg-white dark:bg-slate-800 hover:bg-stone-100 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-200 border border-stone-200 dark:border-slate-700 rounded-xl font-bold text-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                      >
                        <RefreshCw size={14} className={ifTesting ? 'animate-spin' : ''} />
                        تست اتصال به MySQL
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          await handleSaveInfinityFree();
                          setIsEditingConfig(false);
                        }}
                        disabled={ifSaving || !ifHost || !ifUser || !ifDbName}
                        className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-black text-xs rounded-xl shadow-sm transition-all active:scale-95 cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                      >
                        <CheckCircle2 size={15} />
                        {ifSaving ? 'در حال اتصال و ذخیره...' : 'اتصال خودکار و ذخیره در هاست'}
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadConfigFile}
                        className="px-4 py-2.5 bg-stone-100 hover:bg-stone-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-200 rounded-xl font-bold text-xs transition-colors cursor-pointer flex items-center gap-1.5"
                        title="در صورت بروز خطای عدم دسترسی نوشتن در هاست، این فایل را دانلود کرده و در پوشه htdocs/api آپلود کنید"
                      >
                        <Download size={14} />
                        دانلود فایل config.php آماده
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadSchemaFile}
                        className="px-4 py-2.5 bg-stone-100 hover:bg-stone-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-200 rounded-xl font-bold text-xs transition-colors cursor-pointer flex items-center gap-1.5"
                        title="اسکریپت ساخت جداول دیتابیس جهت ایمپورت در phpMyAdmin"
                      >
                        <FileCode size={14} />
                        دانلود اسکریپت جداول (SQL)
                      </button>
                    </div>

                    {ifResult && (
                      <div className={`p-4 rounded-xl text-xs font-bold space-y-2 ${
                        ifResult.success
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                          : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                      }`}>
                        <div className="flex items-center gap-2">
                          {ifResult.success ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                          <span>{ifResult.message}</span>
                        </div>
                        {ifResult.configContent && (
                          <div className="mt-2 p-3 bg-white dark:bg-slate-900 rounded-xl border border-stone-200 dark:border-slate-800 font-mono text-[11px] dir-ltr text-left overflow-x-auto">
                            <pre>{ifResult.configContent}</pre>
                          </div>
                        )}
                      </div>
                    )}
                  </form>
                )}
              </div>
            </div>
          )}

          {/* TAB 1: BACKUP & UNIFIED QUICK PANEL */}
          {activeTab === 'BACKUP' && (
            <div className="space-y-4">
              {backupSuccessMsg && (
                <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-black flex items-center gap-2">
                  <CheckCircle2 size={16} />
                  <span>{backupSuccessMsg}</span>
                </div>
              )}

              {/* Unified 3-Card Control Center for System Admin */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* 1. Backup Card */}
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border-2 border-amber-500/30 dark:border-amber-500/30 space-y-3 shadow-xs flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="p-2.5 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        <Download size={20} />
                      </span>
                      <span className="text-[10px] bg-amber-500/10 text-amber-700 dark:text-amber-400 px-2.5 py-0.5 rounded-full font-black">
                        گام ۱: پشتیبان‌گیری
                      </span>
                    </div>
                    <h3 className="font-black text-sm text-stone-900 dark:text-white pt-1">
                      پشتیبان‌گیری از کلیه اطلاعات وارد شده
                    </h3>
                    <p className="text-[11px] text-stone-500 dark:text-slate-400 leading-relaxed">
                      دانلود فایل پشتیبان کامل (JSON) شامل تمام پروژه‌ها، دفتر فنی، اجرا، کنترل کیفیت، HSE، برنامه‌ریزی، مکاتبات، منابع انسانی و کاربران.
                    </p>
                  </div>
                  <div className="space-y-2 pt-2">
                    <button
                      onClick={handleDownloadBackupWithToast}
                      className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-amber-500 hover:bg-amber-400 text-stone-950 font-black text-xs rounded-xl shadow-md shadow-amber-500/20 active:scale-95 transition-all cursor-pointer"
                    >
                      <Download size={16} />
                      دانلود فایل پشتیبان کامل (JSON)
                    </button>
                    <button
                      onClick={() => DatabaseBackupService.downloadSQLScript()}
                      className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-stone-100 hover:bg-stone-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-300 font-bold text-[11px] rounded-xl transition-all cursor-pointer"
                    >
                      <FileCode size={14} />
                      دانلود خروجی دیتابیس (SQL)
                    </button>
                  </div>
                </div>

                {/* 2. Restore Card */}
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border-2 border-emerald-500/30 dark:border-emerald-500/30 space-y-3 shadow-xs flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="p-2.5 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                        <Upload size={20} />
                      </span>
                      <span className="text-[10px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 px-2.5 py-0.5 rounded-full font-black">
                        گام ۲: بازیابی اطلاعات
                      </span>
                    </div>
                    <h3 className="font-black text-sm text-stone-900 dark:text-white pt-1">
                      بارگذاری و بازیابی فایل پشتیبان
                    </h3>
                    <p className="text-[11px] text-stone-500 dark:text-slate-400 leading-relaxed">
                      فایل پشتیبان دریافت‌شده را انتخاب و بارگذاری نمایید تا تمامی اطلاعات بخش‌ها عیناً در نرم‌افزار بازیابی و مستقر شوند.
                    </p>
                  </div>
                  <div className="pt-2">
                    <button
                      onClick={() => setActiveTab('RESTORE')}
                      className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs rounded-xl shadow-md shadow-emerald-600/20 active:scale-95 transition-all cursor-pointer"
                    >
                      <Upload size={16} />
                      بارگذاری فایل پشتیبان (Restore)
                    </button>
                  </div>
                </div>

                {/* 3. Wipe / Factory Reset Card */}
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border-2 border-rose-500/30 dark:border-rose-500/30 space-y-3 shadow-xs flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="p-2.5 rounded-2xl bg-rose-500/15 text-rose-600 dark:text-rose-400">
                        <Trash2 size={20} />
                      </span>
                      <span className="text-[10px] bg-rose-500/10 text-rose-700 dark:text-rose-400 px-2.5 py-0.5 rounded-full font-black">
                        گام ۳: خام‌سازی سامانه
                      </span>
                    </div>
                    <h3 className="font-black text-sm text-stone-900 dark:text-white pt-1">
                      حذف کلیه اطلاعات و خام کردن نرم‌افزار
                    </h3>
                    <p className="text-[11px] text-stone-500 dark:text-slate-400 leading-relaxed">
                      پاک‌سازی کامل کلیه اطلاعات ثبت‌شده در تمامی بخش‌ها (با ثبت اسنپ‌شات ایمنی خودکار در سرور پیش از پاک‌سازی).
                    </p>
                  </div>
                  <div className="pt-2">
                    <button
                      onClick={() => {
                        setConfirmWipeStep(false);
                        setActiveTab('RESET');
                      }}
                      className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-rose-600 hover:bg-rose-500 text-white font-black text-xs rounded-xl shadow-md shadow-rose-600/20 active:scale-95 transition-all cursor-pointer"
                    >
                      <Trash2 size={16} />
                      حذف کلیه اطلاعات و خام‌سازی
                    </button>
                  </div>
                </div>
              </div>

              {/* Server Versioned Snapshots & Rollback Panel */}
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-stone-200 dark:border-slate-800 space-y-4 shadow-xs">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
                      <History size={18} />
                    </span>
                    <div>
                      <h3 className="font-black text-sm text-stone-900 dark:text-white flex items-center gap-2">
                        تاریخچه اسنپ‌شات‌های سرور و بازگردانی نقطه‌ای (Snapshots & Rollback)
                      </h3>
                      <p className="text-[11px] text-stone-500 dark:text-slate-400">
                        موتور پایگاه داده: <strong className="text-emerald-600 dark:text-emerald-400">{dbStatus?.engine || 'SQLite WAL (ACID)'}</strong> | همگام‌سازی تفاضلی خودکار فعال با امضای SHA-256
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={snapshotLabel}
                      onChange={(e) => setSnapshotLabel(e.target.value)}
                      placeholder="عنوان دلخواه اسنپ‌شات (اختیاری)..."
                      className="px-3 py-2 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs focus:outline-hidden focus:border-blue-500 w-52"
                    />
                    <button
                      type="button"
                      onClick={handleCreateServerSnapshot}
                      disabled={creatingSnapshot}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-black text-xs rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                    >
                      <CheckCircle2 size={14} />
                      {creatingSnapshot ? 'در حال ثبت...' : 'ثبت اسنپ‌شات فوری'}
                    </button>
                    <button
                      type="button"
                      onClick={loadSnapshots}
                      disabled={loadingSnapshots}
                      className="p-2 bg-stone-100 hover:bg-stone-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 rounded-xl cursor-pointer transition-colors"
                      title="به‌روزرسانی لیست"
                    >
                      <RefreshCw size={15} className={loadingSnapshots ? 'animate-spin' : ''} />
                    </button>
                  </div>
                </div>

                {snapshotFeedback && (
                  <div className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                    snapshotFeedback.success
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                  }`}>
                    {snapshotFeedback.success ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
                    <span>{snapshotFeedback.message}</span>
                  </div>
                )}

                {loadingSnapshots && snapshots.length === 0 ? (
                  <div className="text-center py-6 text-xs text-stone-400 font-bold">در حال دریافت تاریخچه اسنپ‌شات‌های سرور...</div>
                ) : snapshots.length === 0 ? (
                  <div className="text-center py-6 text-xs text-stone-400 font-bold bg-stone-50 dark:bg-slate-800/40 rounded-2xl border border-dashed border-stone-200 dark:border-slate-700">
                    هنوز اسنپ‌شاتی در سرور ثبت نشده است. اولین اسنپ‌شات را ثبت نمایید.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {snapshots.map((snap) => {
                      const triggerBadge =
                        snap.triggerType === 'MANUAL'
                          ? { text: 'ثبت دستی', cls: 'bg-blue-500/10 text-blue-700 dark:text-blue-300' }
                          : snap.triggerType === 'PRE_WIPE_AUTO'
                          ? { text: 'ایمنی پیش از پاک‌سازی', cls: 'bg-rose-500/10 text-rose-700 dark:text-rose-300' }
                          : snap.triggerType === 'PRE_RESTORE_AUTO'
                          ? { text: 'ایمنی پیش از بازگردانی', cls: 'bg-amber-500/10 text-amber-700 dark:text-amber-300' }
                          : { text: 'خودکار سرور', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' };

                      return (
                        <div
                          key={snap.id}
                          className="p-3 rounded-2xl border border-stone-200 dark:border-slate-800 bg-stone-50/70 dark:bg-slate-800/40 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-black text-xs text-stone-900 dark:text-white truncate">{snap.label}</span>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${triggerBadge.cls}`}>
                                {triggerBadge.text}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-stone-500 dark:text-slate-400 font-medium">
                              <span className="flex items-center gap-1">
                                <Clock size={12} />
                                {new Date(snap.createdAt).toLocaleString('fa-IR')}
                              </span>
                              <span>{snap.keysCount.toLocaleString('fa-IR')} بخش</span>
                              <span>{snap.sizeKB.toLocaleString('fa-IR')} KB</span>
                              <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400" title={snap.sha256}>
                                SHA-256: {snap.sha256.slice(0, 12)}…
                              </span>
                              {snap.createdBy && <span>توسط: {snap.createdBy}</span>}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {confirmRestoreSnapshotId === snap.id ? (
                              <div className="flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 px-2.5 py-1 rounded-xl">
                                <span className="text-[11px] font-black text-amber-800 dark:text-amber-300">بازگردانی شود؟</span>
                                <button
                                  type="button"
                                  onClick={() => handleRestoreServerSnapshot(snap.id)}
                                  disabled={restoringSnapshotId === snap.id}
                                  className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black rounded-lg cursor-pointer disabled:opacity-50"
                                >
                                  {restoringSnapshotId === snap.id ? '...' : 'تایید'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRestoreSnapshotId(null)}
                                  className="px-2 py-1 bg-white dark:bg-slate-800 text-stone-600 dark:text-slate-300 text-[11px] font-bold rounded-lg cursor-pointer"
                                >
                                  انصراف
                                </button>
                              </div>
                            ) : confirmDeleteSnapshotId === snap.id ? (
                              <div className="flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 px-2.5 py-1 rounded-xl">
                                <span className="text-[11px] font-black text-rose-800 dark:text-rose-300">حذف شود؟</span>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteServerSnapshot(snap.id)}
                                  className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-black rounded-lg cursor-pointer"
                                >
                                  حذف
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteSnapshotId(null)}
                                  className="px-2 py-1 bg-white dark:bg-slate-800 text-stone-600 dark:text-slate-300 text-[11px] font-bold rounded-lg cursor-pointer"
                                >
                                  خیر
                                </button>
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => DatabaseBackupService.downloadServerSnapshot(snap.id)}
                                  className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-stone-100 dark:hover:bg-slate-700 border border-stone-200 dark:border-slate-700 rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                >
                                  <Download size={13} />
                                  دانلود
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteSnapshotId(null);
                                    setConfirmRestoreSnapshotId(snap.id);
                                  }}
                                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-black flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw size={13} />
                                  بازگردانی
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmRestoreSnapshotId(null);
                                    setConfirmDeleteSnapshotId(snap.id);
                                  }}
                                  className="p-1.5 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-900/40 text-rose-600 dark:text-rose-400 rounded-xl cursor-pointer"
                                  title="حذف اسنپ‌شات"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: RESTORE */}
          {activeTab === 'RESTORE' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-stone-200 dark:border-slate-800 space-y-4 shadow-xs">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-500"></div>
                  <h3 className="font-black text-sm text-stone-900 dark:text-white">
                    بارگذاری و بازیابی اطلاعات از فایل پشتیبان (JSON)
                  </h3>
                </div>

                <div className="border-2 border-dashed border-stone-300 dark:border-slate-700 rounded-2xl p-6 text-center hover:border-amber-500 transition-all bg-stone-50/50 dark:bg-slate-800/30">
                  <input
                    type="file"
                    id="backup-file-upload"
                    accept=".json,application/json"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <label htmlFor="backup-file-upload" className="cursor-pointer space-y-2 block">
                    <Upload size={32} className="mx-auto text-amber-500" />
                    <div className="font-bold text-xs text-stone-800 dark:text-slate-200">
                      برای انتخاب فایل پشتیبان (JSON) کلیک کنید یا فایل را اینجا بکشید
                    </div>
                    {uploadedFile && (
                      <div className="text-xs text-emerald-600 dark:text-emerald-400 font-black flex items-center justify-center gap-1">
                        <CheckCircle2 size={14} />
                        فایل انتخاب شد: {uploadedFile.name} ({(uploadedFile.size / 1024).toFixed(1)} KB)
                      </div>
                    )}
                  </label>
                </div>

                {parsedSnapshot && (
                  <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-black text-xs text-amber-900 dark:text-amber-300">
                        مشخصات فایل پشتیبان شناسایی‌شده:
                      </div>
                      {integrityResult && (
                        <div className={`px-2.5 py-1 rounded-full text-[11px] font-black flex items-center gap-1.5 ${
                          integrityResult.status === 'VALID'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : integrityResult.status === 'INVALID'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                        }`}>
                          {integrityResult.status === 'VALID' ? (
                            <>
                              <ShieldCheck size={14} />
                              <span>امضای SHA-256 معتبر ({integrityResult.expectedChecksum?.slice(0, 10)}…)</span>
                            </>
                          ) : integrityResult.status === 'INVALID' ? (
                            <>
                              <ShieldAlert size={14} />
                              <span>هشدار امنیتی: عدم تطابق امضای SHA-256 (فایل دستکاری یا خراب شده است)</span>
                            </>
                          ) : (
                            <>
                              <AlertTriangle size={14} />
                              <span>نسخه پشتیبان قدیمی (فاقد امضای SHA-256)</span>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <div><strong className="text-stone-500">تاریخ نسخه پشتیبان:</strong> {parsedSnapshot.exportDate || 'نامشخص'}</div>
                      <div><strong className="text-stone-500">تعداد بخش‌ها:</strong> {Object.keys(parsedSnapshot.data || {}).length}</div>
                      <div><strong className="text-stone-500">تعداد پروژه‌ها:</strong> {parsedSnapshot.stats?.projectCount ?? 0}</div>
                      <div><strong className="text-stone-500">نسخه ساختار:</strong> {parsedSnapshot.version || '۱.۴.۰'}</div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-amber-200 dark:border-amber-800/60">
                      <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                        <input
                          type="radio"
                          name="restore-mode"
                          checked={restoreMode === 'OVERWRITE'}
                          onChange={() => setRestoreMode('OVERWRITE')}
                          className="accent-amber-500"
                        />
                        <span>جایگزینی کامل (داده‌های قبلی کاملاً پاک شده و این نسخه مستقر شود)</span>
                      </label>
                      <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                        <input
                          type="radio"
                          name="restore-mode"
                          checked={restoreMode === 'MERGE'}
                          onChange={() => setRestoreMode('MERGE')}
                          className="accent-amber-500"
                        />
                        <span>ادغام با داده‌های موجود</span>
                      </label>
                    </div>

                    <div className="pt-2">
                      <button
                        onClick={handleConfirmRestore}
                        disabled={isRestoring || integrityResult?.status === 'INVALID'}
                        className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-md transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                      >
                        {isRestoring ? 'در حال بازیابی و همگام‌سازی...' : 'تایید و بازیابی اطلاعات فایل پشتیبان'}
                      </button>
                    </div>
                  </div>
                )}

                {restoreResult && (
                  <div className={`p-4 rounded-2xl text-xs font-bold flex items-center gap-2 ${
                    restoreResult.success
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                  }`}>
                    {restoreResult.success ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                    <span>{restoreResult.message}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2.5: RESET / WIPE ALL DATA */}
          {activeTab === 'RESET' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border-2 border-rose-500/30 dark:border-rose-500/30 space-y-5 shadow-xs">
                <div className="flex items-start gap-3">
                  <div className="p-3 rounded-2xl bg-rose-500/15 text-rose-600 dark:text-rose-400 shrink-0">
                    <Trash2 size={22} />
                  </div>
                  <div>
                    <h3 className="font-black text-sm md:text-base text-stone-900 dark:text-white">
                      حذف کلیه اطلاعات تمامی بخش‌ها و خام کردن نرم‌افزار
                    </h3>
                    <p className="text-xs text-stone-500 dark:text-slate-400 mt-1 leading-relaxed">
                      با استفاده از این ابزار مدیریتی، می‌توانید تمامی داده‌های ثبت‌شده در بخش‌های مختلف سامانه (داشبورد، پروژه‌ها، دفتر فنی و پیمان، اجرا و کارگاه، کنترل کیفیت، HSE، برنامه‌ریزی، مکاتبات و مدارک مهندسی) را پاک کرده و نرم‌افزار را کاملاً خام و آماده ثبت اطلاعات جدید نمایید.
                    </p>
                  </div>
                </div>

                {/* Mode Selection */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <label
                    onClick={() => {
                      setWipeKeepHR(false);
                      setConfirmWipeStep(false);
                    }}
                    className={`p-4 rounded-2xl border-2 cursor-pointer transition-all flex items-start gap-3 ${
                      !wipeKeepHR
                        ? 'border-rose-500 bg-rose-50/60 dark:bg-rose-950/30'
                        : 'border-stone-200 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-800/40'
                    }`}
                  >
                    <input
                      type="radio"
                      name="wipe-mode"
                      checked={!wipeKeepHR}
                      onChange={() => {
                        setWipeKeepHR(false);
                        setConfirmWipeStep(false);
                      }}
                      className="mt-1 accent-rose-600"
                    />
                    <div className="space-y-1">
                      <div className="font-black text-xs text-stone-900 dark:text-white">
                        حذف کامل اطلاعات تمامی بخش‌ها (خام‌سازی ۱۰۰٪ نرم‌افزار)
                      </div>
                      <p className="text-[11px] text-stone-500 dark:text-slate-400 leading-relaxed">
                        تمامی بخش‌ها از جمله پروژه‌ها، دفتر فنی، اجرا، QC، HSE، برنامه‌ریزی، مکاتبات، کارگزینی (منابع انسانی) و کاربران سازمان‌ها پاک می‌شوند (فقط اکانت «مدیر کل سیستم» جهت ورود حفظ می‌شود).
                      </p>
                    </div>
                  </label>

                  <label
                    onClick={() => {
                      setWipeKeepHR(true);
                      setConfirmWipeStep(false);
                    }}
                    className={`p-4 rounded-2xl border-2 cursor-pointer transition-all flex items-start gap-3 ${
                      wipeKeepHR
                        ? 'border-amber-500 bg-amber-50/60 dark:bg-amber-950/30'
                        : 'border-stone-200 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-800/40'
                    }`}
                  >
                    <input
                      type="radio"
                      name="wipe-mode"
                      checked={wipeKeepHR}
                      onChange={() => {
                        setWipeKeepHR(true);
                        setConfirmWipeStep(false);
                      }}
                      className="mt-1 accent-amber-600"
                    />
                    <div className="space-y-1">
                      <div className="font-black text-xs text-stone-900 dark:text-white">
                        حذف اطلاعات تمامی بخش‌ها به جز منابع انسانی و سازمان‌ها
                      </div>
                      <p className="text-[11px] text-stone-500 dark:text-slate-400 leading-relaxed">
                        کلیه پروژه‌ها، صورت‌وضعیت‌ها، گزارش‌ها، مکاتبات و داشبورد خام می‌شوند اما لیست پرسنل کارگزینی، سازمان‌ها و حساب‌های کاربری تعریف‌شده باقی می‌مانند.
                      </p>
                    </div>
                  </label>
                </div>

                {/* Optional quick backup before wipe */}
                <div className="p-3.5 rounded-2xl bg-stone-100/80 dark:bg-slate-800/60 border border-stone-200 dark:border-slate-700 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="text-xs font-bold text-stone-700 dark:text-slate-300">
                    پیشنهاد امنیتی: پیش از حذف اطلاعات، می‌توانید یک نسخه پشتیبان کامل دانلود نمایید.
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadBackupWithToast}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-stone-950 font-black text-xs rounded-xl flex items-center gap-1.5 shrink-0 cursor-pointer transition-all"
                  >
                    <Download size={14} />
                    دانلود پشتیبان قبل از حذف
                  </button>
                </div>

                {/* Action / Confirmation Step */}
                {!confirmWipeStep ? (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setWipeResult(null);
                        setConfirmWipeStep(true);
                      }}
                      className="px-6 py-3 bg-rose-600 hover:bg-rose-700 text-white font-black text-xs rounded-xl shadow-md shadow-rose-600/20 flex items-center gap-2 cursor-pointer transition-all active:scale-95"
                    >
                      <Trash2 size={16} />
                      {wipeKeepHR
                        ? 'حذف اطلاعات تمامی بخش‌ها (به جز منابع انسانی)'
                        : 'حذف کلیه اطلاعات تمامی بخش‌ها و خام کردن نرم‌افزار'}
                    </button>
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border-2 border-rose-500/50 space-y-3">
                    <div className="flex items-center gap-2 text-rose-800 dark:text-rose-200 font-black text-xs">
                      <AlertTriangle size={18} className="text-rose-600 shrink-0" />
                      <span>
                        آیا از حذف اطلاعات و خام‌سازی نرم‌افزار اطمینان دارید؟ این عملیات غیرقابل بازگشت است (مگر با فایل پشتیبان).
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={handleExecuteWipe}
                        disabled={isWiping}
                        className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-black text-xs rounded-xl shadow-md flex items-center gap-2 cursor-pointer transition-all active:scale-95 disabled:opacity-50"
                      >
                        <Trash2 size={15} />
                        {isWiping ? 'در حال پاک‌سازی...' : 'بله، کلیه اطلاعات حذف و نرم‌افزار خام شود'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmWipeStep(false)}
                        className="px-4 py-2.5 bg-white dark:bg-slate-800 hover:bg-stone-100 text-stone-700 dark:text-slate-200 border border-stone-300 dark:border-slate-700 font-bold text-xs rounded-xl cursor-pointer transition-all"
                      >
                        انصراف
                      </button>
                    </div>
                  </div>
                )}

                {wipeResult && (
                  <div className={`p-4 rounded-2xl text-xs font-black flex items-center gap-2 ${
                    wipeResult.success
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                  }`}>
                    {wipeResult.success ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                    <span>{wipeResult.message}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: SERVER SYNC */}
          {activeTab === 'SERVER_SYNC' && (
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-stone-200 dark:border-slate-800 space-y-4 shadow-xs">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-blue-500"></div>
                  <h3 className="font-black text-sm text-stone-900 dark:text-white">
                    تنظیمات سرور پشتیبان اختصاصی و سینک دیتابیس
                  </h3>
                </div>
                <p className="text-xs text-stone-500 dark:text-slate-400 leading-relaxed font-medium">
                  می‌توانید نرم‌افزار را به بک‌اند Node.js/Express روی دامنه یا سرور VPS خود متصل کنید تا نسخه‌های پشتیبان دیتابیس را به طور مستقیم روی دیسک سرور یا دیتابیس ذخیره کند.
                </p>

                <div className="space-y-3 pt-2">
                  <div>
                    <label className="block text-xs font-bold text-stone-700 dark:text-slate-300 mb-1">
                      آدرس کامل سرور و دامنه شما (Server Endpoint):
                    </label>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <Globe size={16} className="absolute right-3 top-3 text-stone-400" />
                        <input
                          type="text"
                          value={serverConfig.serverUrl}
                          onChange={(e) => setServerConfig({ ...serverConfig, serverUrl: e.target.value })}
                          placeholder="مثال: https://pm.your-domain.ir یا http://localhost:3000"
                          className="w-full pr-10 pl-3 py-2.5 bg-stone-50 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 rounded-xl text-xs font-mono dir-ltr focus:outline-hidden focus:border-amber-500"
                        />
                      </div>
                      <button
                        onClick={handleTestConnection}
                        disabled={testingConnection || !serverConfig.serverUrl}
                        className="px-4 py-2.5 bg-stone-100 hover:bg-stone-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-stone-800 dark:text-slate-200 rounded-xl font-bold text-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                      >
                        <RefreshCw size={14} className={testingConnection ? 'animate-spin' : ''} />
                        تست اتصال
                      </button>
                    </div>
                  </div>

                  {connectionResult && (
                    <div className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                      connectionResult.success
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                    }`}>
                      {connectionResult.success ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                      <span>{connectionResult.message}</span>
                    </div>
                  )}

                  <div className="pt-2 flex flex-wrap items-center gap-3">
                    <button
                      onClick={handleSaveServerConfig}
                      className="px-5 py-2.5 bg-stone-900 hover:bg-stone-800 text-white dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-stone-950 font-black text-xs rounded-xl shadow-sm transition-all active:scale-95 cursor-pointer"
                    >
                      ذخیره تنظیمات سرور
                    </button>
                    <button
                      onClick={handleManualSync}
                      disabled={syncing || !serverConfig.serverUrl}
                      className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-black text-xs rounded-xl shadow-sm transition-all active:scale-95 cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                    >
                      <ArrowUpDown size={15} className={syncing ? 'animate-spin' : ''} />
                      ارسال و همگام‌سازی فوری دیتابیس با سرور
                    </button>
                  </div>

                  {syncResult && (
                    <div className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                      syncResult.success
                        ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                        : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                    }`}>
                      {syncResult.success ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                      <span>{syncResult.message}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: DEPLOY GUIDE */}
          {activeTab === 'DEPLOY_GUIDE' && (
            <div className="space-y-4 text-xs leading-relaxed">
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-stone-200 dark:border-slate-800 space-y-4 shadow-xs">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full bg-purple-500"></div>
                  <h3 className="font-black text-sm text-stone-900 dark:text-white">
                    راهنمای استقرار و بالا آوردن نرم‌افزار روی سرور و دامنه اختصاصی
                  </h3>
                </div>

                <div className="space-y-4">
                  {/* Option 1: Docker */}
                  <div className="border border-stone-200 dark:border-slate-800 rounded-2xl p-4 bg-stone-50 dark:bg-slate-800/40 space-y-2">
                    <div className="font-black text-stone-900 dark:text-white flex items-center justify-between">
                      <span>روش ۱: اجرای آسان با Docker & Docker Compose (ساده‌ترین روش روی VPS)</span>
                      <button
                        onClick={() => copyToClipboard('docker compose up -d --build', 'docker')}
                        className="text-[10px] bg-stone-200 dark:bg-slate-700 px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === 'docker' ? <Check size={12} className="text-emerald-500" /> : null}
                        کپی دستور
                      </button>
                    </div>
                    <p className="text-stone-500 dark:text-slate-400">
                      فایل‌های <code className="text-amber-600 font-mono">Dockerfile</code> و <code className="text-amber-600 font-mono">docker-compose.yml</code> در ریشه پروژه قرار داده شده‌اند. فقط کافیست دستور زیر را در سرور اجرا کنید:
                    </p>
                    <div className="bg-stone-900 text-amber-400 p-3 rounded-xl font-mono text-xs dir-ltr">
                      docker compose up -d --build
                    </div>
                  </div>

                  {/* Option 2: Nginx & Node.js */}
                  <div className="border border-stone-200 dark:border-slate-800 rounded-2xl p-4 bg-stone-50 dark:bg-slate-800/40 space-y-2">
                    <div className="font-black text-stone-900 dark:text-white flex items-center justify-between">
                      <span>روش ۲: ساخت فایل نهایی و سرو با Nginx یا PM2</span>
                      <button
                        onClick={() => copyToClipboard('npm run build\nnpm start', 'node')}
                        className="text-[10px] bg-stone-200 dark:bg-slate-700 px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === 'node' ? <Check size={12} className="text-emerald-500" /> : null}
                        کپی دستورات
                      </button>
                    </div>
                    <div className="bg-stone-900 text-amber-400 p-3 rounded-xl font-mono text-xs dir-ltr">
                      npm run build<br />
                      npm start
                    </div>
                    <p className="text-stone-500 dark:text-slate-400">
                      فایل‌های نهایی در پوشه <code className="text-amber-600 font-mono">dist/</code> تولید می‌شوند و سرور پروداکشن <code className="text-amber-600 font-mono">server.ts</code> آماده میزبانی کامل است.
                    </p>
                  </div>

                  {/* Option 3: Shared Hosting */}
                  <div className="border border-stone-200 dark:border-slate-800 rounded-2xl p-4 bg-stone-50 dark:bg-slate-800/40 space-y-2">
                    <div className="font-black text-stone-900 dark:text-white">
                      روش ۳: استقرار روی هاست‌های اشتراکی سی‌پنل (cPanel / DirectAdmin)
                    </div>
                    <p className="text-stone-500 dark:text-slate-400">
                      پس از اجرای <code className="text-amber-600 font-mono">npm run build</code>، تمامی محتویات داخل پوشه <code className="text-amber-600 font-mono">dist/</code> را به همراه فایل <code className="text-amber-600 font-mono">.htaccess</code> در پوشه <code className="text-stone-700 font-mono font-bold">public_html</code> هاست آپلود فرمایید.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tab 5: Concurrency & 1000 Users Capacity Analysis */}
          {activeTab === 'CONCURRENCY' && (
            <div className="space-y-6">
              {/* Header Banner */}
              <div className="bg-gradient-to-l from-emerald-500/10 via-amber-500/10 to-transparent border border-emerald-500/20 dark:border-emerald-500/30 rounded-2xl p-5">
                <div className="flex items-start gap-4">
                  <div className="p-3 bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-2xl shrink-0">
                    <Activity size={24} />
                  </div>
                  <div>
                    <h3 className="font-black text-sm md:text-base text-stone-900 dark:text-white flex items-center gap-2">
                      تحلیل پایداری و ظرفیت بار هم‌زمان (۱۰۰۰ کاربر آنلاین و ترافیک پرفشار)
                    </h3>
                    <p className="text-xs text-stone-600 dark:text-slate-300 leading-relaxed mt-1">
                      بررسی وضعیت معماری، رفتار سامانه تحت بار لحظه‌ای (Spike Traffic) و بهینه‌سازی‌های اعمال‌شده برای میزبانی مطمئن روی سرور اختصاصی یا VPS.
                    </p>
                  </div>
                </div>
              </div>

              {/* Two Scenarios Analysis Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Scenario 1: 1000 Concurrent Online Users */}
                <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center font-black text-xs">
                      ۱
                    </div>
                    <div>
                      <h4 className="font-black text-xs md:text-sm text-stone-900 dark:text-white">
                        سناریوی ۱: ۱۰۰۰ کاربر آنلاین و هم‌زمان در حال کار
                      </h4>
                      <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1 mt-0.5">
                        <CheckCircle2 size={13} />
                        کاملاً امن و بدون فشار روی سرور (Ready)
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-stone-600 dark:text-slate-400 leading-relaxed text-justify">
                    سامانه همیار بر پایه معماری فوق‌سریع <b className="text-stone-800 dark:text-slate-200">Single Page Application (React 19)</b> طراحی شده است. فیلتر کردن جداول، جستجو در دفتر اندیکاتور، ثبت گزارش‌های روزانه، محاسبات پیشرفت فیزیکی و تولید PDF تماماً توسط مرورگر هر کاربر پردازش می‌شود و هیچ بار محاسباتی مداومی روی CPU سرور قرار نمی‌گیرد.
                  </p>
                </div>

                {/* Scenario 2: 1000 Simultaneous Requests Spike */}
                <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center font-black text-xs">
                      ۲
                    </div>
                    <div>
                      <h4 className="font-black text-xs md:text-sm text-stone-900 dark:text-white">
                        سناریوی ۲: ارسال ۱۰۰۰ درخواست در یک ثانیه (Spike / Burst)
                      </h4>
                      <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1 mt-0.5">
                        <CheckCircle2 size={13} />
                        بهینه‌سازی اتمیک و غیرمسدودکننده (Non-Blocking)
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-stone-600 dark:text-slate-400 leading-relaxed text-justify">
                    در نسخه معمولی نودجی‌اس، عملیات همگام خواندن و نوشتن دیسک سرور را قفل می‌کرد. در این به‌روزرسانی، صف نوشتن اتمیک غیرهمگام (<span className="text-amber-600 font-mono text-[10px]">Atomic Async Mutex</span>)، کش حافظه رم با <span className="text-amber-600 font-mono text-[10px]">ETag</span>، فشرده‌سازی <span className="text-amber-600 font-mono text-[10px]">GZIP</span> و صف ورودی سوکت تا <span className="text-amber-600 font-bold">۲۰۴۸</span> اتصال اضافه شده تا هیچ اتصالی در پیک بار Drop نشود.
                  </p>
                </div>
              </div>

              {/* Technical Optimizations Implemented */}
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
                <h4 className="font-black text-xs md:text-sm text-stone-900 dark:text-white flex items-center gap-2">
                  <ShieldCheck size={18} className="text-emerald-500" />
                  بهینه‌سازی‌های زیرساختی انجام‌شده در کدهای سرور (server.ts):
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div className="p-3 bg-stone-50 dark:bg-slate-800/40 rounded-xl border border-stone-200/60 dark:border-slate-800 space-y-1">
                    <div className="font-black text-xs text-stone-900 dark:text-white flex items-center gap-1.5">
                      <Cpu size={14} className="text-amber-500" />
                      کلاسترینگ چند‌هسته‌ای (Clustering)
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-slate-400">
                      توزیع خودکار پردازش روی تمام هسته‌های CPU سرور با الگوریتم Round-Robin کرنل لینوکس.
                    </div>
                  </div>

                  <div className="p-3 bg-stone-50 dark:bg-slate-800/40 rounded-xl border border-stone-200/60 dark:border-slate-800 space-y-1">
                    <div className="font-black text-xs text-stone-900 dark:text-white flex items-center gap-1.5">
                      <Zap size={14} className="text-emerald-500" />
                      کش حافظه بدون دیسک (RAM Cache)
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-slate-400">
                      پاسخ فوری به ۱۰۰۰ درخواست خواندن نسخه پشتیبان مستقیم از RAM با هدر ETag بدون خواندن دیسک.
                    </div>
                  </div>

                  <div className="p-3 bg-stone-50 dark:bg-slate-800/40 rounded-xl border border-stone-200/60 dark:border-slate-800 space-y-1">
                    <div className="font-black text-xs text-stone-900 dark:text-white flex items-center gap-1.5">
                      <HardDrive size={14} className="text-blue-500" />
                      موتور تراکنشی SQLite WAL و همگام‌سازی تفاضلی
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-slate-400">
                      ثبت اتمیک هر بخش به صورت مجزا با قفل‌گذاری نسخه‌ای (Optimistic Versioning) و جلوگیری از بازنویسی هم‌زمان.
                    </div>
                  </div>

                  <div className="p-3 bg-stone-50 dark:bg-slate-800/40 rounded-xl border border-stone-200/60 dark:border-slate-800 space-y-1">
                    <div className="font-black text-xs text-stone-900 dark:text-white flex items-center gap-1.5">
                      <ArrowUpDown size={14} className="text-purple-500" />
                      فشرده‌سازی GZIP / Brotli
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-slate-400">
                      کاهش ۷۰ الی ۸۵ درصدی حجم بسته‌های JS و JSON که مانع از اشباع پهنای باند شبکه سرور در پیک بار می‌شود.
                    </div>
                  </div>

                  <div className="p-3 bg-stone-50 dark:bg-slate-800/40 rounded-xl border border-stone-200/60 dark:border-slate-800 space-y-1">
                    <div className="font-black text-xs text-stone-900 dark:text-white flex items-center gap-1.5">
                      <Server size={14} className="text-indigo-500" />
                      افزایش Backlog به ۲۰۴۸ اتصال
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-slate-400">
                      جلوگیری از بروز خطای Connection Refused هنگام هجوم ۱۰۰۰ درخواست SYN در یک میلی‌ثانیه.
                    </div>
                  </div>

                  <div className="p-3 bg-stone-50 dark:bg-slate-800/40 rounded-xl border border-stone-200/60 dark:border-slate-800 space-y-1">
                    <div className="font-black text-xs text-stone-900 dark:text-white flex items-center gap-1.5">
                      <Clock size={14} className="text-rose-500" />
                      مدیریت Keep-Alive (۶۵ ثانیه)
                    </div>
                    <div className="text-[11px] text-stone-500 dark:text-slate-400">
                      استفاده مجدد از سوکت‌های باز TCP برای حذف تأخیر ایجاد اتصال جدید (Handshake) در درخواست‌های بعدی.
                    </div>
                  </div>
                </div>
              </div>

              {/* Interactive Live Benchmark Simulator */}
              <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="font-black text-xs md:text-sm text-stone-900 dark:text-white flex items-center gap-2">
                      <Zap size={18} className="text-amber-500" />
                      تست زنده بار هم‌زمان روی سرور جاری (Live Concurrency Test)
                    </h4>
                    <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                      ارسال ۵۰ درخواست غیرهمگام در کسری از ثانیه به سرور جهت سنجش میانگین زمان پاسخگویی و خطای شبکه.
                    </p>
                  </div>

                  <button
                    onClick={runConcurrencyBenchmark}
                    disabled={isTestingLoad}
                    className="px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white rounded-xl font-black text-xs flex items-center gap-2 transition-all cursor-pointer shadow-xs shrink-0"
                  >
                    <RefreshCw size={14} className={isTestingLoad ? 'animate-spin' : ''} />
                    {isTestingLoad ? 'در حال ارسال درخواست‌های هم‌زمان...' : 'شروع تست سرعت هم‌زمان'}
                  </button>
                </div>

                {loadTestResults && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-2">
                    <div className="bg-stone-50 dark:bg-slate-800/40 border border-stone-200 dark:border-slate-800 rounded-xl p-3 text-center">
                      <div className="text-[10px] text-stone-500 dark:text-slate-400 font-bold">کل درخواست‌ها</div>
                      <div className="text-sm font-black text-stone-900 dark:text-white mt-0.5">{loadTestResults.totalRequests}</div>
                    </div>
                    <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/40 rounded-xl p-3 text-center">
                      <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold">موفق (HTTP 200)</div>
                      <div className="text-sm font-black text-emerald-600 dark:text-emerald-400 mt-0.5">{loadTestResults.successfulRequests}</div>
                    </div>
                    <div className="bg-stone-50 dark:bg-slate-800/40 border border-stone-200 dark:border-slate-800 rounded-xl p-3 text-center">
                      <div className="text-[10px] text-rose-600 font-bold">ناموفق / خطا</div>
                      <div className="text-sm font-black text-rose-600 mt-0.5">{loadTestResults.failedRequests}</div>
                    </div>
                    <div className="bg-stone-50 dark:bg-slate-800/40 border border-stone-200 dark:border-slate-800 rounded-xl p-3 text-center">
                      <div className="text-[10px] text-stone-500 dark:text-slate-400 font-bold">میانگین تأخیر</div>
                      <div className="text-sm font-black text-amber-600 dark:text-amber-400 mt-0.5">{loadTestResults.avgLatencyMs} میلی‌ثانیه</div>
                    </div>
                    <div className="bg-stone-50 dark:bg-slate-800/40 border border-stone-200 dark:border-slate-800 rounded-xl p-3 text-center">
                      <div className="text-[10px] text-stone-500 dark:text-slate-400 font-bold">سریع‌ترین پاسخ</div>
                      <div className="text-sm font-black text-emerald-600 dark:text-emerald-400 mt-0.5">{loadTestResults.minLatencyMs} میلی‌ثانیه</div>
                    </div>
                    <div className="bg-stone-50 dark:bg-slate-800/40 border border-stone-200 dark:border-slate-800 rounded-xl p-3 text-center">
                      <div className="text-[10px] text-stone-500 dark:text-slate-400 font-bold">سرعت تئوری پردازش</div>
                      <div className="text-sm font-black text-purple-600 dark:text-purple-400 mt-0.5">{loadTestResults.requestsPerSecond} req/s</div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="p-4 border-t border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-800/60 flex items-center justify-between text-xs shrink-0">
          <div className="flex items-center gap-1.5 text-stone-500 font-bold">
            <ShieldCheck size={16} className="text-emerald-600" />
            <span>آماده استقرار با پشتیبانی کامل از PWA، داکر و دیتابیس اختصاصی</span>
          </div>

          <button
            onClick={onClose}
            className="px-5 py-2 bg-stone-900 hover:bg-stone-800 text-white dark:bg-slate-700 dark:hover:bg-slate-600 rounded-xl font-black transition-colors cursor-pointer"
          >
            بستن
          </button>
        </div>
      </div>
    </div>
  );
};
