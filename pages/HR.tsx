import React, { useState, useEffect, useMemo } from 'react';
import {
  HRService,
  toEnglishDigits,
  validateIranianNationalCode,
  validateIranianMobile,
  validateEmailFormat,
  calculatePersonnelCompleteness,
  normalizeJobLevel,
  getPortfolioExpirySummary,
  getPersonnelExpiryAlerts,
  getExpiryStatus,
  getAttachmentCategoryLabel,
} from '../services/hrService';
import { SystemAdminService } from '../services/systemAdminService';
import { DocumentCascadeService } from '../services/documentCascadeService';
import {
  Personnel,
  WorkExperience,
  PersonnelSkill,
  PersonnelCertificate,
  PersonnelAttachment,
} from '../types';
import { Organization, SystemUser, SystemProject } from '../systemAdminTypes';
import { SignaturePad } from '../src/components/SignaturePad';
import { PersonnelDossierModal } from '../src/components/PersonnelDossierModal';
import { HrOrgChartView } from '../src/components/hr/HrOrgChartView';
import { HrDeploymentMatrixView } from '../src/components/hr/HrDeploymentMatrixView';
import {
  HrOfficialPrintModal,
  HrPrintModalInitialState,
} from '../src/components/hr/HrOfficialPrintModal';
import {
  HrReportKind,
  exportPersonnelCsv,
  resolvePersonnelProjectTitles,
} from '../services/hrReportTemplate';
import { ShamsiDatePicker } from '../components/ShamsiDatePicker';
import {
  Users,
  UserPlus,
  Search,
  Edit3,
  Trash2,
  Building2,
  CheckCircle2,
  XCircle,
  Briefcase,
  UserCheck,
  ShieldCheck,
  Plus,
  User,
  Phone,
  FileText,
  AlertCircle,
  Lock,
  Eye,
  GraduationCap,
  Award,
  PenTool,
  ChevronLeft,
  ChevronRight,
  Printer,
  Camera,
  Upload,
  X,
  FileSpreadsheet,
  ArrowUpDown,
  CreditCard,
  GitFork,
  LayoutGrid,
  FileCheck,
  Paperclip,
  ShieldAlert,
  Clock,
  History,
  Download,
  Shield,
  Sparkles,
} from 'lucide-react';
import DeleteModal from '../components/DeleteModal';
import OrgUsers from './admin/OrgUsers';

const processAttachmentFile = (file: File): Promise<{ dataUrl: string; size: number }> => {
  return new Promise((resolve, reject) => {
    if (file.size > 6 * 1024 * 1024) {
      reject(new Error('حجم فایل پیوست نباید بیشتر از ۶ مگابایت باشد.'));
      return;
    }

    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 1200;
          let width = img.width;
          let height = img.height;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve({ dataUrl: ev.target?.result as string, size: file.size });
            return;
          }
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', 0.78);
          resolve({ dataUrl: compressed, size: Math.round(compressed.length * 0.75) });
        };
        img.onerror = () => reject(new Error('خطا در پردازش تصویر پیوست.'));
        img.src = ev.target?.result as string;
      };
      reader.onerror = () => reject(new Error('خطا در خواندن فایل تصویر.'));
      reader.readAsDataURL(file);
      return;
    }

    if (file.size > 1.2 * 1024 * 1024) {
      reject(new Error('حداکثر حجم مجاز برای فایل‌های PDF یا غیرتصویری ۱.۲ مگابایت است.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => resolve({ dataUrl: ev.target?.result as string, size: file.size });
    reader.onerror = () => reject(new Error('خطا در خواندن فایل پیوست.'));
    reader.readAsDataURL(file);
  });
};

const processPersonnelPhoto = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('لطفاً یک فایل تصویری معتبر (JPG، PNG یا WebP) انتخاب کنید.'));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      reject(new Error('حجم تصویر انتخاب‌شده نباید بیشتر از ۸ مگابایت باشد.'));
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 256;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxDim) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          }
        } else {
          if (height > maxDim) {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(ev.target?.result as string);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error('امکان پردازش تصویر انتخاب‌شده وجود ندارد.'));
      img.src = ev.target?.result as string;
    };
    reader.onerror = () => reject(new Error('خطا در خواندن فایل تصویر.'));
    reader.readAsDataURL(file);
  });
};

export type HRViewMode = 'LIST' | 'ACCOUNTS' | 'ORG_CHART' | 'DEPLOYMENT_EXPIRY';

export interface HRProps {
  initialViewMode?: HRViewMode;
  prefillPersonnelId?: string;
  onPrefillConsumed?: () => void;
}

export const HR: React.FC<HRProps> = ({
  initialViewMode,
  prefillPersonnelId,
  onPrefillConsumed,
}) => {
  const [personnelList, setPersonnelList] = useState<Personnel[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [systemUsers, setSystemUsers] = useState<SystemUser[]>([]);
  const [projects, setProjects] = useState<SystemProject[]>([]);
  
  const currentUser = useMemo(() => SystemAdminService.getCurrentUser(), []);
  const userRole = currentUser?.role || localStorage.getItem('user_role');
  const userOrgId = currentUser?.orgId || localStorage.getItem('user_org_id') || '';

  // Selected Project State (System Admin defaults to ALL projects so no organization's personnel are hidden on entry)
  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    if (userRole === 'SYSTEM_ADMIN') return 'ALL';
    const saved = localStorage.getItem("hamyar_selected_project_id");
    return saved && saved !== "undefined" ? saved : 'ALL';
  });

  const canManagePersonnel = useMemo(() => {
    return userRole === 'SYSTEM_ADMIN' || userRole === 'ORG_ADMIN' || userRole === 'ORG_MANAGER' || 
      currentUser?.jobLevel === 'سرپرست کارگاه' || currentUser?.jobLevel === 'سرپرست کارگاه (مسئول پروژه)' ||
      currentUser?.jobLevel === 'مدیر پروژه' || currentUser?.jobLevel === 'مدیر ارشد سازمان' ||
      currentUser?.jobTitle === 'سرپرست کارگاه' || currentUser?.jobTitle === 'مدیر پروژه';
  }, [userRole, currentUser]);

  const isProjectManager = useMemo(() => {
    return userRole === 'SYSTEM_ADMIN' || userRole === 'ORG_ADMIN' || 
      currentUser?.jobLevel === 'مدیر پروژه' || currentUser?.jobLevel === 'مدیر ارشد سازمان' ||
      currentUser?.jobTitle === 'مدیر پروژه' || currentUser?.jobTitle === 'مدیر ارشد سازمان';
  }, [userRole, currentUser]);

  const isWorkshopSupervisor = useMemo(() => {
    return userRole === 'ORG_MANAGER' || 
      currentUser?.jobLevel === 'سرپرست کارگاه' || currentUser?.jobLevel === 'سرپرست کارگاه (مسئول پروژه)' ||
      currentUser?.jobTitle === 'سرپرست کارگاه';
  }, [userRole, currentUser]);

  const canEditPersonnel = (p?: Personnel): boolean => {
    if (!p) return canManagePersonnel;
    return HRService.canManagePersonnel(userRole, p);
  };

  const accessibleProjects = useMemo(() => {
    const all = SystemAdminService.getProjects();
    return all.filter(p => SystemAdminService.canUserAccessProject(p.id, currentUser));
  }, [currentUser]);

  const accessibleProjectIds = useMemo(() => {
    return accessibleProjects.map(p => String(p.id).trim());
  }, [accessibleProjects]);

  useEffect(() => {
    localStorage.setItem("hamyar_selected_project_id", selectedProjectId);
  }, [selectedProjectId]);

  // Listen for global project-changed events
  useEffect(() => {
    const handleProjectChanged = (e?: Event) => {
      const customEvent = e as CustomEvent<{ projectId: string }>;
      const newProjId = customEvent?.detail?.projectId || localStorage.getItem("hamyar_selected_project_id");
      if (newProjId && newProjId !== selectedProjectId) {
        setSelectedProjectId(newProjId);
      }
    };
    window.addEventListener("project-changed", handleProjectChanged);
    return () => window.removeEventListener("project-changed", handleProjectChanged);
  }, [selectedProjectId]);
  
  // Workspace View Mode
  const [viewMode, setViewMode] = useState<HRViewMode>(initialViewMode || 'LIST');
  const [accountPrefillRequest, setAccountPrefillRequest] = useState<{
    createPersonnelId?: string;
    editUserId?: string;
    nonce: number;
  } | null>(null);

  useEffect(() => {
    if (initialViewMode) {
      setViewMode(initialViewMode);
    }
  }, [initialViewMode]);

  useEffect(() => {
    if (prefillPersonnelId) {
      setViewMode('ACCOUNTS');
      setAccountPrefillRequest({ createPersonnelId: prefillPersonnelId, nonce: Date.now() });
      onPrefillConsumed?.();
    }
  }, [prefillPersonnelId]);

  const openCreateAccountTab = (personnelId: string) => {
    setViewMode('ACCOUNTS');
    setAccountPrefillRequest({ createPersonnelId: personnelId, nonce: Date.now() });
  };

  const openEditAccountTab = (userId: string) => {
    setViewMode('ACCOUNTS');
    setAccountPrefillRequest({ editUserId: userId, nonce: Date.now() });
  };

  // Search and Filter States
  const [searchTerm, setSearchTerm] = useState('');
  const [filterOrgId, setFilterOrgId] = useState<string>('ALL');
  const [filterJobLevel, setFilterJobLevel] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [filterUserAccount, setFilterUserAccount] = useState<string>('ALL');
  const [filterSignature, setFilterSignature] = useState<string>('ALL');
  const [filterExpiry, setFilterExpiry] = useState<'ALL' | 'ALERTS' | 'EXPIRED' | 'EXPIRING_SOON'>('ALL');

  // Sort & Pagination States
  const [sortKey, setSortKey] = useState<'personnelCode' | 'fullName' | 'jobLevel' | 'hireDate' | 'completeness'>('personnelCode');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(15);

  // Modal & Alert States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'personal' | 'education_org' | 'contracts_certs' | 'experience' | 'skills' | 'documents_history' | 'signature'>('personal');
  const [editingPersonnel, setEditingPersonnel] = useState<Personnel | null>(null);
  const [dossierPersonnel, setDossierPersonnel] = useState<Personnel | null>(null);
  const [deletePersonnelId, setDeletePersonnelId] = useState<string | null>(null);
  const [deleteLinkedAccount, setDeleteLinkedAccount] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [attachmentTitleDraft, setAttachmentTitleDraft] = useState('');
  const [attachmentCategoryDraft, setAttachmentCategoryDraft] = useState<PersonnelAttachment['category']>('ID_CARD');
  const [previewModalAttachment, setPreviewModalAttachment] = useState<PersonnelAttachment | null>(null);
  const [printModalState, setPrintModalState] = useState<{
    isOpen: boolean;
    initial: HrPrintModalInitialState;
  }>({
    isOpen: false,
    initial: { kind: 'ROSTER' },
  });

  // Personnel Form State
  const [formData, setFormData] = useState<Partial<Personnel>>({
    personnelCode: '',
    nationalCode: '',
    firstName: '',
    lastName: '',
    fatherName: '',
    birthCertificateNumber: '',
    maritalStatus: 'SINGLE',
    militaryStatus: 'COMPLETED',
    educationDegree: 'BACHELOR',
    fieldOfStudy: '',
    university: '',
    graduationDate: '',
    workExperiences: [],
    skills: [],
    contractType: 'FIXED_TERM',
    contractNumber: '',
    contractStartDate: '',
    contractEndDate: '',
    insuranceType: 'TAMIN',
    insuranceNumber: '',
    certificates: [],
    attachments: [],
    positionHistory: [],
    photo: undefined,
    signature: undefined,
    signatureDate: undefined,
    orgId: '',
    projectId: '',
    jobLevel: 'کارشناس',
    jobTitle: '',
    department: 'دفتر فنی',
    mobile: '',
    email: '',
    gender: 'male',
    employmentStatus: 'ACTIVE',
    hireDate: new Date().toLocaleDateString('fa-IR'),
    notes: ''
  });

  const targetOrgForCheck = (userRole !== 'SYSTEM_ADMIN' && userOrgId) ? userOrgId : formData.orgId;
  const existingOrgSupervisor = useMemo(() => {
    if (!targetOrgForCheck) return null;
    return personnelList.find(p =>
      p.orgId === targetOrgForCheck &&
      (p.jobLevel === 'سرپرست کارگاه' || p.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') &&
      p.employmentStatus !== 'TERMINATED' &&
      p.id !== editingPersonnel?.id
    );
  }, [personnelList, targetOrgForCheck, editingPersonnel]);

  const liveFieldWarnings = useMemo(() => {
    const codeNorm = toEnglishDigits(formData.personnelCode);
    const dupCode = codeNorm
      ? personnelList.find(p => p.id !== editingPersonnel?.id && toEnglishDigits(p.personnelCode).toLowerCase() === codeNorm.toLowerCase())
      : undefined;

    const natCheck = validateIranianNationalCode(formData.nationalCode);
    const dupNat = natCheck.valid && natCheck.normalized
      ? personnelList.find(p => p.id !== editingPersonnel?.id && toEnglishDigits(p.nationalCode).replace(/[\s-]/g, '') === natCheck.normalized)
      : undefined;

    const mobCheck = validateIranianMobile(formData.mobile);
    const mailCheck = validateEmailFormat(formData.email);

    return {
      personnelCode: dupCode ? `کد تکراری (ثبت‌شده برای ${dupCode.fullName})` : null,
      nationalCode: !natCheck.valid ? natCheck.message : dupNat ? `کد ملی تکراری (ثبت‌شده برای ${dupNat.fullName})` : null,
      mobile: !mobCheck.valid ? mobCheck.message : null,
      email: !mailCheck.valid ? mailCheck.message : null,
    };
  }, [formData.personnelCode, formData.nationalCode, formData.mobile, formData.email, personnelList, editingPersonnel]);

  const showPageError = (msg: string) => {
    setPageError(msg);
    setTimeout(() => {
      setPageError((prev) => (prev === msg ? null : prev));
    }, 5500);
  };

  useEffect(() => {
    loadData();
    const onHrSync = () => loadData();
    window.addEventListener('hr-personnel-updated', onHrSync);
    window.addEventListener('users-updated', onHrSync);
    window.addEventListener('organizations-updated', onHrSync);
    window.addEventListener('hamyar_database_restored', onHrSync);
    window.addEventListener('hamyar_remote_sync_completed', onHrSync);
    return () => {
      window.removeEventListener('hr-personnel-updated', onHrSync);
      window.removeEventListener('users-updated', onHrSync);
      window.removeEventListener('organizations-updated', onHrSync);
      window.removeEventListener('hamyar_database_restored', onHrSync);
      window.removeEventListener('hamyar_remote_sync_completed', onHrSync);
    };
  }, []);

  const loadData = () => {
    const orgs = SystemAdminService.getOrganizations();
    setOrganizations(orgs);

    const users = SystemAdminService.getUsers();
    setSystemUsers(users);

    const allProj = SystemAdminService.getProjects();
    setProjects(allProj);

    let orgFilter = 'ALL';
    if (userRole !== 'SYSTEM_ADMIN' && userOrgId) {
      orgFilter = userOrgId;
      setFilterOrgId(userOrgId);
    }

    const list = HRService.getPersonnelList(orgFilter !== 'ALL' ? orgFilter : undefined);
    setPersonnelList(list);
  };

  // Generate next available personnel code
  const generateNextPersonnelCode = (orgIdVal?: string) => {
    const list = HRService.getPersonnelList();
    const codes = list
      .map(p => parseInt(p.personnelCode, 10))
      .filter(c => !isNaN(c));
    const maxCode = codes.length > 0 ? Math.max(...codes) : 1000;
    return String(maxCode + 1);
  };

  const handleOpenCreateModal = () => {
    if (!canManagePersonnel) {
      showPageError('ثبت پرونده‌های پرسنلی فقط توسط مدیران ارشد سازمان، مدیر کل سیستم و سرپرستان کارگاه امکان‌پذیر است.');
      return;
    }
    setEditingPersonnel(null);
    setModalTab('personal');
    const targetOrg = (userRole !== 'SYSTEM_ADMIN' && userOrgId) ? userOrgId : (organizations[0]?.id || '');
    const defaultProjIds = (selectedProjectId !== 'ALL' && accessibleProjects.some(p => String(p.id) === String(selectedProjectId)))
      ? [String(selectedProjectId)]
      : (accessibleProjects[0] ? [String(accessibleProjects[0].id)] : []);

    setFormData({
      personnelCode: generateNextPersonnelCode(targetOrg),
      nationalCode: '',
      firstName: '',
      lastName: '',
      fatherName: '',
      birthCertificateNumber: '',
      maritalStatus: 'SINGLE',
      militaryStatus: 'COMPLETED',
      educationDegree: 'BACHELOR',
      fieldOfStudy: '',
      university: '',
      graduationDate: '',
      workExperiences: [],
      skills: [],
      contractType: 'FIXED_TERM',
      contractNumber: '',
      contractStartDate: '',
      contractEndDate: '',
      insuranceType: 'TAMIN',
      insuranceNumber: '',
      certificates: [],
      attachments: [],
      positionHistory: [],
      photo: undefined,
      signature: undefined,
      signatureDate: undefined,
      orgId: targetOrg,
      projectId: defaultProjIds[0] || '',
      projectIds: defaultProjIds,
      jobLevel: 'کارشناس',
      jobTitle: '',
      department: 'دفتر فنی',
      mobile: '',
      email: '',
      gender: 'male',
      employmentStatus: 'ACTIVE',
      hireDate: new Date().toLocaleDateString('fa-IR'),
      notes: ''
    });
    setAttachmentTitleDraft('');
    setErrorMessage(null);
    setIsModalOpen(true);
  };

  const handleEdit = (p: Personnel) => {
    if (!canEditPersonnel(p)) {
      showPageError('ویرایش پرونده پرسنلی مدیر ارشد سازمان یا هم‌رده در این سطح فقط توسط مدیر کل سیستم امکان‌پذیر است.');
      return;
    }
    setEditingPersonnel(p);
    setModalTab('personal');
    const existingProjectIds = (p.projectIds && p.projectIds.length > 0)
      ? p.projectIds.map(String)
      : (p.projectId ? [String(p.projectId)] : []);

    setFormData({
      ...p,
      jobLevel: normalizeJobLevel(p.jobLevel) || 'کارشناس',
      fatherName: p.fatherName || '',
      birthCertificateNumber: p.birthCertificateNumber || '',
      maritalStatus: p.maritalStatus || 'SINGLE',
      militaryStatus: p.militaryStatus || (p.gender === 'female' ? 'EXEMPT_FEMALE' : 'COMPLETED'),
      educationDegree: p.educationDegree || 'BACHELOR',
      fieldOfStudy: p.fieldOfStudy || '',
      university: p.university || '',
      graduationDate: p.graduationDate || '',
      workExperiences: p.workExperiences ? [...p.workExperiences] : [],
      skills: p.skills ? [...p.skills] : [],
      contractType: p.contractType || 'FIXED_TERM',
      contractNumber: p.contractNumber || '',
      contractStartDate: p.contractStartDate || '',
      contractEndDate: p.contractEndDate || '',
      insuranceType: p.insuranceType || 'TAMIN',
      insuranceNumber: p.insuranceNumber || '',
      certificates: p.certificates ? [...p.certificates] : [],
      attachments: p.attachments ? [...p.attachments] : [],
      positionHistory: p.positionHistory ? [...p.positionHistory] : [],
      photo: p.photo,
      signature: p.signature,
      signatureDate: p.signatureDate,
      projectIds: existingProjectIds,
      projectId: existingProjectIds[0] || ''
    });
    setAttachmentTitleDraft('');
    setErrorMessage(null);
    setIsModalOpen(true);
  };

  // Work Experience Row Handlers
  const handleAddWorkExperience = () => {
    const newExp: WorkExperience = {
      id: 'exp-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      jobTitle: '',
      companyName: '',
      startDate: '',
      endDate: '',
      description: ''
    };
    setFormData(prev => ({
      ...prev,
      workExperiences: [...(prev.workExperiences || []), newExp]
    }));
  };

  const handleUpdateWorkExperience = (index: number, field: keyof WorkExperience, value: string) => {
    setFormData(prev => {
      const list = [...(prev.workExperiences || [])];
      if (list[index]) {
        list[index] = { ...list[index], [field]: value };
      }
      return { ...prev, workExperiences: list };
    });
  };

  const handleRemoveWorkExperience = (index: number) => {
    setFormData(prev => {
      const list = [...(prev.workExperiences || [])];
      list.splice(index, 1);
      return { ...prev, workExperiences: list };
    });
  };

  // Skill Row Handlers
  const handleAddSkill = () => {
    const newSkill: PersonnelSkill = {
      id: 'sk-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      title: '',
      level: 'INTERMEDIATE',
      description: ''
    };
    setFormData(prev => ({
      ...prev,
      skills: [...(prev.skills || []), newSkill]
    }));
  };

  const handleUpdateSkill = (index: number, field: keyof PersonnelSkill, value: any) => {
    setFormData(prev => {
      const list = [...(prev.skills || [])];
      if (list[index]) {
        list[index] = { ...list[index], [field]: value };
      }
      return { ...prev, skills: list };
    });
  };

  const handleRemoveSkill = (index: number) => {
    setFormData(prev => {
      const list = [...(prev.skills || [])];
      list.splice(index, 1);
      return { ...prev, skills: list };
    });
  };

  // Certificate Row Handlers
  const handleAddCertificate = () => {
    const newCert: PersonnelCertificate = {
      id: 'cert-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      title: '',
      category: 'HSE',
      issuer: '',
      certificateNumber: '',
      issueDate: '',
      expiryDate: '',
      notes: ''
    };
    setFormData(prev => ({
      ...prev,
      certificates: [...(prev.certificates || []), newCert]
    }));
  };

  const handleUpdateCertificate = (index: number, field: keyof PersonnelCertificate, value: any) => {
    setFormData(prev => {
      const list = [...(prev.certificates || [])];
      if (list[index]) {
        list[index] = { ...list[index], [field]: value };
      }
      return { ...prev, certificates: list };
    });
  };

  const handleRemoveCertificate = (index: number) => {
    setFormData(prev => {
      const list = [...(prev.certificates || [])];
      list.splice(index, 1);
      return { ...prev, certificates: list };
    });
  };

  // Attachment Upload / Remove Handlers
  const handleUploadAttachment = async (file: File) => {
    try {
      setErrorMessage(null);
      const { dataUrl, size } = await processAttachmentFile(file);
      const newAtt: PersonnelAttachment = {
        id: 'att-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        title: attachmentTitleDraft.trim() || file.name.replace(/\.[^.]+$/, ''),
        category: attachmentCategoryDraft,
        fileName: file.name,
        fileType: file.type || 'application/octet-stream',
        fileSize: size,
        dataUrl,
        uploadDate: new Date().toLocaleDateString('fa-IR')
      };
      setFormData(prev => ({
        ...prev,
        attachments: [...(prev.attachments || []), newAtt]
      }));
      setAttachmentTitleDraft('');
    } catch (err: any) {
      setErrorMessage(err?.message || 'خطا در پیوست فایل.');
    }
  };

  const handleRemoveAttachment = (index: number) => {
    setFormData(prev => {
      const list = [...(prev.attachments || [])];
      list.splice(index, 1);
      return { ...prev, attachments: list };
    });
  };

  const submitPersonnelForm = (e?: React.FormEvent, openAccountAfterSave = false) => {
    if (e) e.preventDefault();
    if (!canEditPersonnel(editingPersonnel || undefined)) {
      setErrorMessage('شما دسترسی لازم برای ویرایش یا تغییر این پرونده پرسنلی را ندارید.');
      return;
    }
    if (editingPersonnel && isWorkshopSupervisor && userRole !== 'SYSTEM_ADMIN') {
      const isSelf = (currentUser?.id && editingPersonnel.userId === currentUser.id) ||
                     (currentUser?.personnelId && editingPersonnel.id === currentUser.personnelId) ||
                     (currentUser?.username && editingPersonnel.personnelCode && editingPersonnel.personnelCode.toLowerCase() === currentUser.username.toLowerCase());
      if (isSelf) {
        setErrorMessage('سرپرست کارگاه مجاز به ویرایش یا تغییر پرونده پرسنلی خود نمی‌باشد.');
        return;
      }
    }
    if (!formData.firstName?.trim() || !formData.lastName?.trim()) {
      setErrorMessage('نام و نام خانوادگی الزامی است.');
      setModalTab('personal');
      return;
    }
    if (!formData.orgId) {
      setErrorMessage('انتخاب سازمان متبوع الزامی است.');
      setModalTab('education_org');
      return;
    }
    if (!formData.jobLevel) {
      setErrorMessage('انتخاب سمت سازمانی الزامی است.');
      setModalTab('education_org');
      return;
    }
    if ((formData.jobLevel === 'سرپرست کارگاه' || formData.jobLevel === 'سرپرست کارگاه (مسئول پروژه)') && userRole !== 'SYSTEM_ADMIN') {
      if (!isProjectManager) {
        setErrorMessage('فقط مدیر پروژه سازمان یا مدیر کل سیستم مجاز به ثبت سمت سرپرست کارگاه در منابع انسانی می‌باشد.');
        setModalTab('education_org');
        return;
      }
      if (existingOrgSupervisor) {
        setErrorMessage(`برای این سازمان قبلاً «${existingOrgSupervisor.fullName}» به عنوان سرپرست کارگاه ثبت شده است. مدیر پروژه حداکثر می‌تواند یک سرپرست کارگاه تعریف نماید.`);
        setModalTab('education_org');
        return;
      }
    }

    const natCheck = validateIranianNationalCode(formData.nationalCode);
    if (!natCheck.valid) {
      setErrorMessage(natCheck.message || 'کد ملی واردشده نامعتبر است.');
      setModalTab('personal');
      return;
    }

    const mobileCheck = validateIranianMobile(formData.mobile);
    if (!mobileCheck.valid) {
      setErrorMessage(mobileCheck.message || 'فرمت شماره همراه صحیح نیست.');
      setModalTab('education_org');
      return;
    }

    const emailCheck = validateEmailFormat(formData.email);
    if (!emailCheck.valid) {
      setErrorMessage(emailCheck.message || 'فرمت پست الکترونیک صحیح نیست.');
      setModalTab('education_org');
      return;
    }

    const selectedProjectIds = formData.projectIds || (formData.projectId ? [formData.projectId] : []);

    // Filter valid work experiences, skills and certificates
    const cleanedWorkExp = (formData.workExperiences || []).filter(w => w.jobTitle.trim() || w.companyName.trim());
    const cleanedSkills = (formData.skills || []).filter(s => s.title.trim());
    const cleanedCerts = (formData.certificates || []).filter(c => c.title.trim());

    try {
      const signatureDate = formData.signature 
        ? (formData.signatureDate || new Date().toLocaleDateString('fa-IR')) 
        : undefined;

      const resolvedOrgId = (userRole !== 'SYSTEM_ADMIN' && userOrgId) ? userOrgId : formData.orgId;

      const saved = HRService.savePersonnel({
        id: editingPersonnel ? editingPersonnel.id : 'pers-' + (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).substr(2, 8)),
        personnelCode: toEnglishDigits(formData.personnelCode) || generateNextPersonnelCode(resolvedOrgId),
        nationalCode: natCheck.normalized,
        firstName: formData.firstName.trim(),
        lastName: formData.lastName.trim(),
        fullName: `${formData.firstName.trim()} ${formData.lastName.trim()}`,
        fatherName: formData.fatherName?.trim() || '',
        birthCertificateNumber: formData.birthCertificateNumber?.trim() || '',
        maritalStatus: formData.maritalStatus || 'SINGLE',
        militaryStatus: formData.gender === 'female' ? 'EXEMPT_FEMALE' : (formData.militaryStatus || 'COMPLETED'),
        educationDegree: formData.educationDegree || 'BACHELOR',
        fieldOfStudy: formData.fieldOfStudy?.trim() || '',
        university: formData.university?.trim() || '',
        graduationDate: formData.graduationDate?.trim() || '',
        workExperiences: cleanedWorkExp,
        skills: cleanedSkills,
        contractType: formData.contractType || 'FIXED_TERM',
        contractNumber: toEnglishDigits(formData.contractNumber) || '',
        contractStartDate: formData.contractStartDate || '',
        contractEndDate: formData.contractType === 'PERMANENT' ? '' : (formData.contractEndDate || ''),
        insuranceType: formData.insuranceType || 'TAMIN',
        insuranceNumber: toEnglishDigits(formData.insuranceNumber) || '',
        certificates: cleanedCerts,
        attachments: formData.attachments || [],
        positionHistory: formData.positionHistory || [],
        photo: formData.photo,
        signature: formData.signature,
        signatureDate: signatureDate,
        orgId: resolvedOrgId,
        projectId: selectedProjectIds[0] || '',
        projectIds: selectedProjectIds,
        jobLevel: normalizeJobLevel(formData.jobLevel),
        jobTitle: formData.jobTitle?.trim() || '',
        department: formData.department?.trim() || 'عمومی',
        mobile: formData.mobile?.trim() || '',
        email: formData.email?.trim() || '',
        gender: formData.gender || 'male',
        employmentStatus: formData.employmentStatus || 'ACTIVE',
        hireDate: formData.hireDate || new Date().toLocaleDateString('fa-IR'),
        notes: formData.notes || '',
        userId: editingPersonnel?.userId,
        createdAt: editingPersonnel?.createdAt || new Date().toLocaleDateString('fa-IR')
      });

      // HRService.savePersonnel already synchronizes linkedUser safely; ensure projectIds are preserved if updating manually
      if (saved.userId) {
        const linkedUser = systemUsers.find(u => u.id === saved.userId);
        if (linkedUser) {
          try {
            const preservedProjects = (saved.projectIds && saved.projectIds.length > 0)
              ? saved.projectIds
              : (linkedUser.projectIds || []);
            SystemAdminService.saveUser({
              ...linkedUser,
              orgId: saved.orgId,
              personnelId: saved.id,
              fullName: saved.fullName,
              jobLevel: saved.jobLevel,
              jobTitle: saved.jobTitle,
              department: saved.department,
              mobile: saved.mobile,
              email: saved.email,
              avatar: saved.photo,
              signature: saved.signature,
              signatureDate: saved.signatureDate,
              projectIds: preservedProjects
            });
          } catch (syncErr) {
            console.warn('Secondary user sync notice:', syncErr);
          }
        }
      }

      setIsModalOpen(false);
      setEditingPersonnel(null);
      setSuccessMessage('اطلاعات و شناسنامه پرسنلی با موفقیت ذخیره شد.');
      setTimeout(() => setSuccessMessage(null), 3000);
      loadData();
      if (openAccountAfterSave && !saved.userId && saved.employmentStatus === 'ACTIVE') {
        openCreateAccountTab(saved.id);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'خطا در ثبت اطلاعات');
    }
  };

  const handleSavePersonnel = (e: React.FormEvent) => {
    submitPersonnelForm(e, false);
  };

  const handleDelete = (id: string) => {
    const target = HRService.getPersonnelById(id);
    if (target && !canEditPersonnel(target)) {
      if (target.jobLevel === 'مدیر ارشد سازمان' || target.jobLevel === 'مدیر پروژه') {
        showPageError('حذف پرونده پرسنلی مدیر ارشد سازمان فقط توسط مدیر کل سیستم امکان‌پذیر است.');
      } else {
        showPageError('شما مجاز به حذف این پرونده پرسنلی نمی‌باشید.');
      }
      return;
    }
    setDeleteLinkedAccount(true);
    setDeletePersonnelId(id);
  };

  const targetDeletePersonnel = useMemo(() => {
    if (!deletePersonnelId) return null;
    return personnelList.find(p => p.id === deletePersonnelId) || HRService.getPersonnelById(deletePersonnelId) || null;
  }, [deletePersonnelId, personnelList]);

  const targetDeleteLinkedUser = useMemo(() => {
    if (!targetDeletePersonnel) return null;
    if (targetDeletePersonnel.userId) {
      const byId = systemUsers.find(u => u.id === targetDeletePersonnel.userId);
      if (byId) return byId;
    }
    return systemUsers.find(u => u.personnelId === targetDeletePersonnel.id) || null;
  }, [targetDeletePersonnel, systemUsers]);

  const canAlsoDeleteLinkedUser = Boolean(
    targetDeleteLinkedUser &&
    targetDeleteLinkedUser.id !== currentUser?.id &&
    targetDeleteLinkedUser.username.trim().toLowerCase() !== (currentUser?.username || '').trim().toLowerCase() &&
    (targetDeleteLinkedUser.role !== 'ORG_ADMIN' || userRole === 'SYSTEM_ADMIN')
  );

  const confirmDelete = () => {
    if (deletePersonnelId) {
      const target = HRService.getPersonnelById(deletePersonnelId);
      if (target && !canEditPersonnel(target)) {
        if (target.jobLevel === 'مدیر ارشد سازمان' || target.jobLevel === 'مدیر پروژه') {
          showPageError('حذف پرونده پرسنلی مدیر ارشد سازمان فقط توسط مدیر کل سیستم امکان‌پذیر است.');
        } else {
          showPageError('شما مجاز به حذف این پرونده پرسنلی نمی‌باشید.');
        }
        return;
      }
      try {
        const willDeleteAccount = Boolean(deleteLinkedAccount && canAlsoDeleteLinkedUser);
        const deletedId = deletePersonnelId;
        HRService.deletePersonnel(deletedId, { deleteLinkedAccount: willDeleteAccount });
        DocumentCascadeService.afterDocumentDeleted({
          recordId: deletedId,
          relatedIds: target?.userId ? [String(target.userId)] : [],
          affectedKeys: ['hamyar_hr_personnel', 'system_admin_users'],
          eventsToDispatch: ['hr-updated'],
        });
        setDeletePersonnelId(null);
        setSuccessMessage(
          willDeleteAccount
            ? 'پرونده پرسنلی و حساب کاربری متصل به آن به‌طور کامل حذف شدند و از بازگشت جلوگیری گردید.'
            : 'پرونده پرسنلی با موفقیت حذف شد.'
        );
        setTimeout(() => setSuccessMessage(null), 4000);
        loadData();
      } catch (err: any) {
        setDeletePersonnelId(null);
        showPageError(err.message || 'خطا در حذف پرونده پرسنلی');
      }
    }
  };

  // All personnel visible in user's org/project scope (without search/column filters)
  const scopeBasePersonnel = useMemo(() => {
    return personnelList.filter(p => {
      if (userRole !== 'SYSTEM_ADMIN' && userOrgId) {
        if (p.orgId !== userOrgId) return false;
      } else if (filterOrgId !== 'ALL' && p.orgId !== filterOrgId) {
        return false;
      }

      const pProjectIds = (p.projectIds && p.projectIds.length > 0)
        ? p.projectIds.map(String)
        : (p.projectId ? [String(p.projectId)] : []);

      // When viewing ALL projects, SYSTEM_ADMIN sees all personnel across the selected organization scope,
      // and organizational users see all personnel registered in their own organization (even before project assignment)
      if (selectedProjectId === 'ALL') {
        if (userRole === 'SYSTEM_ADMIN' || (userOrgId && p.orgId === userOrgId)) {
          return true;
        }
      }

      if (accessibleProjectIds.length > 0) {
        const orgAssignedProjects = p.orgId
          ? SystemAdminService.getAssignedProjectsForOrg(p.orgId).map(String)
          : [];

        if (selectedProjectId !== 'ALL' && accessibleProjectIds.includes(String(selectedProjectId))) {
          const targetProjIdStr = String(selectedProjectId);
          // Strict per-project isolation when employee has explicit project assignments
          if (pProjectIds.length > 0) {
            if (!pProjectIds.includes(targetProjIdStr)) return false;
          } else if (!orgAssignedProjects.includes(targetProjIdStr)) {
            return false;
          }
        } else {
          if (pProjectIds.length > 0) {
            if (!pProjectIds.some(id => accessibleProjectIds.includes(id))) return false;
          } else if (orgAssignedProjects.length > 0 && !orgAssignedProjects.some(id => accessibleProjectIds.includes(id))) {
            return false;
          }
        }
      }
      return true;
    });
  }, [personnelList, filterOrgId, userRole, userOrgId, selectedProjectId, accessibleProjectIds]);

  // Filter Personnel List
  const filteredPersonnel = useMemo(() => {
    const filtered = scopeBasePersonnel.filter(p => {
      if (searchTerm.trim()) {
        const term = toEnglishDigits(searchTerm).trim().toLowerCase();
        const matchName = p.fullName.toLowerCase().includes(term);
        const matchCode = toEnglishDigits(p.personnelCode).toLowerCase().includes(term);
        const matchNational = toEnglishDigits(p.nationalCode || '').toLowerCase().includes(term);
        const matchFather = (p.fatherName || '').toLowerCase().includes(term);
        const matchTitle = (p.jobTitle || '').toLowerCase().includes(term);
        const matchDept = (p.department || '').toLowerCase().includes(term);
        const matchStudy = (p.fieldOfStudy || '').toLowerCase().includes(term);
        const matchSkill = (p.skills || []).some(s => s.title.toLowerCase().includes(term));
        if (!matchName && !matchCode && !matchNational && !matchFather && !matchTitle && !matchDept && !matchStudy && !matchSkill) return false;
      }

      if (filterJobLevel !== 'ALL' && p.jobLevel !== filterJobLevel) return false;
      if (filterStatus !== 'ALL' && p.employmentStatus !== filterStatus) return false;
      const hasAccount = Boolean(
        (p.userId && systemUsers.some(u => u.id === p.userId)) ||
        systemUsers.some(u => u.personnelId === p.id)
      );
      if (filterUserAccount === 'LINKED' && !hasAccount) return false;
      if (filterUserAccount === 'UNLINKED' && hasAccount) return false;
      if (filterSignature === 'HAS_SIGNATURE' && !p.signature) return false;
      if (filterSignature === 'NO_SIGNATURE' && !!p.signature) return false;

      if (filterExpiry !== 'ALL') {
        const pAlerts = getPersonnelExpiryAlerts(p, 30);
        if (filterExpiry === 'ALERTS' && pAlerts.length === 0) return false;
        if (filterExpiry === 'EXPIRED' && !pAlerts.some(a => a.status === 'EXPIRED')) return false;
        if (filterExpiry === 'EXPIRING_SOON' && !pAlerts.some(a => a.status === 'EXPIRING_SOON')) return false;
      }

      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'personnelCode') {
        const na = parseInt(toEnglishDigits(a.personnelCode), 10);
        const nb = parseInt(toEnglishDigits(b.personnelCode), 10);
        cmp = (!isNaN(na) && !isNaN(nb)) ? na - nb : a.personnelCode.localeCompare(b.personnelCode, 'fa');
      } else if (sortKey === 'fullName') {
        cmp = (a.fullName || '').localeCompare(b.fullName || '', 'fa');
      } else if (sortKey === 'jobLevel') {
        cmp = (a.jobLevel || '').localeCompare(b.jobLevel || '', 'fa');
      } else if (sortKey === 'hireDate') {
        cmp = (a.hireDate || '').localeCompare(b.hireDate || '', 'fa');
      } else if (sortKey === 'completeness') {
        cmp = calculatePersonnelCompleteness(a).score - calculatePersonnelCompleteness(b).score;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return sorted;
  }, [
    scopeBasePersonnel,
    searchTerm,
    filterJobLevel,
    filterStatus,
    filterUserAccount,
    filterSignature,
    filterExpiry,
    sortKey,
    sortDir,
  ]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchTerm,
    filterOrgId,
    selectedProjectId,
    filterJobLevel,
    filterStatus,
    filterUserAccount,
    filterSignature,
    filterExpiry,
    pageSize,
  ]);

  const expirySummary = useMemo(
    () => getPortfolioExpirySummary(scopeBasePersonnel, 30),
    [scopeBasePersonnel],
  );

  const totalPages = Math.max(1, Math.ceil(filteredPersonnel.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const paginatedPersonnel = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredPersonnel.slice(start, start + pageSize);
  }, [filteredPersonnel, safeCurrentPage, pageSize]);

  const hasActiveFilters = Boolean(
    searchTerm.trim() ||
    filterJobLevel !== 'ALL' ||
    filterStatus !== 'ALL' ||
    filterUserAccount !== 'ALL' ||
    filterSignature !== 'ALL' ||
    filterExpiry !== 'ALL'
  );

  const activeFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (searchTerm.trim()) parts.push(`جستجو: «${searchTerm.trim()}»`);
    if (filterJobLevel !== 'ALL') parts.push(`سمت: ${filterJobLevel}`);
    if (filterStatus !== 'ALL') {
      parts.push(`وضعیت: ${filterStatus === 'ACTIVE' ? 'شاغل' : filterStatus === 'ON_LEAVE' ? 'مرخصی' : 'قطع همکاری'}`);
    }
    if (filterSignature !== 'ALL') {
      parts.push(filterSignature === 'HAS_SIGNATURE' ? 'دارای امضا' : 'فاقد امضا');
    }
    if (filterUserAccount !== 'ALL') {
      parts.push(filterUserAccount === 'LINKED' ? 'دارای حساب' : 'فاقد حساب');
    }
    if (filterExpiry !== 'ALL') {
      parts.push(filterExpiry === 'EXPIRED' ? 'قرارداد/مدرک منقضی' : filterExpiry === 'EXPIRING_SOON' ? 'نزدیک به انقضا' : 'دارای هشدار انقضا');
    }
    return parts.join(' | ');
  }, [searchTerm, filterJobLevel, filterStatus, filterSignature, filterUserAccount, filterExpiry]);

  const activeScopeLabel = useMemo(() => {
    const parts: string[] = [];
    if (filterOrgId !== 'ALL') {
      const org = organizations.find(o => o.id === filterOrgId);
      if (org) parts.push(org.name);
    }
    if (selectedProjectId !== 'ALL') {
      const prj = accessibleProjects.find(p => String(p.id) === String(selectedProjectId));
      if (prj) parts.push(`پروژه ${prj.name}`);
    }
    return parts.length > 0 ? parts.join(' · ') : 'کل محدوده مجاز';
  }, [filterOrgId, organizations, selectedProjectId, accessibleProjects]);

  const toggleSort = (key: typeof sortKey) => {
    if (sortKey === key) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const openPrintModal = (kind: HrReportKind, selectedPersonnelId?: string) => {
    setPrintModalState({
      isOpen: true,
      initial: {
        kind,
        selectedPersonnelId,
        useActiveFilters: hasActiveFilters && kind !== 'DOSSIER',
      },
    });
  };

  // Statistics
  const stats = useMemo(() => {
    const total = filteredPersonnel.length;
    const active = filteredPersonnel.filter(p => p.employmentStatus === 'ACTIVE').length;
    const withAccount = filteredPersonnel.filter(p => Boolean(
      (p.userId && systemUsers.some(u => u.id === p.userId)) ||
      systemUsers.some(u => u.personnelId === p.id)
    )).length;
    const unassignedActive = scopeBasePersonnel.filter(p => {
      if (p.employmentStatus !== 'ACTIVE') return false;
      const hasAcc = Boolean(
        (p.userId && systemUsers.some(u => u.id === p.userId)) ||
        systemUsers.some(u => u.personnelId === p.id)
      );
      return !hasAcc;
    }).length;
    const withSignature = filteredPersonnel.filter(p => !!p.signature).length;
    return { total, active, withAccount, unassignedActive, withSignature };
  }, [filteredPersonnel, scopeBasePersonnel, systemUsers]);

  const scopedAccountsCount = useMemo(() => {
    const targetOrg = userRole !== 'SYSTEM_ADMIN' && userOrgId
      ? userOrgId
      : (filterOrgId !== 'ALL' ? filterOrgId : null);
    return targetOrg
      ? systemUsers.filter(u => u.orgId === targetOrg).length
      : systemUsers.filter(u => u.orgId !== 'SYSTEM').length;
  }, [systemUsers, userRole, userOrgId, filterOrgId]);

  const getOrgName = (orgId: string) => {
    const found = organizations.find(o => o.id === orgId);
    return found ? found.name : 'نامشخص';
  };

  const getLinkedUser = (userId?: string, personnelId?: string) => {
    if (userId) {
      const byId = systemUsers.find(u => u.id === userId);
      if (byId) return byId;
    }
    if (personnelId) {
      return systemUsers.find(u => u.personnelId === personnelId) || null;
    }
    return null;
  };

  const getEducationDegreeLabel = (deg?: string) => {
    switch (deg) {
      case 'BELOW_DIPLOMA': return 'زیر دیپلم';
      case 'DIPLOMA': return 'دیپلم';
      case 'ASSOCIATE': return 'کاردانی';
      case 'BACHELOR': return 'کارشناسی';
      case 'MASTER': return 'ارشد';
      case 'DOCTORATE': return 'دکتری';
      default: return 'نامشخص';
    }
  };

  return (
    <div className="space-y-6 animate-fadeIn dir-rtl" dir="rtl">
      {/* Header Description & Action Controls */}
      <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-2xl shrink-0">
              <Users size={28} />
            </div>
            <div>
              <h1 className="text-2xl font-black text-stone-800 dark:text-slate-100 tracking-tight">کارگزینی، پرونده‌های پرسنلی و دسترسی‌های سازمان</h1>
              <p className="text-xs font-semibold text-stone-500 dark:text-slate-400 mt-1">
                مدیریت یکپارچه مشخصات هویتی، امضای الکترونیکی، ساخت حساب کاربری و ماتریس ریز دسترسی‌های سامانه
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap w-full lg:w-auto">
            {/* Project Selector */}
            <div className="flex items-center gap-2 bg-amber-500/10 dark:bg-amber-500/20 px-3.5 py-2 rounded-2xl border border-amber-500/30">
              <Briefcase size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
              <select
                value={selectedProjectId}
                onChange={e => {
                  const val = e.target.value;
                  setSelectedProjectId(val);
                  localStorage.setItem("hamyar_selected_project_id", val);
                  window.dispatchEvent(new Event('storage'));
                  window.dispatchEvent(new CustomEvent('project-changed', { detail: { projectId: val } }));
                }}
                className="bg-transparent text-xs font-bold text-amber-800 dark:text-amber-300 outline-none cursor-pointer"
              >
                <option value="ALL">همه پروژه‌های مجاز ({accessibleProjects.length})</option>
                {accessibleProjects.map(proj => (
                  <option key={proj.id} value={proj.id}>
                    پروژه {proj.name} {proj.code ? `(${proj.code})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {userRole === 'SYSTEM_ADMIN' && (
              <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800 px-3 py-2 rounded-2xl border border-slate-200 dark:border-slate-700">
                <Building2 size={18} className="text-stone-500" />
                <select
                  value={filterOrgId}
                  onChange={e => setFilterOrgId(e.target.value)}
                  className="bg-transparent text-xs font-bold text-stone-700 dark:text-slate-200 outline-none cursor-pointer"
                >
                  <option value="ALL">همه سازمان‌ها</option>
                  {organizations.map(org => (
                    <option key={org.id} value={org.id}>{org.name}</option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() => openPrintModal('ROSTER')}
              disabled={scopeBasePersonnel.length === 0}
              className="bg-white dark:bg-slate-800 hover:bg-stone-100 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 rounded-2xl font-bold text-xs inline-flex items-center gap-1.5 shadow-xs transition-all whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
              title="پیش‌نمایش و چاپ رسمی فهرست، گزارش تحلیلی یا شناسنامه‌ها"
            >
              <Printer size={16} />
              <span>چاپ گزارش رسمی</span>
            </button>

            <button
              type="button"
              onClick={() => openPrintModal('ID_CARDS')}
              disabled={scopeBasePersonnel.length === 0}
              className="bg-white dark:bg-slate-800 hover:bg-stone-100 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 rounded-2xl font-bold text-xs inline-flex items-center gap-1.5 shadow-xs transition-all whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
              title="چاپ کارت شناسایی کارگاهی پرسنل"
            >
              <CreditCard size={16} />
              <span>کارت شناسایی</span>
            </button>

            <button
              type="button"
              onClick={() => exportPersonnelCsv(filteredPersonnel, organizations, projects, systemUsers, activeScopeLabel)}
              disabled={filteredPersonnel.length === 0}
              className="bg-white dark:bg-slate-800 hover:bg-stone-100 dark:hover:bg-slate-700 text-stone-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 rounded-2xl font-bold text-xs inline-flex items-center gap-1.5 shadow-xs transition-all whitespace-nowrap shrink-0 disabled:opacity-40 cursor-pointer"
              title="دریافت فایل اکسل (CSV) لیست پرسنل فعلی"
            >
              <FileSpreadsheet size={16} />
              <span>خروجی اکسل</span>
            </button>

            {canManagePersonnel && (
              <button
                onClick={handleOpenCreateModal}
                className="bg-amber-600 hover:bg-stone-900 text-white px-5 py-2.5 rounded-2xl font-bold text-xs md:text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-amber-600/20 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserPlus size={18} />
                <span>ثبت پرسنل جدید</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Inline Page Error Notification */}
      {pageError && (
        <div className="p-4 bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-400 rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-between gap-3 animate-scaleIn">
          <div className="flex items-center gap-2.5">
            <AlertCircle size={18} className="shrink-0" />
            <span>{pageError}</span>
          </div>
          <button
            type="button"
            onClick={() => setPageError(null)}
            className="p-1 rounded-lg hover:bg-red-500/10 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Success Notification */}
      {successMessage && (
        <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 rounded-2xl font-bold text-sm flex items-center gap-3 animate-scaleIn">
          <CheckCircle2 size={20} />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Unified 5-Card Interactive Stats Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <button
          type="button"
          onClick={() => {
            setViewMode('LIST');
            setFilterStatus('ALL');
            setFilterSignature('ALL');
            setFilterUserAccount('ALL');
          }}
          className="text-right bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-4 hover:border-amber-300 transition-all cursor-pointer"
        >
          <div className="p-3 bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-300 rounded-2xl shrink-0">
            <Users size={22} />
          </div>
          <div>
            <div className="text-2xl font-black text-stone-800 dark:text-slate-100 tabular-nums">{stats.total.toLocaleString('fa-IR')}</div>
            <div className="text-xs font-bold text-stone-500 dark:text-slate-400">کل پرونده‌های پرسنلی</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setViewMode('LIST');
            setFilterStatus('ACTIVE');
          }}
          className="text-right bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-4 hover:border-emerald-300 transition-all cursor-pointer"
        >
          <div className="p-3 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-2xl shrink-0">
            <UserCheck size={22} />
          </div>
          <div>
            <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">{stats.active.toLocaleString('fa-IR')}</div>
            <div className="text-xs font-bold text-stone-500 dark:text-slate-400">پرسنل شاغل (فعال)</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setViewMode('ACCOUNTS')}
          className="text-right bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-4 hover:border-blue-300 transition-all cursor-pointer"
        >
          <div className="p-3 bg-blue-500/10 text-blue-600 dark:text-blue-400 rounded-2xl shrink-0">
            <ShieldCheck size={22} />
          </div>
          <div>
            <div className="text-2xl font-black text-blue-600 dark:text-blue-400 tabular-nums">{stats.withAccount.toLocaleString('fa-IR')}</div>
            <div className="text-xs font-bold text-stone-500 dark:text-slate-400">دارای حساب کاربری</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setViewMode('ACCOUNTS')}
          className={`text-right p-5 rounded-3xl border shadow-sm flex items-center gap-4 transition-all cursor-pointer ${
            stats.unassignedActive > 0
              ? 'bg-purple-50/60 dark:bg-purple-950/20 border-purple-300 dark:border-purple-700/60 hover:border-purple-400'
              : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-purple-300'
          }`}
        >
          <div className="p-3 bg-purple-500/10 text-purple-600 dark:text-purple-400 rounded-2xl shrink-0">
            <Sparkles size={22} />
          </div>
          <div>
            <div className="text-2xl font-black text-purple-600 dark:text-purple-400 tabular-nums">{stats.unassignedActive.toLocaleString('fa-IR')}</div>
            <div className="text-xs font-bold text-stone-500 dark:text-slate-400">در انتظار تخصیص حساب</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setViewMode('LIST');
            setFilterSignature('HAS_SIGNATURE');
          }}
          className="text-right bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm flex items-center gap-4 hover:border-amber-300 transition-all cursor-pointer col-span-2 sm:col-span-1"
        >
          <div className="p-3 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-2xl shrink-0">
            <PenTool size={22} />
          </div>
          <div>
            <div className="text-2xl font-black text-amber-600 dark:text-amber-400 tabular-nums">{stats.withSignature.toLocaleString('fa-IR')}</div>
            <div className="text-xs font-bold text-stone-500 dark:text-slate-400">دارای امضای الکترونیکی</div>
          </div>
        </button>
      </div>

      {/* Unified Workspace View Switcher & Contract/Certificate Expiry Alert Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1.5 p-1.5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-x-auto">
          <button
            type="button"
            onClick={() => setViewMode('LIST')}
            className={`px-4 py-2 rounded-xl text-xs font-black inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
              viewMode === 'LIST'
                ? 'bg-stone-900 text-amber-400 dark:bg-amber-500 dark:text-stone-950 shadow-xs'
                : 'text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
            }`}
          >
            <Users size={15} />
            <span>پرونده‌های پرسنلی ({filteredPersonnel.length.toLocaleString('fa-IR')})</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('ACCOUNTS')}
            className={`px-4 py-2 rounded-xl text-xs font-black inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
              viewMode === 'ACCOUNTS'
                ? 'bg-stone-900 text-amber-400 dark:bg-amber-500 dark:text-stone-950 shadow-xs'
                : 'text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
            }`}
          >
            <Shield size={15} />
            <span>کاربران و دسترسی‌های سازمان ({scopedAccountsCount.toLocaleString('fa-IR')})</span>
            {stats.unassignedActive > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-amber-500 text-stone-950 text-[10px] font-black font-mono tabular-nums">
                {stats.unassignedActive.toLocaleString('fa-IR')} در انتظار
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setViewMode('ORG_CHART')}
            className={`px-4 py-2 rounded-xl text-xs font-black inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
              viewMode === 'ORG_CHART'
                ? 'bg-stone-900 text-amber-400 dark:bg-amber-500 dark:text-stone-950 shadow-xs'
                : 'text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
            }`}
          >
            <GitFork size={15} />
            <span>چارت سازمانی تعاملی</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode('DEPLOYMENT_EXPIRY')}
            className={`px-4 py-2 rounded-xl text-xs font-black inline-flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
              viewMode === 'DEPLOYMENT_EXPIRY'
                ? 'bg-stone-900 text-amber-400 dark:bg-amber-500 dark:text-stone-950 shadow-xs'
                : 'text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800'
            }`}
          >
            <LayoutGrid size={15} />
            <span>استقرار پروژه‌ای و پایش قرارداد/مدارک</span>
            {expirySummary.alerts.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-red-600 text-white text-[10px] font-mono tabular-nums">
                {expirySummary.alerts.length.toLocaleString('fa-IR')}
              </span>
            )}
          </button>
        </div>

        {expirySummary.alerts.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-red-50/90 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-xs">
            <ShieldAlert size={16} className="text-red-600 dark:text-red-400 shrink-0" />
            <span className="font-bold text-red-800 dark:text-red-300">
              هشدار کارگزینی: {expirySummary.expiredCount > 0 ? `${expirySummary.expiredCount.toLocaleString('fa-IR')} مورد منقضی` : ''}
              {expirySummary.expiredCount > 0 && expirySummary.expiringSoonCount > 0 ? ' و ' : ''}
              {expirySummary.expiringSoonCount > 0 ? `${expirySummary.expiringSoonCount.toLocaleString('fa-IR')} مورد در آستانه انقضا` : ''}
            </span>
            <button
              type="button"
              onClick={() => setViewMode('DEPLOYMENT_EXPIRY')}
              className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-black transition-colors cursor-pointer"
            >
              بررسی و تمدید
            </button>
          </div>
        )}
      </div>

      {viewMode === 'ACCOUNTS' && (
        <OrgUsers
          embeddedMode
          externalOrgId={userRole === 'SYSTEM_ADMIN' ? filterOrgId : userOrgId}
          onExternalOrgChange={(orgId) => {
            if (userRole === 'SYSTEM_ADMIN') {
              setFilterOrgId(orgId);
            }
          }}
          prefillPersonnelId={accountPrefillRequest?.createPersonnelId}
          prefillEditUserId={accountPrefillRequest?.editUserId}
          prefillNonce={accountPrefillRequest?.nonce}
          onPrefillConsumed={() => setAccountPrefillRequest(null)}
          onViewPersonnelDossier={(pid) => {
            const p = HRService.getPersonnelById(pid);
            if (p) setDossierPersonnel(p);
          }}
          onEditPersonnelDossier={(pid) => {
            const p = HRService.getPersonnelById(pid);
            if (p) handleEdit(p);
          }}
          onDataChanged={loadData}
        />
      )}

      {viewMode === 'ORG_CHART' && (
        <HrOrgChartView
          personnelList={scopeBasePersonnel}
          organizations={organizations}
          projects={projects}
          systemUsers={systemUsers}
          onSelectPersonnel={(p) => setDossierPersonnel(p)}
        />
      )}

      {viewMode === 'DEPLOYMENT_EXPIRY' && (
        <HrDeploymentMatrixView
          personnelList={scopeBasePersonnel}
          projects={accessibleProjects}
          organizations={organizations}
          onViewDossier={(p) => setDossierPersonnel(p)}
          onEditPersonnel={(p) => handleEdit(p)}
          canEditPersonnel={(p) => canEditPersonnel(p)}
        />
      )}

      {viewMode === 'LIST' && (
      <>
      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row gap-4">
          {/* Search Input */}
          <div className="flex-1 relative">
            <Search size={18} className="absolute right-4 top-1/2 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="جستجو بر اساس نام، نام پدر، کد پرسنلی، کد ملی، عنوان شغلی، رشته، مهارت..."
              className="w-full pr-11 pl-4 py-3 bg-stone-50 dark:bg-slate-800/80 rounded-2xl border border-slate-200/80 dark:border-slate-700 text-sm font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500 transition-all"
            />
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={filterJobLevel}
              onChange={e => setFilterJobLevel(e.target.value)}
              className="px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-700 dark:text-slate-200 outline-none focus:border-amber-500"
            >
              <option value="ALL">همه سمت‌ها</option>
              <option value="تکنسین">تکنسین</option>
              <option value="کارشناس">کارشناس</option>
              <option value="کارشناس ارشد">کارشناس ارشد</option>
              <option value="سرپرست واحد">سرپرست واحد</option>
              <option value="سرپرست کارگاه">سرپرست کارگاه</option>
              <option value="مدیر پروژه">مدیر پروژه</option>
              <option value="مدیر ارشد سازمان">مدیر ارشد سازمان</option>
            </select>

            <select
              value={filterStatus}
              onChange={e => setFilterStatus(e.target.value)}
              className="px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-700 dark:text-slate-200 outline-none focus:border-amber-500"
            >
              <option value="ALL">همه وضعیت‌های اشتغال</option>
              <option value="ACTIVE">شاغل (فعال)</option>
              <option value="ON_LEAVE">مرخصی / تعلیق</option>
              <option value="TERMINATED">قطع همکاری</option>
            </select>

            <select
              value={filterSignature}
              onChange={e => setFilterSignature(e.target.value)}
              className="px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-700 dark:text-slate-200 outline-none focus:border-amber-500"
            >
              <option value="ALL">همه وضعیت‌های امضا</option>
              <option value="HAS_SIGNATURE">دارای امضای رسمی</option>
              <option value="NO_SIGNATURE">فاقد امضا</option>
            </select>

            <select
              value={filterUserAccount}
              onChange={e => setFilterUserAccount(e.target.value)}
              className="px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-700 dark:text-slate-200 outline-none focus:border-amber-500"
            >
              <option value="ALL">همه حساب‌های کاربری</option>
              <option value="LINKED">دارای حساب کاربری سیستم</option>
              <option value="UNLINKED">بدون حساب کاربری</option>
            </select>

            <select
              value={filterExpiry}
              onChange={e => setFilterExpiry(e.target.value as any)}
              className="px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-700 dark:text-slate-200 outline-none focus:border-amber-500"
            >
              <option value="ALL">همه وضعیت‌های قرارداد/مدارک</option>
              <option value="ALERTS">دارای هشدار انقضا</option>
              <option value="EXPIRED">منقضی‌شده</option>
              <option value="EXPIRING_SOON">در آستانه انقضا (≤ ۳۰ روز)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Personnel Table */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-700/80">
                <th className="p-4 text-xs font-black text-stone-600 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={() => toggleSort('personnelCode')}
                    className="inline-flex items-center gap-1 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                  >
                    <span>کد</span>
                    <ArrowUpDown size={12} />
                  </button>
                </th>
                <th className="p-4 text-xs font-black text-stone-600 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={() => toggleSort('fullName')}
                    className="inline-flex items-center gap-1 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                  >
                    <span>نام و نام خانوادگی</span>
                    <ArrowUpDown size={12} />
                  </button>
                </th>
                <th className="p-4 text-xs font-black text-stone-600 dark:text-slate-400">مشخصات هویتی و تحصیلی</th>
                <th className="p-4 text-xs font-black text-stone-600 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={() => toggleSort('jobLevel')}
                    className="inline-flex items-center gap-1 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                  >
                    <span>سازمان، سمت و پروژه</span>
                    <ArrowUpDown size={12} />
                  </button>
                </th>
                <th className="p-4 text-xs font-black text-stone-600 dark:text-slate-400">اطلاعات تماس</th>
                <th className="p-4 text-xs font-black text-stone-600 dark:text-slate-400">امضای الکترونیکی</th>
                <th className="p-4 text-xs font-black text-stone-600 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={() => toggleSort('completeness')}
                    className="inline-flex items-center gap-1 hover:text-stone-900 dark:hover:text-white cursor-pointer"
                  >
                    <span>حساب و تکمیل</span>
                    <ArrowUpDown size={12} />
                  </button>
                </th>
                <th className="p-4 text-xs font-black text-stone-600 dark:text-slate-400 text-center">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {paginatedPersonnel.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-12 text-center text-stone-400 dark:text-slate-500 font-bold text-sm">
                    هیچ پرسنلی با مشخصات درخواستی یافت نشد.
                  </td>
                </tr>
              ) : (
                paginatedPersonnel.map(personnel => {
                  const linkedUser = getLinkedUser(personnel.userId, personnel.id);
                  const completeness = calculatePersonnelCompleteness(personnel);
                  const assignedProjNames = resolvePersonnelProjectTitles(personnel, projects);

                  return (
                    <tr key={personnel.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors">
                      <td className="p-4 font-mono tabular-nums font-bold text-xs text-amber-700 dark:text-amber-400">
                        #{personnel.personnelCode}
                      </td>

                      <td className="p-4">
                        <div className="flex items-center gap-3">
                          {personnel.photo ? (
                            <img
                              src={personnel.photo}
                              alt={personnel.fullName}
                              className="w-11 h-11 rounded-2xl object-cover shrink-0 border border-slate-200 dark:border-slate-700 shadow-xs"
                            />
                          ) : (
                            <div className={`w-11 h-11 rounded-2xl flex items-center justify-center font-black text-sm shrink-0 ${
                              personnel.gender === 'female' 
                                ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-200/50 dark:border-purple-800/40' 
                                : 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-200/50 dark:border-blue-800/40'
                            }`}>
                              {personnel.firstName.slice(0, 1)}
                            </div>
                          )}
                          <div>
                            <div className="font-black text-sm text-stone-800 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                              <span>{personnel.fullName}</span>
                              {personnel.employmentStatus === 'TERMINATED' && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300">
                                  قطع همکاری
                                </span>
                              )}
                              {personnel.employmentStatus === 'ON_LEAVE' && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                                  مرخصی
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-stone-400 dark:text-slate-500 mt-0.5">
                              {personnel.fatherName && <span>فرزند: {personnel.fatherName}</span>}
                              {personnel.nationalCode && <span className="font-mono tabular-nums">ک.م: {personnel.nationalCode}</span>}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="p-4">
                        <div className="space-y-1 text-xs">
                          <div className="flex items-center gap-1.5 text-stone-700 dark:text-slate-300 font-medium">
                            <GraduationCap size={13} className="text-stone-400 shrink-0" />
                            <span>{getEducationDegreeLabel(personnel.educationDegree)}</span>
                            {personnel.fieldOfStudy && <span className="text-stone-500">({personnel.fieldOfStudy})</span>}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-stone-400">
                            <span>{personnel.maritalStatus === 'MARRIED' ? 'متأهل' : 'مجرد'}</span>
                            {personnel.skills && personnel.skills.length > 0 && (
                              <span className="bg-stone-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-[10px] text-stone-600 dark:text-slate-300 tabular-nums">
                                {personnel.skills.length.toLocaleString('fa-IR')} مهارت
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="p-4">
                        <div className="font-bold text-xs text-stone-800 dark:text-slate-100">
                          {getOrgName(personnel.orgId)}
                        </div>
                        <div className="text-[11px] text-amber-700 dark:text-amber-400 font-semibold mt-0.5">
                          {personnel.jobLevel} {personnel.jobTitle ? `— ${personnel.jobTitle}` : ''}
                        </div>
                        <div className="text-[10px] text-stone-400 truncate max-w-[210px]" title={assignedProjNames.join('، ')}>
                          بخش: {personnel.department || 'عمومی'}
                          {assignedProjNames.length > 0 && ` · پروژه: ${assignedProjNames.slice(0, 2).join('، ')}${assignedProjNames.length > 2 ? '…' : ''}`}
                        </div>
                        {(() => {
                          const pAlerts = getPersonnelExpiryAlerts(personnel, 30);
                          const hasExp = pAlerts.some(a => a.status === 'EXPIRED');
                          const hasSoon = pAlerts.some(a => a.status === 'EXPIRING_SOON');
                          const attCount = (personnel.attachments || []).length;
                          if (!hasExp && !hasSoon && attCount === 0) return null;
                          return (
                            <div className="flex items-center flex-wrap gap-1 mt-1">
                              {hasExp && (
                                <span
                                  className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 text-[9.5px] font-black inline-flex items-center gap-0.5"
                                  title={pAlerts.map(a => `${a.itemTitle}: ${a.label}`).join('\n')}
                                >
                                  <ShieldAlert size={10} />
                                  منقضی
                                </span>
                              )}
                              {!hasExp && hasSoon && (
                                <span
                                  className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[9.5px] font-black inline-flex items-center gap-0.5"
                                  title={pAlerts.map(a => `${a.itemTitle}: ${a.label}`).join('\n')}
                                >
                                  <Clock size={10} />
                                  انقضا نزدیک
                                </span>
                              )}
                              {attCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 text-[9.5px] font-bold inline-flex items-center gap-0.5 tabular-nums">
                                  <Paperclip size={9} />
                                  {attCount.toLocaleString('fa-IR')} سند
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      <td className="p-4">
                        <div className="space-y-1 text-xs">
                          {personnel.mobile ? (
                            <div className="flex items-center gap-1.5 font-mono tabular-nums text-stone-700 dark:text-slate-300 dir-ltr justify-end">
                              <span>{personnel.mobile}</span>
                              <Phone size={12} className="text-stone-400" />
                            </div>
                          ) : (
                            <span className="text-stone-300 dark:text-slate-600">---</span>
                          )}
                          {personnel.email && (
                            <div className="text-[11px] text-stone-400 font-mono truncate max-w-[150px] dir-ltr text-right">
                              {personnel.email}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="p-4">
                        {personnel.signature ? (
                          <div className="flex items-center gap-2">
                            <div className="w-12 h-7 bg-white rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center p-0.5 overflow-hidden shadow-xs">
                              <img
                                src={personnel.signature}
                                alt="امضا"
                                className="max-h-full max-w-full object-contain"
                              />
                            </div>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 whitespace-nowrap">
                              <ShieldCheck size={11} />
                              معتبر
                            </span>
                          </div>
                        ) : (
                          <span className="inline-block px-2.5 py-1 rounded-xl text-[11px] font-medium bg-stone-100 dark:bg-slate-800/80 text-stone-400 dark:text-slate-500 whitespace-nowrap">
                            بدون امضا
                          </span>
                        )}
                      </td>

                      <td className="p-4">
                        <div className="space-y-1.5">
                          {linkedUser ? (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1 flex-wrap">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-blue-500/10 text-blue-700 dark:text-blue-400">
                                  <CheckCircle2 size={12} />
                                  {linkedUser.username}
                                </span>
                                {canManagePersonnel && (
                                  <button
                                    type="button"
                                    onClick={() => openEditAccountTab(linkedUser.id)}
                                    className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 hover:bg-amber-200 text-amber-800 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 dark:text-amber-300 transition-colors cursor-pointer"
                                    title="ویرایش حساب کاربری و ماتریس دسترسی"
                                  >
                                    دسترسی‌ها
                                  </button>
                                )}
                              </div>
                              <div className="text-[10px] text-stone-400 font-semibold">
                                {linkedUser.isActive === false ? 'مسدود / غیرفعال' : linkedUser.role === 'ORG_ADMIN' ? 'مدیر ارشد' : linkedUser.role === 'ORG_MANAGER' ? 'سرپرست کارگاه' : 'کاربر سیستم'}
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="inline-block px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-stone-100 dark:bg-slate-800/80 text-stone-500 dark:text-slate-400">
                                فاقد حساب
                              </span>
                              {personnel.employmentStatus === 'ACTIVE' && canManagePersonnel && (
                                <button
                                  type="button"
                                  onClick={() => openCreateAccountTab(personnel.id)}
                                  className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap cursor-pointer"
                                  title="ایجاد مستقیم حساب کاربری برای این پرسنل"
                                >
                                  + ساخت اکانت
                                </button>
                              )}
                            </div>
                          )}

                          <div className="flex items-center gap-1.5" title={completeness.missing.length ? `موارد ناقص: ${completeness.missing.join('، ')}` : 'پرونده تکمیل شده است'}>
                            <div className="w-16 h-1.5 rounded-full bg-stone-200 dark:bg-slate-700 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${completeness.score >= 85 ? 'bg-emerald-500' : completeness.score >= 55 ? 'bg-amber-500' : 'bg-red-500'}`}
                                style={{ width: `${completeness.score}%` }}
                              />
                            </div>
                            <span className="text-[10px] font-mono tabular-nums font-bold text-stone-500 dark:text-slate-400">
                              {completeness.score.toLocaleString('fa-IR')}٪
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="p-4">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => setDossierPersonnel(personnel)}
                            className="p-2 text-stone-600 hover:text-blue-600 hover:bg-blue-50 dark:text-slate-400 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
                            title="مشاهده شناسنامه و پرونده کامل پرسنل"
                          >
                            <Eye size={16} />
                          </button>

                          <button
                            type="button"
                            onClick={() => openPrintModal('DOSSIER', personnel.id)}
                            className="p-2 text-stone-600 hover:text-stone-900 hover:bg-stone-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
                            title="پیش‌نمایش و چاپ رسمی A4 شناسنامه پرسنلی"
                          >
                            <Printer size={16} />
                          </button>

                          {canEditPersonnel(personnel) ? (
                            <>
                              <button
                                onClick={() => handleEdit(personnel)}
                                className="p-2 text-stone-600 hover:text-amber-600 hover:bg-amber-50 dark:text-slate-400 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
                                title="ویرایش پرونده"
                              >
                                <Edit3 size={16} />
                              </button>
                              <button
                                onClick={() => handleDelete(personnel.id)}
                                className="p-2 text-stone-600 hover:text-red-600 hover:bg-red-50 dark:text-slate-400 dark:hover:bg-slate-800 rounded-xl transition-all cursor-pointer"
                                title="حذف پرسنل"
                              >
                                <Trash2 size={16} />
                              </button>
                            </>
                          ) : (
                            <span 
                              className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2 py-1 rounded-xl border border-amber-200 dark:border-amber-800/50 flex items-center justify-center gap-1 font-semibold"
                              title={
                                (personnel.jobLevel === 'مدیر پروژه' || personnel.jobLevel === 'مدیر ارشد سازمان')
                                  ? 'مدیریت توسط مدیر کل سیستم'
                                  : 'عدم دسترسی به ویرایش یا حذف این پرونده'
                              }
                            >
                              <Lock size={12} className="text-amber-600 dark:text-amber-400" />
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {filteredPersonnel.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-800/30 text-xs">
            <div className="text-stone-500 dark:text-slate-400 font-bold tabular-nums">
              نمایش {(((safeCurrentPage - 1) * pageSize) + 1).toLocaleString('fa-IR')} تا {Math.min(safeCurrentPage * pageSize, filteredPersonnel.length).toLocaleString('fa-IR')} از {filteredPersonnel.length.toLocaleString('fa-IR')} پرونده
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className="text-stone-500 dark:text-slate-400 text-[11px]">در صفحه:</span>
                <select
                  value={pageSize}
                  onChange={e => setPageSize(Number(e.target.value))}
                  className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-stone-700 dark:text-slate-200 outline-none cursor-pointer"
                >
                  <option value={10}>۱۰</option>
                  <option value={15}>۱۵</option>
                  <option value={25}>۲۵</option>
                  <option value={50}>۵۰</option>
                </select>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safeCurrentPage <= 1}
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-stone-600 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                  title="صفحه قبل"
                >
                  <ChevronRight size={15} />
                </button>
                <span className="px-2.5 font-bold text-stone-700 dark:text-slate-200 tabular-nums">
                  {safeCurrentPage.toLocaleString('fa-IR')} / {totalPages.toLocaleString('fa-IR')}
                </span>
                <button
                  type="button"
                  disabled={safeCurrentPage >= totalPages}
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-stone-600 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                  title="صفحه بعد"
                >
                  <ChevronLeft size={15} />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      </>
      )}

      {/* Comprehensive Personnel Create/Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-4xl shadow-2xl animate-scaleIn max-h-[92vh] flex flex-col border border-slate-200 dark:border-slate-800 overflow-hidden">
            
            {/* Modal Header */}
            <div className="flex justify-between items-center px-6 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-2xl">
                  <UserPlus size={22} />
                </div>
                <div>
                  <h2 className="text-lg font-black text-stone-800 dark:text-slate-100">
                    {editingPersonnel ? 'ویرایش پرونده و شناسنامه پرسنلی' : 'ثبت پرسنل جدید در منابع انسانی'}
                  </h2>
                  <p className="text-xs text-stone-500 dark:text-slate-400">
                    تکمیل اطلاعات فردی، سوابق تحصیلی و شغلی، مهارت‌ها و امضای الکترونیکی رسمی
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-2 text-stone-400 hover:text-stone-700 dark:hover:text-slate-200 rounded-xl"
              >
                <XCircle size={22} />
              </button>
            </div>

            {/* Modal Navigation Tabs */}
            <div className="flex items-center gap-1 px-6 pt-3 border-b border-slate-100 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-800/30 overflow-x-auto shrink-0">
              <button
                type="button"
                onClick={() => setModalTab('personal')}
                className={`px-4 py-2.5 text-xs font-bold rounded-t-2xl transition-all border-b-2 flex items-center gap-2 whitespace-nowrap ${
                  modalTab === 'personal'
                    ? 'border-amber-500 text-amber-600 dark:text-amber-400 bg-white dark:bg-slate-900 shadow-xs'
                    : 'border-transparent text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
                }`}
              >
                <User size={15} />
                ۱. اطلاعات هویتی و فردی
              </button>

              <button
                type="button"
                onClick={() => setModalTab('education_org')}
                className={`px-4 py-2.5 text-xs font-bold rounded-t-2xl transition-all border-b-2 flex items-center gap-2 whitespace-nowrap ${
                  modalTab === 'education_org'
                    ? 'border-amber-500 text-amber-600 dark:text-amber-400 bg-white dark:bg-slate-900 shadow-xs'
                    : 'border-transparent text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
                }`}
              >
                <GraduationCap size={15} />
                ۲. تحصیلات و سازمانی
              </button>

              <button
                type="button"
                onClick={() => setModalTab('contracts_certs')}
                className={`px-4 py-2.5 text-xs font-bold rounded-t-2xl transition-all border-b-2 flex items-center gap-2 whitespace-nowrap ${
                  modalTab === 'contracts_certs'
                    ? 'border-amber-500 text-amber-600 dark:text-amber-400 bg-white dark:bg-slate-900 shadow-xs'
                    : 'border-transparent text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
                }`}
              >
                <FileCheck size={15} />
                ۳. قرارداد، بیمه و گواهینامه ({formData.certificates?.length || 0})
              </button>

              <button
                type="button"
                onClick={() => setModalTab('experience')}
                className={`px-4 py-2.5 text-xs font-bold rounded-t-2xl transition-all border-b-2 flex items-center gap-2 whitespace-nowrap ${
                  modalTab === 'experience'
                    ? 'border-amber-500 text-amber-600 dark:text-amber-400 bg-white dark:bg-slate-900 shadow-xs'
                    : 'border-transparent text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
                }`}
              >
                <Briefcase size={15} />
                ۴. سوابق کاری ({formData.workExperiences?.length || 0})
              </button>

              <button
                type="button"
                onClick={() => setModalTab('skills')}
                className={`px-4 py-2.5 text-xs font-bold rounded-t-2xl transition-all border-b-2 flex items-center gap-2 whitespace-nowrap ${
                  modalTab === 'skills'
                    ? 'border-amber-500 text-amber-600 dark:text-amber-400 bg-white dark:bg-slate-900 shadow-xs'
                    : 'border-transparent text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
                }`}
              >
                <Award size={15} />
                ۵. مهارت‌ها ({formData.skills?.length || 0})
              </button>

              <button
                type="button"
                onClick={() => setModalTab('documents_history')}
                className={`px-4 py-2.5 text-xs font-bold rounded-t-2xl transition-all border-b-2 flex items-center gap-2 whitespace-nowrap ${
                  modalTab === 'documents_history'
                    ? 'border-amber-500 text-amber-600 dark:text-amber-400 bg-white dark:bg-slate-900 shadow-xs'
                    : 'border-transparent text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
                }`}
              >
                <Paperclip size={15} />
                ۶. مدارک و سوابق انتساب ({formData.attachments?.length || 0})
              </button>

              <button
                type="button"
                onClick={() => setModalTab('signature')}
                className={`px-4 py-2.5 text-xs font-bold rounded-t-2xl transition-all border-b-2 flex items-center gap-2 whitespace-nowrap ${
                  modalTab === 'signature'
                    ? 'border-amber-500 text-amber-600 dark:text-amber-400 bg-white dark:bg-slate-900 shadow-xs'
                    : 'border-transparent text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
                }`}
              >
                <PenTool size={15} />
                ۷. امضای الکترونیکی
                {formData.signature && <span className="w-2 h-2 rounded-full bg-emerald-500"></span>}
              </button>
            </div>

            {/* Error Message */}
            {errorMessage && (
              <div className="mx-6 mt-4 p-3.5 bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 rounded-2xl font-bold text-xs flex items-center gap-2 shrink-0">
                <AlertCircle size={18} />
                {errorMessage}
              </div>
            )}

            {/* Form Body */}
            <form onSubmit={handleSavePersonnel} className="flex flex-col flex-1 overflow-hidden">
              <div className="p-6 md:p-8 space-y-6 overflow-y-auto flex-1">
                
                {/* TAB 1: اطلاعات هویتی و فردی */}
                {modalTab === 'personal' && (
                  <div className="space-y-5 animate-fadeIn">
                    {/* Hero Personnel Photo & Live Identity Card */}
                    <div className="p-5 rounded-3xl bg-gradient-to-l from-amber-50/70 via-white to-stone-50/90 dark:from-slate-800/70 dark:via-slate-900 dark:to-slate-800/50 border border-amber-200/60 dark:border-slate-700/80 shadow-xs">
                      <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
                        <input
                          id="hr-personnel-photo-input"
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            try {
                              setErrorMessage(null);
                              const dataUrl = await processPersonnelPhoto(file);
                              setFormData((prev) => ({ ...prev, photo: dataUrl }));
                            } catch (err: any) {
                              setErrorMessage(err?.message || 'خطا در بارگذاری تصویر پرسنلی');
                            }
                          }}
                        />
                        <label
                          htmlFor="hr-personnel-photo-input"
                          className="relative group cursor-pointer shrink-0 block"
                          title="انتخاب یا تغییر عکس پرسنلی"
                        >
                          {formData.photo ? (
                            <div className="w-28 h-28 rounded-3xl overflow-hidden border-2 border-amber-400/80 dark:border-amber-500/60 shadow-md bg-white dark:bg-slate-800">
                              <img
                                src={formData.photo}
                                alt="عکس پرسنلی"
                                className="w-full h-full object-cover"
                              />
                            </div>
                          ) : (
                            <div className="w-28 h-28 rounded-3xl border-2 border-dashed border-amber-300 dark:border-slate-600 bg-white/80 dark:bg-slate-800/80 flex flex-col items-center justify-center gap-1.5 text-stone-400 dark:text-slate-500 group-hover:border-amber-500 group-hover:text-amber-600 transition-colors">
                              <Camera size={26} />
                              <span className="text-[10px] font-black">عکس پرسنلی</span>
                            </div>
                          )}
                          <div className="absolute inset-0 rounded-3xl bg-stone-950/50 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center text-white gap-1">
                            <Camera size={20} />
                            <span className="text-[10px] font-bold">
                              {formData.photo ? 'تغییر تصویر' : 'آپلود تصویر'}
                            </span>
                          </div>
                        </label>

                        <div className="flex-1 min-w-0 text-center sm:text-right space-y-2.5">
                          <div>
                            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                              <span className="text-base font-black text-stone-900 dark:text-white">
                                {`${formData.firstName || ''} ${formData.lastName || ''}`.trim() || 'نام و نام خانوادگی پرسنل'}
                              </span>
                              {formData.personnelCode && (
                                <span className="px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-mono text-[11px] font-black">
                                  #{formData.personnelCode}
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-bold text-stone-500 dark:text-slate-400 mt-1">
                              {formData.jobTitle || formData.jobLevel || 'سمت سازمانی'}
                              {formData.orgId ? ` — ${getOrgName(formData.orgId)}` : ''}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                            <label
                              htmlFor="hr-personnel-photo-input"
                              className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-black inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition-all"
                            >
                              <Upload size={14} />
                              {formData.photo ? 'تعویض عکس پرسنلی' : 'آپلود عکس پرسنلی'}
                            </label>

                            {formData.photo && (
                              <button
                                type="button"
                                onClick={() => setFormData((prev) => ({ ...prev, photo: undefined }))}
                                className="px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/50 text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer"
                              >
                                <X size={14} />
                                حذف تصویر
                              </button>
                            )}
                          </div>

                          <p className="text-[11px] font-medium text-stone-400 dark:text-slate-500">
                            این تصویر در پروفایل کاربری بالای سامانه، کارتابل مدیریت کاربران و شناسنامه پرسنلی نمایش داده می‌شود.
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">کد پرسنلی *</label>
                        <input
                          type="text"
                          required
                          value={formData.personnelCode || ''}
                          onChange={e => setFormData({ ...formData, personnelCode: toEnglishDigits(e.target.value) })}
                          className={`w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border text-xs font-mono font-bold text-stone-800 dark:text-slate-100 outline-none ${
                            liveFieldWarnings.personnelCode ? 'border-red-400 focus:border-red-500' : 'border-slate-200 dark:border-slate-700 focus:border-amber-500'
                          }`}
                        />
                        {liveFieldWarnings.personnelCode && (
                          <p className="text-[10.5px] font-bold text-red-600 dark:text-red-400 mt-1">{liveFieldWarnings.personnelCode}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">کد ملی</label>
                        <input
                          type="text"
                          value={formData.nationalCode || ''}
                          onChange={e => setFormData({ ...formData, nationalCode: toEnglishDigits(e.target.value).replace(/[^\d]/g, '').slice(0, 10) })}
                          placeholder="۱۰ رقم کد ملی"
                          className={`w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border text-xs font-mono font-bold text-stone-800 dark:text-slate-100 outline-none ${
                            liveFieldWarnings.nationalCode ? 'border-red-400 focus:border-red-500' : 'border-slate-200 dark:border-slate-700 focus:border-amber-500'
                          }`}
                        />
                        {liveFieldWarnings.nationalCode && (
                          <p className="text-[10.5px] font-bold text-red-600 dark:text-red-400 mt-1">{liveFieldWarnings.nationalCode}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">شماره شناسنامه</label>
                        <input
                          type="text"
                          value={formData.birthCertificateNumber || ''}
                          onChange={e => setFormData({ ...formData, birthCertificateNumber: e.target.value })}
                          placeholder="شماره شناسنامه"
                          className="w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">نام *</label>
                        <input
                          type="text"
                          required
                          value={formData.firstName || ''}
                          onChange={e => setFormData({ ...formData, firstName: e.target.value })}
                          placeholder="مثلاً: علی"
                          className="w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">نام خانوادگی *</label>
                        <input
                          type="text"
                          required
                          value={formData.lastName || ''}
                          onChange={e => setFormData({ ...formData, lastName: e.target.value })}
                          placeholder="مثلاً: احمدی"
                          className="w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">نام پدر</label>
                        <input
                          type="text"
                          value={formData.fatherName || ''}
                          onChange={e => setFormData({ ...formData, fatherName: e.target.value })}
                          placeholder="نام پدر"
                          className="w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">جنسیت</label>
                        <select
                          value={formData.gender || 'male'}
                          onChange={e => {
                            const gen = e.target.value as 'male' | 'female';
                            setFormData(prev => ({
                              ...prev,
                              gender: gen,
                              militaryStatus: gen === 'female' ? 'EXEMPT_FEMALE' : (prev.militaryStatus === 'EXEMPT_FEMALE' ? 'COMPLETED' : prev.militaryStatus)
                            }));
                          }}
                          className="w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
                        >
                          <option value="male">مرد</option>
                          <option value="female">زن</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">وضعیت تأهل</label>
                        <select
                          value={formData.maritalStatus || 'SINGLE'}
                          onChange={e => setFormData({ ...formData, maritalStatus: e.target.value as any })}
                          className="w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
                        >
                          <option value="SINGLE">مجرد</option>
                          <option value="MARRIED">متأهل</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">وضعیت نظام وظیفه</label>
                        <select
                          disabled={formData.gender === 'female'}
                          value={formData.gender === 'female' ? 'EXEMPT_FEMALE' : (formData.militaryStatus || 'COMPLETED')}
                          onChange={e => setFormData({ ...formData, militaryStatus: e.target.value as any })}
                          className="w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500 disabled:opacity-60"
                        >
                          {formData.gender === 'female' ? (
                            <option value="EXEMPT_FEMALE">عدم شمولیت (بانوان)</option>
                          ) : (
                            <>
                              <option value="COMPLETED">کارت پایان خدمت</option>
                              <option value="PERMANENT_EXEMPTION">معافیت دائم</option>
                              <option value="EDUCATIONAL_EXEMPTION">معافیت تحصیلی</option>
                              <option value="MEDICAL_EXEMPTION">معافیت پزشکی</option>
                              <option value="SUBJECT">مشمول خدمت</option>
                            </>
                          )}
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 2: تحصیلات و مشخصات سازمانی */}
                {modalTab === 'education_org' && (
                  <div className="space-y-5 animate-fadeIn">
                    
                    {/* Education Fields */}
                    <div className="p-4 bg-blue-50/40 dark:bg-slate-800/40 rounded-2xl border border-blue-100 dark:border-slate-700 space-y-4">
                      <h4 className="text-xs font-black text-blue-900 dark:text-blue-300 flex items-center gap-1.5">
                        <GraduationCap size={16} />
                        اطلاعات تحصیلی و دانشگاهی
                      </h4>

                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-1.5">مدرک تحصیلی</label>
                          <select
                            value={formData.educationDegree || 'BACHELOR'}
                            onChange={e => setFormData({ ...formData, educationDegree: e.target.value as any })}
                            className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
                          >
                            <option value="BELOW_DIPLOMA">زیر دیپلم</option>
                            <option value="DIPLOMA">دیپلم</option>
                            <option value="ASSOCIATE">کاردانی (فوق دیپلم)</option>
                            <option value="BACHELOR">کارشناسی (لیسانس)</option>
                            <option value="MASTER">کارشناسی ارشد (فوق لیسانس)</option>
                            <option value="DOCTORATE">دکتری تخصصی (PhD)</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-1.5">رشته تحصیلی</label>
                          <input
                            type="text"
                            value={formData.fieldOfStudy || ''}
                            onChange={e => setFormData({ ...formData, fieldOfStudy: e.target.value })}
                            placeholder="مثلاً: مهندسی عمران"
                            className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-1.5">دانشگاه / مؤسسه آموزشی</label>
                          <input
                            type="text"
                            value={formData.university || ''}
                            onChange={e => setFormData({ ...formData, university: e.target.value })}
                            placeholder="مثلاً: دانشگاه تهران"
                            className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-1.5">تاریخ فارغ‌التحصیلی</label>
                          <ShamsiDatePicker
                            value={formData.graduationDate || ''}
                            onChange={val => setFormData({ ...formData, graduationDate: val })}
                            placeholder="مثلاً: ۱۳۹۸/۰۶/۳۱"
                            inputClassName="!px-3.5 !py-2.5 !bg-white dark:!bg-slate-900 !rounded-xl !border-slate-200 dark:!border-slate-700 !text-xs !font-mono !font-bold !text-stone-800 dark:!text-slate-100 outline-none focus:!border-amber-500 !text-center"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Org and Job */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">سازمان متبوع *</label>
                        <select
                          required
                          value={formData.orgId || ''}
                          disabled={userRole !== 'SYSTEM_ADMIN'}
                          onChange={e => setFormData({ ...formData, orgId: e.target.value })}
                          className="w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500 disabled:opacity-60"
                        >
                          <option value="">انتخاب سازمان...</option>
                          {organizations.map(org => (
                            <option key={org.id} value={org.id}>{org.name}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">سمت سازمانی *</label>
                        <select
                          required
                          value={formData.jobLevel || 'کارشناس'}
                          onChange={e => setFormData({ ...formData, jobLevel: e.target.value })}
                          className="w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
                        >
                          <option value="تکنسین">تکنسین</option>
                          <option value="کارشناس">کارشناس</option>
                          <option value="کارشناس ارشد">کارشناس ارشد</option>
                          <option value="سرپرست واحد">سرپرست واحد</option>
                          <option 
                            value="سرپرست کارگاه" 
                            disabled={userRole !== 'SYSTEM_ADMIN' && (!isProjectManager || Boolean(existingOrgSupervisor))}
                          >
                            سرپرست کارگاه {
                              userRole === 'SYSTEM_ADMIN'
                                ? ''
                                : !isProjectManager
                                  ? '(فقط مدیر پروژه)'
                                  : existingOrgSupervisor
                                    ? '(حداکثر ۱ نفر در سازمان)'
                                    : ''
                            }
                          </option>
                          <option value="مدیر پروژه" disabled={userRole !== 'SYSTEM_ADMIN'}>
                            مدیر پروژه {userRole !== 'SYSTEM_ADMIN' ? '(فقط مدیر کل سیستم)' : ''}
                          </option>
                          <option value="مدیر ارشد سازمان" disabled={userRole !== 'SYSTEM_ADMIN'}>
                            مدیر ارشد سازمان {userRole !== 'SYSTEM_ADMIN' ? '(فقط مدیر کل سیستم)' : ''}
                          </option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">واحد / دپارتمان</label>
                        <input
                          type="text"
                          list="hr-departments-list"
                          value={formData.department || ''}
                          onChange={e => setFormData({ ...formData, department: e.target.value })}
                          placeholder="مثلاً: دفتر فنی، کارگاه، HSE"
                          className="w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
                        />
                        <datalist id="hr-departments-list">
                          <option value="دفتر فنی" />
                          <option value="اجرا و کارگاه" />
                          <option value="کنترل پروژه و برنامه‌ریزی" />
                          <option value="کنترل کیفیت (QC)" />
                          <option value="ایمنی و بهداشت (HSE)" />
                          <option value="مالی و بازرگانی" />
                          <option value="منابع انسانی و اداری" />
                          <option value="انبار و تدارکات" />
                          <option value="مدیریت طرح" />
                        </datalist>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">عنوان شغلی دقیق</label>
                        <input
                          type="text"
                          value={formData.jobTitle || ''}
                          onChange={e => setFormData({ ...formData, jobTitle: e.target.value })}
                          placeholder="مثلاً: مهندس ناظر سازه"
                          className="w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">شماره همراه</label>
                        <input
                          type="text"
                          value={formData.mobile || ''}
                          onChange={e => setFormData({ ...formData, mobile: toEnglishDigits(e.target.value).replace(/[^\d]/g, '').slice(0, 11) })}
                          placeholder="0912..."
                          className={`w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border text-xs font-mono font-bold text-stone-800 dark:text-slate-100 outline-none text-left dir-ltr ${
                            liveFieldWarnings.mobile ? 'border-red-400 focus:border-red-500' : 'border-slate-200 dark:border-slate-700 focus:border-amber-500'
                          }`}
                        />
                        {liveFieldWarnings.mobile && (
                          <p className="text-[10.5px] font-bold text-red-600 dark:text-red-400 mt-1">{liveFieldWarnings.mobile}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">پست الکترونیک</label>
                        <input
                          type="email"
                          value={formData.email || ''}
                          onChange={e => setFormData({ ...formData, email: toEnglishDigits(e.target.value) })}
                          placeholder="user@example.com"
                          className={`w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border text-xs font-mono font-bold text-stone-800 dark:text-slate-100 outline-none text-left dir-ltr ${
                            liveFieldWarnings.email ? 'border-red-400 focus:border-red-500' : 'border-slate-200 dark:border-slate-700 focus:border-amber-500'
                          }`}
                        />
                        {liveFieldWarnings.email && (
                          <p className="text-[10.5px] font-bold text-red-600 dark:text-red-400 mt-1">{liveFieldWarnings.email}</p>
                        )}
                      </div>
                    </div>

                    {/* Multi-Project Selection */}
                    <div className="bg-stone-50 dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-3">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-stone-700 dark:text-slate-200 flex items-center gap-1.5">
                          <Briefcase size={16} className="text-amber-500" />
                          پروژه‌های تخصیص‌یافته (امکان انتخاب یک یا چند پروژه)
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const allIds = accessibleProjects.map(p => String(p.id));
                              setFormData(prev => ({ ...prev, projectIds: allIds, projectId: allIds[0] || '' }));
                            }}
                            className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline"
                          >
                            انتخاب همه
                          </button>
                          <span className="text-stone-300 dark:text-slate-600">|</span>
                          <button
                            type="button"
                            onClick={() => {
                              setFormData(prev => ({ ...prev, projectIds: [], projectId: '' }));
                            }}
                            className="text-[11px] font-bold text-stone-500 dark:text-slate-400 hover:underline"
                          >
                            حذف همه
                          </button>
                        </div>
                      </div>

                      {accessibleProjects.length === 0 ? (
                        <p className="text-xs text-stone-400 dark:text-slate-500 italic">پروژه‌ای برای انتخاب در دسترس نیست.</p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-44 overflow-y-auto p-1 custom-scrollbar">
                          {accessibleProjects.map(proj => {
                            const projIdStr = String(proj.id);
                            const currentSelected = formData.projectIds || (formData.projectId ? [formData.projectId] : []);
                            const isChecked = currentSelected.map(String).includes(projIdStr);

                            return (
                              <label
                                key={proj.id}
                                className={`flex items-center gap-2.5 p-2.5 rounded-xl border transition-all cursor-pointer ${
                                  isChecked
                                    ? 'bg-amber-500/10 border-amber-500 text-amber-900 dark:text-amber-300 font-bold shadow-sm'
                                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-stone-700 dark:text-slate-300 hover:border-amber-300'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={e => {
                                    const activeList = formData.projectIds || (formData.projectId ? [formData.projectId] : []);
                                    let updated: string[];
                                    if (e.target.checked) {
                                      updated = Array.from(new Set([...activeList.map(String), projIdStr]));
                                    } else {
                                      updated = activeList.map(String).filter(id => id !== projIdStr);
                                    }
                                    setFormData(prev => ({
                                      ...prev,
                                      projectIds: updated,
                                      projectId: updated[0] || ''
                                    }));
                                  }}
                                  className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 border-stone-300"
                                />
                                <span className="text-xs truncate" title={proj.name}>
                                  {proj.name} {proj.code ? `(${proj.code})` : ''}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">وضعیت اشتغال</label>
                        <select
                          value={formData.employmentStatus || 'ACTIVE'}
                          onChange={e => setFormData({ ...formData, employmentStatus: e.target.value as any })}
                          className="w-full px-4 py-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500"
                        >
                          <option value="ACTIVE">شاغل (فعال)</option>
                          <option value="ON_LEAVE">مرخصی / تعلیق موقت</option>
                          <option value="TERMINATED">قطع همکاری</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">تاریخ استخدام</label>
                        <ShamsiDatePicker
                          value={formData.hireDate || ''}
                          onChange={val => setFormData({ ...formData, hireDate: val })}
                          placeholder="۱۴۰۲/۰۱/۰۱"
                          inputClassName="!px-4 !py-3 !bg-stone-50 dark:!bg-slate-800 !rounded-2xl !border-slate-200 dark:!border-slate-700 !text-xs !font-bold !text-stone-800 dark:!text-slate-100 outline-none focus:!border-amber-500 !text-center"
                        />
                      </div>
                    </div>

                    {formData.employmentStatus === 'TERMINATED' && (
                      <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs font-bold text-red-700 dark:text-red-300 flex items-center gap-2">
                        <AlertCircle size={16} className="shrink-0" />
                        <span>با ذخیره وضعیت «قطع همکاری»، حساب کاربری متصل به این پرسنل به‌صورت خودکار غیرفعال و دسترسی ورود وی مسدود می‌شود.</span>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-stone-600 dark:text-slate-300 mb-2">توضیحات پرونده</label>
                      <textarea
                        rows={2}
                        value={formData.notes || ''}
                        onChange={e => setFormData({ ...formData, notes: e.target.value })}
                        placeholder="یادداشت‌های کارگزینی..."
                        className="w-full p-3 bg-stone-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-800 dark:text-slate-100 outline-none focus:border-amber-500 resize-none"
                      />
                    </div>
                  </div>
                )}

                {/* TAB 3: سوابق کاری (Dynamic Rows) */}
                {modalTab === 'experience' && (
                  <div className="space-y-4 animate-fadeIn">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-xs font-black text-stone-800 dark:text-slate-200 flex items-center gap-2">
                          <Briefcase size={16} className="text-amber-500" />
                          سوابق کاری و تجارب پیشین
                        </h4>
                        <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                          ردیف‌های سابقه شغلی، شرکت‌ها و پروژه‌های قبلی پرسنل را در این بخش اضافه کنید.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddWorkExperience}
                        className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
                      >
                        <Plus size={15} />
                        افزودن ردیف سابقه کاری
                      </button>
                    </div>

                    {(!formData.workExperiences || formData.workExperiences.length === 0) ? (
                      <div className="p-8 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-3xl text-center space-y-2">
                        <Briefcase size={32} className="mx-auto text-stone-300 dark:text-slate-600" />
                        <p className="text-xs font-bold text-stone-500 dark:text-slate-400">هنوز سابقه کاری اضافه نشده است.</p>
                        <button
                          type="button"
                          onClick={handleAddWorkExperience}
                          className="text-xs text-amber-600 dark:text-amber-400 font-bold hover:underline"
                        >
                          + اولین ردیف سابقه کاری را اضافه کنید
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {formData.workExperiences.map((exp, idx) => (
                          <div
                            key={exp.id || idx}
                            className="p-4 bg-stone-50/80 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-3 relative group"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-black text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-950 px-2 py-0.5 rounded-lg">
                                ردیف {idx + 1}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveWorkExperience(idx)}
                                className="p-1.5 text-stone-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-all"
                                title="حذف این ردیف"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                              <div>
                                <label className="block text-[11px] font-bold text-stone-600 dark:text-slate-300 mb-1">سمت / شغل</label>
                                <input
                                  type="text"
                                  value={exp.jobTitle}
                                  onChange={e => handleUpdateWorkExperience(idx, 'jobTitle', e.target.value)}
                                  placeholder="مثلاً: سرپرست کارگاه"
                                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:border-amber-500"
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] font-bold text-stone-600 dark:text-slate-300 mb-1">نام شرکت / کارفرما / پروژه</label>
                                <input
                                  type="text"
                                  value={exp.companyName}
                                  onChange={e => handleUpdateWorkExperience(idx, 'companyName', e.target.value)}
                                  placeholder="مثلاً: شرکت ساختمانی تدبیر"
                                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:border-amber-500"
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] font-bold text-stone-600 dark:text-slate-300 mb-1">تاریخ شروع</label>
                                <ShamsiDatePicker
                                  value={exp.startDate || ''}
                                  onChange={val => handleUpdateWorkExperience(idx, 'startDate', val)}
                                  placeholder="مثلاً: ۱۳۹۹/۰۱/۰۱"
                                  inputClassName="!px-3 !py-2 !bg-white dark:!bg-slate-900 !rounded-xl !border-slate-200 dark:!border-slate-700 !text-xs !font-mono !font-bold outline-none focus:!border-amber-500 !text-center"
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] font-bold text-stone-600 dark:text-slate-300 mb-1">تاریخ پایان</label>
                                <ShamsiDatePicker
                                  value={exp.endDate || ''}
                                  onChange={val => handleUpdateWorkExperience(idx, 'endDate', val)}
                                  placeholder="مثلاً: ۱۴۰۱/۱۲/۲۹"
                                  inputClassName="!px-3 !py-2 !bg-white dark:!bg-slate-900 !rounded-xl !border-slate-200 dark:!border-slate-700 !text-xs !font-bold outline-none focus:!border-amber-500 !text-center"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-stone-600 dark:text-slate-300 mb-1">شرح وظایف و دستاوردها</label>
                              <input
                                type="text"
                                value={exp.description || ''}
                                onChange={e => handleUpdateWorkExperience(idx, 'description', e.target.value)}
                                placeholder="خلاصه‌ای از مسئولیت‌ها و دستاوردهای این دوره کاری..."
                                className="w-full px-3 py-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs outline-none focus:border-amber-500"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 4: مهارت‌ها و تخصص‌ها (Dynamic Rows) */}
                {modalTab === 'skills' && (
                  <div className="space-y-4 animate-fadeIn">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-xs font-black text-stone-800 dark:text-slate-200 flex items-center gap-2">
                          <Award size={16} className="text-indigo-500" />
                          مهارت‌ها، نرم‌افزارها و تخصص‌ها
                        </h4>
                        <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                          تخصص‌های فنی، نرم‌افزارهای مهندسی، استانداردها و سطوح تسلط پرسنل را مشخص نمایید.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddSkill}
                        className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all"
                      >
                        <Plus size={15} />
                        افزودن مهارت جدید
                      </button>
                    </div>

                    {(!formData.skills || formData.skills.length === 0) ? (
                      <div className="p-8 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-3xl text-center space-y-2">
                        <Award size={32} className="mx-auto text-stone-300 dark:text-slate-600" />
                        <p className="text-xs font-bold text-stone-500 dark:text-slate-400">هنوز مهارتی اضافه نشده است.</p>
                        <button
                          type="button"
                          onClick={handleAddSkill}
                          className="text-xs text-indigo-600 dark:text-indigo-400 font-bold hover:underline"
                        >
                          + اولین مهارت یا تخصص را اضافه کنید
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {formData.skills.map((sk, idx) => (
                          <div
                            key={sk.id || idx}
                            className="p-3.5 bg-stone-50/80 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-2.5 relative"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-black text-indigo-700 dark:text-indigo-400 bg-indigo-100 dark:bg-indigo-950 px-2 py-0.5 rounded-lg">
                                مهارت {idx + 1}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveSkill(idx)}
                                className="p-1 text-stone-400 hover:text-red-600 rounded-lg transition-all"
                                title="حذف"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[10px] font-bold text-stone-600 dark:text-slate-300 mb-1">عنوان مهارت / نرم‌افزار</label>
                                <input
                                  type="text"
                                  value={sk.title}
                                  onChange={e => handleUpdateSkill(idx, 'title', e.target.value)}
                                  placeholder="مثلاً: AutoCAD, Primavera P6"
                                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:border-amber-500"
                                />
                              </div>

                              <div>
                                <label className="block text-[10px] font-bold text-stone-600 dark:text-slate-300 mb-1">سطح تسلط</label>
                                <select
                                  value={sk.level}
                                  onChange={e => handleUpdateSkill(idx, 'level', e.target.value)}
                                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:border-amber-500"
                                >
                                  <option value="BEGINNER">مقدماتی</option>
                                  <option value="INTERMEDIATE">متوسط</option>
                                  <option value="ADVANCED">پیشرفته</option>
                                  <option value="EXPERT">متخصص / ارشد</option>
                                </select>
                              </div>
                            </div>

                            <div>
                              <input
                                type="text"
                                value={sk.description || ''}
                                onChange={e => handleUpdateSkill(idx, 'description', e.target.value)}
                                placeholder="سابقه کار یا توضیحات تکمیلی..."
                                className="w-full px-3 py-1.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] outline-none focus:border-amber-500"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB: قرارداد، بیمه و گواهینامه‌های تخصصی / HSE */}
                {modalTab === 'contracts_certs' && (
                  <div className="space-y-6 animate-fadeIn">
                    <div className="p-4 bg-teal-50/40 dark:bg-slate-800/40 rounded-2xl border border-teal-200/70 dark:border-slate-700 space-y-4">
                      <h4 className="text-xs font-black text-teal-900 dark:text-teal-300 flex items-center gap-1.5">
                        <FileCheck size={16} />
                        مشخصات قرارداد کار و پوشش بیمه‌ای
                      </h4>

                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-stone-600 dark:text-slate-300 mb-1.5">نوع قرارداد</label>
                          <select
                            value={formData.contractType || 'FIXED_TERM'}
                            onChange={e => setFormData({ ...formData, contractType: e.target.value as any })}
                            className="w-full px-3 py-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:border-amber-500"
                          >
                            <option value="FIXED_TERM">مدت معین</option>
                            <option value="PROJECT_BASED">پروژه‌ای</option>
                            <option value="PERMANENT">دائمی / رسمی</option>
                            <option value="CONSULTING">مشاوره‌ای / پاره‌وقت</option>
                            <option value="DAILY_WAGE">روزمزد / کارگاهی</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-stone-600 dark:text-slate-300 mb-1.5">شماره قرارداد</label>
                          <input
                            type="text"
                            value={formData.contractNumber || ''}
                            onChange={e => setFormData({ ...formData, contractNumber: toEnglishDigits(e.target.value) })}
                            placeholder="مثلاً: ۱۴۰۵-۱۲۴"
                            className="w-full px-3 py-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold outline-none focus:border-amber-500"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-stone-600 dark:text-slate-300 mb-1.5">تاریخ شروع قرارداد</label>
                          <ShamsiDatePicker
                            value={formData.contractStartDate || ''}
                            onChange={val => setFormData({ ...formData, contractStartDate: val })}
                            placeholder="۱۴۰۵/۰۱/۰۱"
                            inputClassName="!px-3 !py-2.5 !bg-white dark:!bg-slate-900 !rounded-xl !border-slate-200 dark:!border-slate-700 !text-xs !font-mono !font-bold outline-none focus:!border-amber-500 !text-center"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-stone-600 dark:text-slate-300 mb-1.5">تاریخ پایان قرارداد</label>
                          <ShamsiDatePicker
                            value={formData.contractType === 'PERMANENT' ? '' : (formData.contractEndDate || '')}
                            onChange={val => setFormData({ ...formData, contractEndDate: val })}
                            placeholder={formData.contractType === 'PERMANENT' ? 'دائمی (نامحدود)' : '۱۴۰۵/۱۲/۲۹'}
                            inputClassName="!px-3 !py-2.5 !bg-white dark:!bg-slate-900 !rounded-xl !border-slate-200 dark:!border-slate-700 !text-xs !font-mono !font-bold outline-none focus:!border-amber-500 !text-center"
                          />
                          {formData.contractType !== 'PERMANENT' && formData.contractEndDate && (() => {
                            const cStatus = getExpiryStatus(formData.contractEndDate, 30);
                            if (cStatus.status === 'UNKNOWN') return null;
                            return (
                              <span className={`mt-1 inline-block text-[10px] font-black ${
                                cStatus.status === 'EXPIRED' ? 'text-red-600' : cStatus.status === 'EXPIRING_SOON' ? 'text-amber-600' : 'text-emerald-600'
                              }`}>
                                {cStatus.label}
                              </span>
                            );
                          })()}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-[11px] font-bold text-stone-600 dark:text-slate-300 mb-1.5">نوع پوشش بیمه</label>
                          <select
                            value={formData.insuranceType || 'TAMIN'}
                            onChange={e => setFormData({ ...formData, insuranceType: e.target.value as any })}
                            className="w-full px-3 py-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:border-amber-500"
                          >
                            <option value="TAMIN">بیمه تأمین اجتماعی</option>
                            <option value="OTHER">بیمه تکمیلی / سایر صندوق‌ها</option>
                            <option value="NONE">فاقد بیمه</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-stone-600 dark:text-slate-300 mb-1.5">شماره بیمه پرسنل</label>
                          <input
                            type="text"
                            disabled={formData.insuranceType === 'NONE'}
                            value={formData.insuranceType === 'NONE' ? '' : (formData.insuranceNumber || '')}
                            onChange={e => setFormData({ ...formData, insuranceNumber: toEnglishDigits(e.target.value) })}
                            placeholder={formData.insuranceType === 'NONE' ? 'غیرفعال' : 'مثلاً: ۰۰۱۲۳۴۵۶۷۸'}
                            className="w-full px-3 py-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold outline-none focus:border-amber-500 disabled:opacity-50"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Certificates */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="text-xs font-black text-stone-800 dark:text-slate-200 flex items-center gap-2">
                            <ShieldAlert size={16} className="text-amber-500" />
                            گواهینامه‌های ایمنی کارگاه (HSE)، صلاحیت حرفه‌ای و فنی
                          </h4>
                          <p className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                            با ثبت تاریخ انقضا، سیستم به‌صورت خودکار ۳۰ روز قبل از سررسید هشدار تمدید می‌دهد.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleAddCertificate}
                          className="px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                        >
                          <Plus size={15} />
                          افزودن گواهینامه
                        </button>
                      </div>

                      {(!formData.certificates || formData.certificates.length === 0) ? (
                        <div className="p-6 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-3xl text-center space-y-2">
                          <FileCheck size={28} className="mx-auto text-stone-300 dark:text-slate-600" />
                          <p className="text-xs font-bold text-stone-500 dark:text-slate-400">هنوز گواهینامه ایمنی یا تخصصی ثبت نشده است.</p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {formData.certificates.map((cert, cIdx) => {
                            const cExp = getExpiryStatus(cert.expiryDate, 30);
                            return (
                              <div
                                key={cert.id || cIdx}
                                className="p-4 bg-stone-50/80 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-3"
                              >
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-2">
                                    <span className="text-[11px] font-black text-teal-700 dark:text-teal-300 bg-teal-100 dark:bg-teal-950 px-2 py-0.5 rounded-lg">
                                      گواهینامه {cIdx + 1}
                                    </span>
                                    {cExp.status !== 'UNKNOWN' && (
                                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-lg ${
                                        cExp.status === 'EXPIRED' ? 'bg-red-100 text-red-700' : cExp.status === 'EXPIRING_SOON' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'
                                      }`}>
                                        {cExp.label}
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveCertificate(cIdx)}
                                    className="p-1.5 text-stone-400 hover:text-red-600 rounded-lg transition-all cursor-pointer"
                                    title="حذف گواهینامه"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5">
                                  <div className="md:col-span-2">
                                    <label className="block text-[10px] font-bold text-stone-600 dark:text-slate-300 mb-1">عنوان دوره / گواهینامه *</label>
                                    <input
                                      type="text"
                                      value={cert.title}
                                      onChange={e => handleUpdateCertificate(cIdx, 'title', e.target.value)}
                                      placeholder="مثلاً: گواهینامه ایمنی کار در ارتفاع"
                                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:border-amber-500"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-bold text-stone-600 dark:text-slate-300 mb-1">دسته‌بندی</label>
                                    <select
                                      value={cert.category}
                                      onChange={e => handleUpdateCertificate(cIdx, 'category', e.target.value)}
                                      className="w-full px-2.5 py-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:border-amber-500"
                                    >
                                      <option value="HSE">ایمنی و بهداشت (HSE)</option>
                                      <option value="TECHNICAL">تخصصی و فنی</option>
                                      <option value="MANAGEMENT">مدیریت پروژه</option>
                                      <option value="INSURANCE">بیمه‌ای</option>
                                      <option value="OTHER">سایر</option>
                                    </select>
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-bold text-stone-600 dark:text-slate-300 mb-1">مرجع صادرکننده</label>
                                    <input
                                      type="text"
                                      value={cert.issuer || ''}
                                      onChange={e => handleUpdateCertificate(cIdx, 'issuer', e.target.value)}
                                      placeholder="نظام مهندسی / مرکز HSE"
                                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:border-amber-500"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-bold text-stone-600 dark:text-slate-300 mb-1">تاریخ انقضا</label>
                                    <ShamsiDatePicker
                                      value={cert.expiryDate || ''}
                                      onChange={val => handleUpdateCertificate(cIdx, 'expiryDate', val)}
                                      placeholder="۱۴۰۶/۰۱/۰۱"
                                      inputClassName="!px-2.5 !py-2 !bg-white dark:!bg-slate-900 !rounded-xl !border-slate-200 dark:!border-slate-700 !text-xs !font-mono !font-bold outline-none focus:!border-amber-500 !text-center"
                                    />
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB: ضمائم مدارک و تاریخچه انتساب */}
                {modalTab === 'documents_history' && (
                  <div className="space-y-6 animate-fadeIn">
                    {/* Attachment Uploader */}
                    <div className="p-4 bg-blue-50/40 dark:bg-slate-800/50 rounded-2xl border border-blue-200/70 dark:border-slate-700 space-y-3">
                      <h4 className="text-xs font-black text-blue-900 dark:text-blue-300 flex items-center gap-1.5">
                        <Paperclip size={16} />
                        بارگذاری مدارک و مستندات پرونده (کارت ملی، شناسنامه، مدرک تحصیلی، قرارداد و گواهینامه)
                      </h4>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                        <div>
                          <label className="block text-[11px] font-bold text-stone-600 dark:text-slate-300 mb-1">نوع مدرک</label>
                          <select
                            value={attachmentCategoryDraft}
                            onChange={e => setAttachmentCategoryDraft(e.target.value as any)}
                            className="w-full px-3 py-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:border-amber-500"
                          >
                            <option value="ID_CARD">کارت ملی</option>
                            <option value="BIRTH_CERT">شناسنامه</option>
                            <option value="EDUCATION">مدرک تحصیلی</option>
                            <option value="CONTRACT">نسخه قرارداد</option>
                            <option value="INSURANCE">سوابق / دفترچه بیمه</option>
                            <option value="HSE_CERT">گواهینامه ایمنی / تخصصی</option>
                            <option value="OTHER">سایر مدارک</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-stone-600 dark:text-slate-300 mb-1">عنوان دلخواه مدرک</label>
                          <input
                            type="text"
                            value={attachmentTitleDraft}
                            onChange={e => setAttachmentTitleDraft(e.target.value)}
                            placeholder="مثلاً: تصویر پشت و روی کارت ملی"
                            className="w-full px-3 py-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold outline-none focus:border-amber-500"
                          />
                        </div>

                        <div>
                          <input
                            id="hr-attachment-file-input"
                            type="file"
                            accept="image/*,application/pdf"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (file) await handleUploadAttachment(file);
                            }}
                          />
                          <label
                            htmlFor="hr-attachment-file-input"
                            className="w-full px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-all"
                          >
                            <Upload size={15} />
                            انتخاب و پیوست فایل (تصویر / PDF)
                          </label>
                        </div>
                      </div>

                      {(!formData.attachments || formData.attachments.length === 0) ? (
                        <div className="p-5 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl text-center text-xs text-stone-400">
                          هنوز فایلی برای این پرونده پیوست نشده است.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                          {formData.attachments.map((att, aIdx) => (
                            <div
                              key={att.id || aIdx}
                              className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-stone-800 dark:text-slate-100 truncate">{att.title}</div>
                                <div className="text-[10px] text-stone-400 truncate">
                                  {getAttachmentCategoryLabel(att.category)} · {att.fileName}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setPreviewModalAttachment(att)}
                                  className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800 cursor-pointer"
                                  title="پیش‌نمایش"
                                >
                                  <Eye size={14} />
                                </button>
                                <a
                                  href={att.dataUrl}
                                  download={att.fileName}
                                  className="p-1.5 rounded-lg text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800"
                                  title="دانلود"
                                >
                                  <Download size={14} />
                                </a>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveAttachment(aIdx)}
                                  className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 cursor-pointer"
                                  title="حذف"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Automatic Position & Contract Change History */}
                    <div className="space-y-3">
                      <h4 className="text-xs font-black text-stone-800 dark:text-slate-200 flex items-center gap-2">
                        <History size={16} className="text-purple-500" />
                        تاریخچه خودکار تغییرات سمت، واحد و تمدید قرارداد
                      </h4>

                      {(!formData.positionHistory || formData.positionHistory.length === 0) ? (
                        <div className="p-5 bg-stone-50 dark:bg-slate-800/40 rounded-2xl border border-slate-200 dark:border-slate-700 text-center text-xs text-stone-400">
                          تاریخچه انتساب و تغییرات پس از ذخیره تغییرات سمت، واحد، وضعیت اشتغال یا قرارداد به‌صورت خودکار ثبت می‌شود.
                        </div>
                      ) : (
                        <div className="space-y-2 max-h-52 overflow-y-auto">
                          {formData.positionHistory.map((h, hIdx) => (
                            <div
                              key={h.id || hIdx}
                              className="p-3 rounded-xl bg-stone-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <span className="font-bold text-stone-800 dark:text-slate-100">{h.note}</span>
                              <span className="text-[11px] font-mono tabular-nums text-stone-400">
                                {h.date} {h.actorName ? `· ${h.actorName}` : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB: امضای الکترونیکی رسمی پرسنل */}
                {modalTab === 'signature' && (
                  <div className="space-y-4 animate-fadeIn">
                    <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl text-xs text-amber-900 dark:text-amber-300 leading-relaxed font-semibold">
                      📌 <strong className="font-black">نکته مهم سیستمی:</strong> امضای الکترونیکی ثبت‌شده در این بخش، به‌صورت خودکار در تمام فرم‌ها، صورتجلسات، صورت‌وضعیت‌ها، مجوزهای کارگاهی و گردش‌کارهایی که این پرسنل (یا کاربر متناظر وی) تأیید یا امضا می‌کند درج خواهد شد.
                    </div>

                    <SignaturePad
                      value={formData.signature}
                      onChange={sig => setFormData(prev => ({
                        ...prev,
                        signature: sig,
                        signatureDate: sig ? (prev.signatureDate || new Date().toLocaleDateString('fa-IR')) : undefined
                      }))}
                      label="امضای الکترونیکی پرسنل"
                      helperText="با ماوس یا قلم نوری در کادر زیر امضا کنید، یا فایل اسکن‌شده امضا (با پس‌زمینه شفاف) را بارگذاری نمایید."
                      signerName={`${formData.firstName || ''} ${formData.lastName || ''}`}
                      signatureDate={formData.signatureDate}
                    />
                  </div>
                )}

              </div>

              {/* Modal Footer Controls */}
              <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 p-4 bg-stone-50/70 dark:bg-slate-800/40 shrink-0">
                <div className="flex items-center gap-2">
                  {modalTab !== 'personal' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (modalTab === 'signature') setModalTab('documents_history');
                        else if (modalTab === 'documents_history') setModalTab('skills');
                        else if (modalTab === 'skills') setModalTab('experience');
                        else if (modalTab === 'experience') setModalTab('contracts_certs');
                        else if (modalTab === 'contracts_certs') setModalTab('education_org');
                        else if (modalTab === 'education_org') setModalTab('personal');
                      }}
                      className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 transition-all flex items-center gap-1"
                    >
                      <ChevronRight size={14} />
                      مرحله قبل
                    </button>
                  )}

                  {modalTab !== 'signature' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (modalTab === 'personal') setModalTab('education_org');
                        else if (modalTab === 'education_org') setModalTab('contracts_certs');
                        else if (modalTab === 'contracts_certs') setModalTab('experience');
                        else if (modalTab === 'experience') setModalTab('skills');
                        else if (modalTab === 'skills') setModalTab('documents_history');
                        else if (modalTab === 'documents_history') setModalTab('signature');
                      }}
                      className="px-4 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-900 text-white text-xs font-bold transition-all flex items-center gap-1"
                    >
                      مرحله بعد
                      <ChevronLeft size={14} />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
                  >
                    انصراف
                  </button>
                  {canManagePersonnel &&
                    formData.employmentStatus === 'ACTIVE' &&
                    (!editingPersonnel || (!editingPersonnel.userId && !getLinkedUser(undefined, editingPersonnel.id))) && (
                    <button
                      type="button"
                      onClick={() => submitPersonnelForm(undefined, true)}
                      className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs shadow-sm transition-all inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <UserPlus size={15} />
                      ذخیره و ساخت حساب کاربری
                    </button>
                  )}
                  <button
                    type="submit"
                    className="px-8 py-2.5 bg-amber-600 hover:bg-stone-900 text-white rounded-xl font-bold text-xs shadow-lg shadow-amber-600/20 transition-all cursor-pointer"
                  >
                    ذخیره نهایی پرونده پرسنلی
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Comprehensive Dossier View Modal */}
      <PersonnelDossierModal
        isOpen={!!dossierPersonnel}
        onClose={() => setDossierPersonnel(null)}
        personnel={dossierPersonnel}
        organization={organizations.find(o => o.id === dossierPersonnel?.orgId)}
        organizations={organizations}
        projects={projects}
        systemUsers={systemUsers}
        onEdit={p => handleEdit(p)}
        onCreateUserAccount={canManagePersonnel ? (p => openCreateAccountTab(p.id)) : undefined}
        canEdit={canEditPersonnel(dossierPersonnel || undefined)}
      />

      {/* Official HR Print Preview & Report Center Modal */}
      <HrOfficialPrintModal
        isOpen={printModalState.isOpen}
        onClose={() => setPrintModalState(prev => ({ ...prev, isOpen: false }))}
        initialState={printModalState.initial}
        filteredPersonnel={filteredPersonnel}
        allScopePersonnel={scopeBasePersonnel}
        organizations={organizations}
        projects={projects}
        systemUsers={systemUsers}
        hasActiveFilters={hasActiveFilters}
        activeFiltersSummary={activeFiltersSummary}
        scopeLabel={activeScopeLabel}
      />

      {/* Delete Confirmation Modal */}
      <DeleteModal
        isOpen={!!deletePersonnelId}
        title="حذف پرونده پرسنلی"
        description={
          targetDeletePersonnel
            ? `آیا از حذف کامل پرونده پرسنلی «${targetDeletePersonnel.fullName}» (#${targetDeletePersonnel.personnelCode}) اطمینان دارید؟ این عمل در کل سیستم ثبت و از بازگشت آن جلوگیری می‌شود.`
            : 'آیا از حذف این پرونده پرسنلی اطمینان دارید؟'
        }
        onConfirm={confirmDelete}
        onClose={() => setDeletePersonnelId(null)}
      >
        {targetDeleteLinkedUser && (
          <label className={`flex items-start gap-2.5 p-3 rounded-xl border text-right ${
            canAlsoDeleteLinkedUser
              ? 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800/50 cursor-pointer'
              : 'bg-stone-100 dark:bg-slate-800/70 border-stone-200 dark:border-slate-700 opacity-75 cursor-not-allowed'
          }`}>
            <input
              type="checkbox"
              disabled={!canAlsoDeleteLinkedUser}
              checked={canAlsoDeleteLinkedUser ? deleteLinkedAccount : false}
              onChange={(e) => setDeleteLinkedAccount(e.target.checked)}
              className="mt-0.5 rounded border-red-400 text-red-600 focus:ring-red-500"
            />
            <div className="text-xs leading-relaxed">
              <div className="font-black text-stone-800 dark:text-slate-100">
                حذف هم‌زمان حساب کاربری متصل ({targetDeleteLinkedUser.username}) از سامانه
              </div>
              <div className="text-[11px] text-stone-500 dark:text-slate-400 mt-0.5">
                {canAlsoDeleteLinkedUser
                  ? 'حساب ورود و ماتریس دسترسی این فرد نیز همراه پرونده پرسنلی به‌طور کامل حذف و مسدود می‌شود.'
                  : 'حذف این حساب کاربری در سطح دسترسی فعلی شما مجاز نیست.'}
              </div>
            </div>
          </label>
        )}
      </DeleteModal>

      {/* In-App Attachment Preview Lightbox inside HR Form */}
      {previewModalAttachment && (
        <div
          className="fixed inset-0 bg-stone-950/75 backdrop-blur-xs flex items-center justify-center z-[60] p-4"
          onClick={() => setPreviewModalAttachment(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden border border-slate-200 dark:border-slate-700 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0">
                <h4 className="font-black text-sm text-stone-800 dark:text-slate-100 truncate">
                  {previewModalAttachment.title}
                </h4>
                <p className="text-[11px] text-stone-400 truncate">{previewModalAttachment.fileName}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewModalAttachment(null)}
                className="p-1.5 rounded-xl text-stone-400 hover:text-stone-800 dark:hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-4 overflow-auto flex-1 flex items-center justify-center bg-stone-100 dark:bg-slate-950">
              {previewModalAttachment.fileType.startsWith('image/') ? (
                <img
                  src={previewModalAttachment.dataUrl}
                  alt={previewModalAttachment.title}
                  className="max-w-full max-h-[70vh] rounded-xl object-contain shadow"
                />
              ) : previewModalAttachment.fileType === 'application/pdf' ? (
                <iframe
                  src={previewModalAttachment.dataUrl}
                  title={previewModalAttachment.title}
                  className="w-full h-[70vh] rounded-xl border border-slate-200 bg-white"
                />
              ) : (
                <p className="text-xs text-stone-500 py-8">
                  پیش‌نمایش برای این فایل فعال نیست؛ می‌توانید فایل را دانلود کنید.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
