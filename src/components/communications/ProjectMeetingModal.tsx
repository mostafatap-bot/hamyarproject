import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Plus,
  Trash2,
  Calendar,
  Clock,
  MapPin,
  Users,
  CheckSquare,
  FileText,
  ChevronLeft,
  ChevronRight,
  UserCheck,
  AlertCircle,
  Sparkles,
  Building,
  ListOrdered,
  ShieldCheck,
  UserPlus,
  Check,
  Lock,
  Search,
  PenTool,
} from 'lucide-react';
import { Project, SystemUser } from '../../../types';
import {
  MeetingDecisionItem,
  MeetingAttendeeItem,
  MeetingPartiesStructure,
  MeetingOrgSignatures,
} from './MeetingMinutePrint';
import { SystemAdminService } from '../../../services/systemAdminService';
import { HRService } from '../../../services/hrService';
import { ShamsiDatePicker } from '../ShamsiDatePicker';
import { getMeetingsStorage, compressSignature } from '../../utils/safeStorage';
import { GuestSignaturePadModal } from './GuestSignaturePadModal';

export const formatShamsiDate = (val: string): string => {
  const digits = val.replace(/\D/g, '');
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}/${digits.slice(4)}`;
  return `${digits.slice(0, 4)}/${digits.slice(4, 6)}/${digits.slice(6, 8)}`;
};

export const getTodayShamsi = (): string => {
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .format(new Date())
      .replace(/[/.-]/g, '/');
  } catch {
    return '1403/01/01';
  }
};

const toEnglishDigits = (str: string): string =>
  str
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

export const generateNextSequentialMinuteNumber = (projectId?: string): string => {
  const today = toEnglishDigits(getTodayShamsi());
  const yearMatch = today.match(/^(\d{4})/);
  const shamsiYear = yearMatch ? yearMatch[1] : '1403';

  try {
    const storedMeetings = getMeetingsStorage([]);
    const projectMeetings = projectId
      ? storedMeetings.filter((m: any) => !m.projectId || m.projectId === projectId)
      : storedMeetings;

    let maxSeq = projectMeetings.length;
    projectMeetings.forEach((m: any) => {
      const code = toEnglishDigits(String(m?.minuteNumber || ''));
      const match = code.match(/MOM-\d{4}-(\d+)/i) || code.match(/MOM-(\d+)$/i);
      if (match && match[1]) {
        const parsed = parseInt(match[1], 10);
        if (!isNaN(parsed) && parsed < 9000 && parsed > maxSeq) {
          maxSeq = parsed;
        }
      }
    });

    const nextSeq = String(maxSeq + 1).padStart(3, '0');
    return `MOM-${shamsiYear}-${nextSeq}`;
  } catch {
    return `MOM-${shamsiYear}-001`;
  }
};

export type MeetingCategory =
  | 'SITE_COORDINATION'
  | 'TECHNICAL'
  | 'EXECUTIVE'
  | 'HSE'
  | 'CLAIM_DISPUTE'
  | 'HANDOVER'
  | 'OTHER';

export interface ProjectMeetingFormState {
  id?: string;
  minuteNumber: string;
  title: string;
  meetingType: MeetingCategory;
  partiesStructure: MeetingPartiesStructure;
  date: string;
  time: string;
  location: string;
  chairperson: string;
  secretary: string;
  agenda: string[];
  structuredDecisions: MeetingDecisionItem[];
  attendeeList: MeetingAttendeeItem[];
  absentees: string[];
  nextMeetingDate: string;
  nextMeetingLocation: string;
  nextMeetingAgenda: string;
  nextMeetingAgendas?: string[];
  notes: string;
  tags: string[];
  orgSignatures?: MeetingOrgSignatures;
}

const EMPTY_SYSTEM_USERS: SystemUser[] = [];

export interface ProjectMeetingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (meetingData: ProjectMeetingFormState) => void;
  initialData?: any | null;
  initialMeeting?: any | null;
  activeProject?: Project | any;
  currentUser?: SystemUser | null;
  allUsers?: SystemUser[];
}

interface OrgCategoryItem {
  id: string;
  label: string;
  name: string;
  orgType: 'EMPLOYER' | 'CONSULTANT' | 'CONTRACTOR' | 'SUB_CONTRACTOR' | 'GUEST';
  badgeColor: string;
}

const QUICK_AGENDA_TEMPLATES = [
  'بررسی پیشرفت فیزیکی هفتگی و تطابق با برنامه زمان‌بندی مصوب',
  'بررسی وضعیت نقشه‌های کارگاهی (Shop Drawings) و RFIهای باز',
  'بررسی تأمین مصالح، تجهیزات و موانع تدارکاتی کارگاه',
  'بررسی الزامات ایمنی، بهداشت و محیط‌زیست (HSE) کارگاه',
  'بررسی وضعیت صورت‌وضعیت‌ها و تعدیل‌های مالی در جریان',
];

export const ProjectMeetingModal: React.FC<ProjectMeetingModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialData,
  initialMeeting,
  activeProject,
  currentUser,
  allUsers = EMPTY_SYSTEM_USERS,
}) => {
  const effectiveInitial = initialMeeting || initialData;
  const [activeStep, setActiveStep] = useState<'info' | 'attendees' | 'decisions'>('info');

  const employerOrgName =
    activeProject?.employerName || (activeProject as any)?.employer || 'کارفرما';
  const consultantOrgName =
    activeProject?.consultantName || (activeProject as any)?.consultant || 'مهندسین مشاور';
  const contractorOrgName =
    activeProject?.contractorName || (activeProject as any)?.contractor || 'پیمانکار اصلی';

  const defaultDate = getTodayShamsi();

  const nonAdminUsers: SystemUser[] = useMemo(() => {
    const rawList =
      allUsers && allUsers.length > 0 ? allUsers : SystemAdminService.getUsers();
    return rawList.filter((u) => {
      if (u.role === 'SYSTEM_ADMIN') return false;
      if (u.username?.toLowerCase() === 'admin' || u.id === 'admin') return false;
      const fullName = (u.fullName || '').toLowerCase();
      const jobTitle = (u.jobTitle || '').toLowerCase();
      const jobLevel = (u.jobLevel || '').toLowerCase();
      if (
        fullName.includes('مدیر کل سیستم') ||
        fullName.includes('مدیرکل سیستم') ||
        fullName.includes('system admin') ||
        fullName.includes('ادمین سیستم')
      )
        return false;
      if (
        jobTitle.includes('مدیر کل سیستم') ||
        jobTitle.includes('مدیرکل سیستم') ||
        jobTitle.includes('مدیر سیستم')
      )
        return false;
      if (jobLevel.includes('مدیر کل سیستم') || jobLevel.includes('مدیرکل سیستم'))
        return false;
      return true;
    });
  }, [allUsers]);

  const allOrgs = useMemo(() => SystemAdminService.getOrganizations(), []);

  const orgCategories: OrgCategoryItem[] = useMemo(() => {
    const categories: OrgCategoryItem[] = [
      {
        id: 'contractor',
        label: 'پیمانکار اصلی',
        name: contractorOrgName,
        orgType: 'CONTRACTOR',
        badgeColor: 'bg-amber-600',
      },
      {
        id: 'consultant',
        label: 'مهندس مشاور',
        name: consultantOrgName,
        orgType: 'CONSULTANT',
        badgeColor: 'bg-emerald-600',
      },
      {
        id: 'employer',
        label: 'کارفرما',
        name: employerOrgName,
        orgType: 'EMPLOYER',
        badgeColor: 'bg-blue-600',
      },
    ];

    allOrgs.forEach((org) => {
      const isAlreadyInList = categories.some(
        (c) =>
          c.name === org.name ||
          (c.orgType === 'EMPLOYER' && org.type === 'EMPLOYER') ||
          (c.orgType === 'CONSULTANT' && org.type === 'CONSULTANT') ||
          (c.orgType === 'CONTRACTOR' && org.type === 'CONTRACTOR'),
      );
      if (!isAlreadyInList && org.name) {
        categories.push({
          id: `org-${org.id}`,
          label:
            (org.type as string) === 'SUB_CONTRACTOR' ? 'پیمانکار جزء' : 'سایر ارکان',
          name: org.name,
          orgType: (org.type as any) || 'CONTRACTOR',
          badgeColor: 'bg-purple-600',
        });
      }
    });

    return categories;
  }, [employerOrgName, consultantOrgName, contractorOrgName, allOrgs]);

  const [selectedOrgTab, setSelectedOrgTab] = useState<string>('contractor');
  const [attendeeSearchQuery, setAttendeeSearchQuery] = useState('');
  const [attendeeNotice, setAttendeeNotice] = useState<string | null>(null);
  const [showManualGuestDrawer, setShowManualGuestDrawer] = useState(false);
  const [guestDraft, setGuestDraft] = useState({
    name: '',
    role: '',
    organization: '',
  });
  const [guestPadIndex, setGuestPadIndex] = useState<number | null>(null);
  const [newAgendaInput, setNewAgendaInput] = useState('');

  const getUserOrgCategoryId = (u: SystemUser): string => {
    const userOrg = allOrgs.find((o) => o.id === u.orgId);
    const orgName = (userOrg?.name || '').trim();
    const orgType = userOrg?.type;

    if (
      orgType === 'EMPLOYER' ||
      orgName === employerOrgName ||
      (u.jobTitle || '').includes('کارفرما')
    ) {
      return 'employer';
    }
    if (
      orgType === 'CONSULTANT' ||
      orgName === consultantOrgName ||
      (u.jobTitle || '').includes('مشاور') ||
      (u.jobTitle || '').includes('نظارت')
    ) {
      return 'consultant';
    }
    if (
      orgType === 'CONTRACTOR' ||
      orgName === contractorOrgName ||
      (u.jobTitle || '').includes('پیمانکار')
    ) {
      return 'contractor';
    }
    if (userOrg) {
      const match = orgCategories.find((c) => c.id === `org-${userOrg.id}`);
      if (match) return match.id;
    }
    return 'contractor';
  };

  const usersByOrgCategory = useMemo(() => {
    const map: Record<string, SystemUser[]> = {};
    orgCategories.forEach((cat) => {
      map[cat.id] = [];
    });

    nonAdminUsers.forEach((u) => {
      const catId = getUserOrgCategoryId(u);
      if (!map[catId]) map[catId] = [];
      map[catId].push(u);
    });

    return map;
  }, [nonAdminUsers, orgCategories, allOrgs, employerOrgName, consultantOrgName, contractorOrgName]);

  const [formData, setFormData] = useState<ProjectMeetingFormState>({
    minuteNumber: '',
    title: '',
    meetingType: 'SITE_COORDINATION',
    partiesStructure: 'TRIPARTITE',
    date: defaultDate,
    time: '۱۰:۰۰ الی ۱۲:۰۰',
    location: 'دفتر مرکزی کارگاه پروژه',
    chairperson: '',
    secretary: '',
    agenda: [],
    structuredDecisions: [],
    attendeeList: [],
    absentees: [],
    nextMeetingDate: '',
    nextMeetingLocation: '',
    nextMeetingAgenda: '',
    nextMeetingAgendas: [],
    notes: '',
    tags: [],
  });

  const initialMeetingKey = effectiveInitial
    ? effectiveInitial.id || effectiveInitial.minuteNumber || 'edit'
    : 'new';

  useEffect(() => {
    if (!isOpen) return;

    if (effectiveInitial) {
      let parsedDecisions: MeetingDecisionItem[] = [];
      if (
        effectiveInitial.structuredDecisions &&
        effectiveInitial.structuredDecisions.length > 0
      ) {
        parsedDecisions = effectiveInitial.structuredDecisions;
      } else if (
        effectiveInitial.decisions &&
        Array.isArray(effectiveInitial.decisions)
      ) {
        parsedDecisions = effectiveInitial.decisions.map(
          (d: string, idx: number) => ({
            id: `dec-${idx + 1}`,
            itemNumber: idx + 1,
            description: d,
            actionParty: 'عوامل پروژه',
            deadline: effectiveInitial.date || defaultDate,
            priority: 'MEDIUM',
            status: 'PENDING',
            progress: 0,
            notes: '',
          }),
        );
      }

      let parsedAttendees: MeetingAttendeeItem[] = [];
      if (
        effectiveInitial.attendeeList &&
        effectiveInitial.attendeeList.length > 0
      ) {
        parsedAttendees = effectiveInitial.attendeeList.map((att: any) => {
          const matchingUser = nonAdminUsers.find(
            (u) =>
              (att.userId && u.id === att.userId) || u.fullName === att.name,
          );
          if (matchingUser) {
            return {
              ...att,
              userId: matchingUser.id,
              name: matchingUser.fullName,
              role:
                matchingUser.jobTitle ||
                matchingUser.jobLevel ||
                att.role ||
                'کارشناس رسمی',
              requiresSignature: true,
              isManualGuest: false,
            };
          }
          return {
            ...att,
            requiresSignature:
              att.requiresSignature !== undefined
                ? att.requiresSignature
                : !att.isManualGuest,
            isManualGuest:
              att.isManualGuest !== undefined
                ? att.isManualGuest
                : !att.userId,
          };
        });
      } else if (
        effectiveInitial.attendees &&
        Array.isArray(effectiveInitial.attendees)
      ) {
        parsedAttendees = effectiveInitial.attendees.map((att: string) => ({
          name: att,
          role: 'نماینده حاضر',
          organization: att.includes('کارفرما')
            ? employerOrgName
            : att.includes('مشاور')
              ? consultantOrgName
              : contractorOrgName,
          orgType: att.includes('کارفرما')
            ? 'EMPLOYER'
            : att.includes('مشاور')
              ? 'CONSULTANT'
              : 'CONTRACTOR',
          isManagerOrSupervisor:
            att.includes('سرپرست') || att.includes('مدیر'),
          attendanceStatus: 'PRESENT',
          requiresSignature: false,
          isManualGuest: true,
        }));
      }

      let parsedNextAgendas: string[] = [];
      if (
        effectiveInitial.nextMeetingAgendas &&
        Array.isArray(effectiveInitial.nextMeetingAgendas)
      ) {
        parsedNextAgendas = effectiveInitial.nextMeetingAgendas.filter(Boolean);
      } else if (
        effectiveInitial.nextMeetingAgenda &&
        typeof effectiveInitial.nextMeetingAgenda === 'string'
      ) {
        parsedNextAgendas = effectiveInitial.nextMeetingAgenda
          .split('\n')
          .map((s: string) => s.replace(/^[-•*]\s*/, '').trim())
          .filter(Boolean);
      }

      setFormData({
        id: effectiveInitial.id,
        minuteNumber:
          effectiveInitial.minuteNumber ||
          generateNextSequentialMinuteNumber(activeProject?.id),
        title: effectiveInitial.title || '',
        meetingType: effectiveInitial.meetingType || 'SITE_COORDINATION',
        partiesStructure: effectiveInitial.partiesStructure || 'TRIPARTITE',
        date: effectiveInitial.date || defaultDate,
        time: effectiveInitial.time || '۱۰:۰۰ الی ۱۲:۰۰',
        location: effectiveInitial.location || 'دفتر مرکزی کارگاه پروژه',
        chairperson: effectiveInitial.chairperson || '',
        secretary:
          effectiveInitial.secretary ||
          effectiveInitial.recordedBy ||
          (currentUser ? currentUser.fullName : ''),
        agenda:
          effectiveInitial.agenda ||
          (effectiveInitial.title ? [effectiveInitial.title] : []),
        structuredDecisions:
          parsedDecisions.length > 0
            ? parsedDecisions
            : [
                {
                  id: 'dec-1',
                  itemNumber: 1,
                  description: '',
                  actionParty: '',
                  deadline: effectiveInitial.date || defaultDate,
                  priority: 'MEDIUM',
                  status: 'PENDING',
                },
              ],
        attendeeList: parsedAttendees,
        absentees: effectiveInitial.absentees || [],
        nextMeetingDate: effectiveInitial.nextMeetingDate || '',
        nextMeetingLocation: effectiveInitial.nextMeetingLocation || '',
        nextMeetingAgenda: effectiveInitial.nextMeetingAgenda || '',
        nextMeetingAgendas: parsedNextAgendas,
        notes: effectiveInitial.notes || '',
        tags: effectiveInitial.tags || [],
        orgSignatures: effectiveInitial.orgSignatures,
      });
    } else {
      const nextNum = generateNextSequentialMinuteNumber(activeProject?.id);
      const defaultSecretary = currentUser
        ? `${currentUser.fullName}${currentUser.jobTitle ? ` (${currentUser.jobTitle})` : ''}`
        : '';

      setFormData({
        minuteNumber: nextNum,
        title: '',
        meetingType: 'SITE_COORDINATION',
        partiesStructure: 'TRIPARTITE',
        date: defaultDate,
        time: '۱۰:۰۰ الی ۱۲:۰۰',
        location: 'دفتر مرکزی کارگاه پروژه',
        chairperson: '',
        secretary: defaultSecretary,
        agenda: [],
        structuredDecisions: [
          {
            id: `dec-${Date.now()}`,
            itemNumber: 1,
            description: '',
            actionParty: '',
            actionPartyOrgType: 'CONTRACTOR',
            deadline: defaultDate,
            priority: 'MEDIUM',
            status: 'PENDING',
            progress: 0,
            notes: '',
          },
        ],
        attendeeList: [],
        absentees: [],
        nextMeetingDate: '',
        nextMeetingLocation: '',
        nextMeetingAgenda: '',
        nextMeetingAgendas: [],
        notes: '',
        tags: [],
      });
    }

    setActiveStep('info');
    setAttendeeSearchQuery('');
    setShowManualGuestDrawer(false);
    setNewAgendaInput('');
  }, [isOpen, initialMeetingKey]);

  if (!isOpen) return null;

  const visibleOrgCategories = orgCategories;

  const activeCategory =
    visibleOrgCategories.find((c) => c.id === selectedOrgTab) ||
    visibleOrgCategories[0] ||
    orgCategories[0];

  const isEligibleForSupervisorOrManager = (att: {
    role?: string;
    userId?: string;
  }): boolean => {
    if (!att) return false;
    const attRole = (att.role || '').trim().toLowerCase();
    let userJobTitle = '';
    let userJobLevel = '';
    let userRole = '';
    if (att.userId) {
      const sysUser =
        (nonAdminUsers || []).find((u) => u && u.id === att.userId) ||
        (allUsers || []).find((u) => u && u.id === att.userId);
      if (sysUser) {
        userJobTitle = (sysUser.jobTitle || '').trim().toLowerCase();
        userJobLevel = (sysUser.jobLevel || '').trim().toLowerCase();
        userRole = (sysUser.role || '').trim().toLowerCase();
      }
    }
    const combined = `${attRole} ${userJobTitle} ${userJobLevel} ${userRole}`;
    return (
      combined.includes('سرپرست') ||
      combined.includes('مدیر') ||
      combined.includes('رئیس') ||
      combined.includes('رییس') ||
      combined.includes('ناظر') ||
      combined.includes('manager') ||
      combined.includes('supervisor') ||
      combined.includes('engineer')
    );
  };

  const handleToggleUserAttendee = (user: SystemUser, cat: OrgCategoryItem) => {
    const existingIdx = formData.attendeeList.findIndex(
      (a) => a.userId === user.id,
    );
    if (existingIdx > -1) {
      setFormData((prev) => ({
        ...prev,
        attendeeList: prev.attendeeList.filter((_, i) => i !== existingIdx),
      }));
      return;
    }

    const eligible = isEligibleForSupervisorOrManager({
      role: user.jobTitle || user.jobLevel || '',
      userId: user.id,
    });
    const userSig = HRService.getUserSignature(user);

    const newAtt: MeetingAttendeeItem = {
      id: `att-sys-${user.id}-${Date.now().toString().slice(-4)}`,
      userId: user.id,
      personnelId: user.personnelId,
      name: user.fullName,
      role: user.jobTitle || user.jobLevel || 'کارشناس رسمی پروژه',
      organization: cat.name,
      orgType: cat.orgType,
      isManagerOrSupervisor: eligible,
      attendanceStatus: 'PRESENT',
      requiresSignature: true,
      isManualGuest: false,
      signed: false,
      signature: userSig,
    };

    setFormData((prev) => ({
      ...prev,
      attendeeList: [...prev.attendeeList, newAtt],
    }));
  };

  const handleAddAllCategoryUsers = (cat: OrgCategoryItem) => {
    const catUsers = usersByOrgCategory[cat.id] || [];
    const newItems: MeetingAttendeeItem[] = [];
    catUsers.forEach((user) => {
      if (!formData.attendeeList.some((a) => a.userId === user.id)) {
        const eligible = isEligibleForSupervisorOrManager({
          role: user.jobTitle || user.jobLevel || '',
          userId: user.id,
        });
        newItems.push({
          id: `att-sys-${user.id}-${Date.now().toString().slice(-4)}`,
          userId: user.id,
          personnelId: user.personnelId,
          name: user.fullName,
          role: user.jobTitle || user.jobLevel || 'کارشناس رسمی پروژه',
          organization: cat.name,
          orgType: cat.orgType,
          isManagerOrSupervisor: eligible,
          attendanceStatus: 'PRESENT',
          requiresSignature: true,
          isManualGuest: false,
          signed: false,
          signature: HRService.getUserSignature(user),
        });
      }
    });

    if (newItems.length > 0) {
      setFormData((prev) => ({
        ...prev,
        attendeeList: [...prev.attendeeList, ...newItems],
      }));
      setAttendeeNotice(
        `${newItems.length} نفر از اعضای «${cat.label}» به لیست حاضرین اضافه شدند.`,
      );
      setTimeout(() => setAttendeeNotice(null), 3000);
    }
  };

  const handleConfirmManualGuest = () => {
    if (!guestDraft.name.trim()) return;
    const newAtt: MeetingAttendeeItem = {
      id: `att-manual-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      userId: undefined,
      name: guestDraft.name.trim(),
      role: guestDraft.role.trim() || 'مدعو / کارشناس مهمان',
      organization:
        guestDraft.organization.trim() ||
        (activeCategory ? activeCategory.name : 'خارج از چارت پروژه'),
      orgType: 'GUEST',
      isManagerOrSupervisor: false,
      attendanceStatus: 'PRESENT',
      requiresSignature: false,
      isManualGuest: true,
      signed: false,
    };

    setFormData((prev) => ({
      ...prev,
      attendeeList: [...prev.attendeeList, newAtt],
    }));
    setGuestDraft({ name: '', role: '', organization: '' });
    setShowManualGuestDrawer(false);
  };

  const handleUpdateAttendeeStatus = (
    index: number,
    status: 'PRESENT' | 'EXCUSED' | 'ABSENT',
  ) => {
    const updated = [...formData.attendeeList];
    updated[index] = { ...updated[index], attendanceStatus: status };
    setFormData((prev) => ({ ...prev, attendeeList: updated }));
  };

  const handleRemoveAttendee = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      attendeeList: prev.attendeeList.filter((_, i) => i !== index),
    }));
  };

  const handleSaveManualGuestSignature = (signatureDataUrl: string) => {
    if (guestPadIndex === null) return;
    const target = formData.attendeeList[guestPadIndex];
    if (!target) {
      setGuestPadIndex(null);
      return;
    }
    const compressed =
      compressSignature(signatureDataUrl, target.name) || signatureDataUrl;
    const nowTime = new Date().toLocaleTimeString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const updated = [...formData.attendeeList];
    updated[guestPadIndex] = {
      ...target,
      signed: true,
      signature: compressed,
      signedAt: `${getTodayShamsi()} ${nowTime}`,
    };
    setFormData((prev) => ({ ...prev, attendeeList: updated }));
    setAttendeeNotice(`امضای مدعو «${target.name}» در محل جلسه ثبت شد.`);
    setTimeout(() => setAttendeeNotice(null), 3000);
    setGuestPadIndex(null);
  };

  // Agenda handlers
  const handleAddAgendaText = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (formData.agenda.includes(trimmed)) return;
    setFormData((prev) => ({
      ...prev,
      agenda: [...prev.agenda, trimmed],
    }));
    setNewAgendaInput('');
  };

  const handleUpdateAgendaItem = (index: number, val: string) => {
    const updated = [...formData.agenda];
    updated[index] = val;
    setFormData((prev) => ({ ...prev, agenda: updated }));
  };

  const handleRemoveAgendaItem = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      agenda: prev.agenda.filter((_, i) => i !== index),
    }));
  };

  // Decisions handlers
  const handleAddDecision = () => {
    const newItem: MeetingDecisionItem = {
      id: `dec-${Date.now()}`,
      itemNumber: formData.structuredDecisions.length + 1,
      description: '',
      actionParty: '',
      actionPartyOrgType: 'CONTRACTOR',
      deadline: formData.date || defaultDate,
      priority: 'MEDIUM',
      status: 'PENDING',
      progress: 0,
      notes: '',
    };
    setFormData((prev) => ({
      ...prev,
      structuredDecisions: [...prev.structuredDecisions, newItem],
    }));
  };

  const handleUpdateDecision = (
    index: number,
    field: keyof MeetingDecisionItem,
    value: any,
  ) => {
    const updated = [...formData.structuredDecisions];
    updated[index] = { ...updated[index], [field]: value };
    setFormData((prev) => ({ ...prev, structuredDecisions: updated }));
  };

  const handleRemoveDecision = (index: number) => {
    const filtered = formData.structuredDecisions.filter((_, i) => i !== index);
    const renumbered = filtered.map((item, idx) => ({
      ...item,
      itemNumber: idx + 1,
    }));
    setFormData((prev) => ({ ...prev, structuredDecisions: renumbered }));
  };

  // Action party options from attendees + project personnel + pillars
  const actionPartySuggestions = useMemo(() => {
    const options: { label: string; group: string }[] = [
      { label: `پیمانکار (${contractorOrgName})`, group: 'ارکان اصلی پروژه' },
      { label: `مهندس مشاور (${consultantOrgName})`, group: 'ارکان اصلی پروژه' },
      { label: `کارفرما (${employerOrgName})`, group: 'ارکان اصلی پروژه' },
    ];

    formData.attendeeList.forEach((att) => {
      if (att.name) {
        const display = `${att.name}${att.role ? ` - ${att.role}` : ''}`;
        if (!options.some((o) => o.label === display)) {
          options.push({ label: display, group: 'حاضرین ثبت‌شده در جلسه' });
        }
      }
    });

    nonAdminUsers.forEach((u) => {
      const display = `${u.fullName}${u.jobTitle ? ` - ${u.jobTitle}` : ''}`;
      if (!options.some((o) => o.label === display)) {
        options.push({ label: display, group: 'سایر اعضای پروژه' });
      }
    });

    return options;
  }, [
    formData.attendeeList,
    nonAdminUsers,
    contractorOrgName,
    consultantOrgName,
    employerOrgName,
  ]);

  const handleSubmit = (e?: React.SyntheticEvent) => {
    if (e && e.preventDefault) {
      e.preventDefault();
    }

    try {
      const finalDate = (formData.date || '').trim() || defaultDate;
      const finalTitle =
        (formData.title || '').trim() ||
        ((formData.agenda || []).length > 0 && formData.agenda[0]?.trim()
          ? formData.agenda[0].trim()
          : 'صورت‌جلسه کارگاهی و پیگیری مصوبات پروژه');
      const finalMinuteNumber =
        (formData.minuteNumber || '').trim() ||
        generateNextSequentialMinuteNumber(activeProject?.id);

      const validDecisions = (formData.structuredDecisions || []).filter(
        (d) => d && (d.description || '').trim() !== '',
      );
      const finalDecisions: MeetingDecisionItem[] =
        validDecisions.length > 0
          ? validDecisions.map((d, idx) => ({
              ...d,
              itemNumber: idx + 1,
              actionParty: (d.actionParty || '').trim() || contractorOrgName,
              deadline: (d.deadline || '').trim() || finalDate,
            }))
          : [
              {
                id: 'dec-1',
                itemNumber: 1,
                description: finalTitle,
                actionParty: contractorOrgName,
                deadline: finalDate,
                priority: 'MEDIUM',
                status: 'PENDING',
              },
            ];

      const validAttendees = (formData.attendeeList || [])
        .filter((a) => a && (a.name || '').trim() !== '')
        .map((a) => {
          if (!isEligibleForSupervisorOrManager(a)) {
            return { ...a, isManagerOrSupervisor: false };
          }
          return a;
        });

      const finalAttendees: MeetingAttendeeItem[] =
        validAttendees.length > 0
          ? validAttendees
          : currentUser
            ? [
                {
                  userId: currentUser.id,
                  name: currentUser.fullName,
                  role:
                    currentUser.jobTitle ||
                    currentUser.jobLevel ||
                    'تنظیم‌کننده صورت‌جلسه',
                  organization: employerOrgName,
                  orgType: 'EMPLOYER' as any,
                  isManagerOrSupervisor: true,
                  attendanceStatus: 'PRESENT',
                  requiresSignature: true,
                  isManualGuest: false,
                },
              ]
            : [];

      const derivedAbsentees = finalAttendees
        .filter((a) => a.attendanceStatus === 'ABSENT' || a.attendanceStatus === 'EXCUSED')
        .map((a) => a.name);

      const cleanedNextAgendaStr = (formData.nextMeetingAgenda || '').trim();
      const cleanedNextAgendas = cleanedNextAgendaStr
        ? cleanedNextAgendaStr
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

      const presentAtts = finalAttendees.filter(
        (a) => a.attendanceStatus !== 'ABSENT',
      );
      const hasContractor = presentAtts.some(
        (a) => a.orgType === 'CONTRACTOR' || a.orgType === 'SUB_CONTRACTOR',
      );
      const hasConsultant = presentAtts.some((a) => a.orgType === 'CONSULTANT');
      const hasEmployer = presentAtts.some((a) => a.orgType === 'EMPLOYER');

      let derivedStructure: MeetingPartiesStructure = 'TRIPARTITE';
      if (hasEmployer && hasContractor && !hasConsultant) {
        derivedStructure = 'BIPARTITE_EMPLOYER_CONTRACTOR';
      } else if (hasConsultant && hasContractor && !hasEmployer) {
        derivedStructure = 'BIPARTITE_CONSULTANT_CONTRACTOR';
      } else if (hasEmployer && hasConsultant && !hasContractor) {
        derivedStructure = 'BIPARTITE_EMPLOYER_CONSULTANT';
      }

      onSave({
        ...formData,
        partiesStructure: derivedStructure,
        minuteNumber: finalMinuteNumber,
        title: finalTitle,
        date: finalDate,
        structuredDecisions: finalDecisions,
        attendeeList: finalAttendees,
        absentees: derivedAbsentees,
        agenda: (formData.agenda || []).filter((a) => (a || '').trim() !== ''),
        nextMeetingAgendas: cleanedNextAgendas,
        nextMeetingAgenda: cleanedNextAgendaStr,
      });
    } catch (error) {
      console.error('Error in handleSubmit:', error);
    } finally {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/60 backdrop-blur-xs p-3 md:p-6 animate-fadeIn"
      dir="rtl"
    >
      <div className="bg-white rounded-3xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl border border-stone-200 overflow-hidden">
        {/* Top Modal Header */}
        <div className="bg-stone-900 text-white p-5 px-6 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30">
              <Users size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black bg-amber-500 text-stone-950 px-2 py-0.5 rounded-md">
                  {effectiveInitial
                    ? 'ویرایش صورت‌جلسه کارگاهی'
                    : 'ثبت صورت‌جلسه رسمی کارگاهی'}
                </span>
                <span className="text-[11px] text-amber-300 font-mono font-bold bg-white/10 px-2 py-0.5 rounded-md flex items-center gap-1">
                  <Lock size={11} />
                  {formData.minuteNumber}
                </span>
              </div>
              <h3 className="font-black text-base text-white mt-1">
                {formData.title || 'صورت‌جلسه رسمی و پیگیری مصوبات پروژه'}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 hover:bg-white/10 rounded-full text-stone-400 hover:text-white transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* 3-Step Agile Navigation Bar */}
        <div className="bg-stone-100 border-b border-stone-200 px-6 py-3 grid grid-cols-3 gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveStep('info')}
            className={`px-3 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
              activeStep === 'info'
                ? 'bg-stone-900 text-white shadow-sm'
                : 'bg-white text-stone-600 hover:bg-stone-200/70 border border-stone-200/80'
            }`}
          >
            <Building size={15} className={activeStep === 'info' ? 'text-amber-400' : 'text-stone-400'} />
            <span>۱. مشخصات و دستور جلسه</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveStep('attendees')}
            className={`px-3 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
              activeStep === 'attendees'
                ? 'bg-stone-900 text-white shadow-sm'
                : 'bg-white text-stone-600 hover:bg-stone-200/70 border border-stone-200/80'
            }`}
          >
            <UserCheck size={15} className={activeStep === 'attendees' ? 'text-amber-400' : 'text-stone-400'} />
            <span>۲. حاضرین و ارکان امضاکننده ({formData.attendeeList.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveStep('decisions')}
            className={`px-3 py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
              activeStep === 'decisions'
                ? 'bg-stone-900 text-white shadow-sm'
                : 'bg-white text-stone-600 hover:bg-stone-200/70 border border-stone-200/80'
            }`}
          >
            <CheckSquare size={15} className={activeStep === 'decisions' ? 'text-amber-400' : 'text-stone-400'} />
            <span>
              ۳. مصوبات اجرایی و جلسه آتی (
              {formData.structuredDecisions.filter((d) => d.description.trim()).length})
            </span>
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* ============================================================== */}
          {/* STEP 1: SPECIFICATIONS & AGENDA                                */}
          {/* ============================================================== */}
          {activeStep === 'info' && (
            <div className="space-y-6 animate-fadeIn">
              {/* Core Meeting Metadata */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-black text-stone-700 mb-1.5">
                    شماره رسمی صورت‌جلسه (سیستمی)
                  </label>
                  <div className="w-full px-3.5 py-2.5 rounded-xl bg-stone-100 border border-stone-200 text-xs font-mono font-black text-stone-700 flex items-center justify-between select-none">
                    <span>{formData.minuteNumber}</span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-sans font-bold bg-stone-200/80 text-stone-600 px-2 py-0.5 rounded-md">
                      <Lock size={11} /> قفل سیستمی
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-black text-stone-700 mb-1.5">
                    نوع و محور جلسه
                  </label>
                  <select
                    value={formData.meetingType}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        meetingType: e.target.value as MeetingCategory,
                      })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-white text-xs font-bold text-stone-800 focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none"
                  >
                    <option value="SITE_COORDINATION">هماهنگی کارگاهی و اجرایی</option>
                    <option value="TECHNICAL">فنی، مهندسی و نقشه‌ها</option>
                    <option value="EXECUTIVE">مدیریتی و کارفرمایی</option>
                    <option value="HSE">کمیته ایمنی و HSE</option>
                    <option value="CLAIM_DISPUTE">بررسی ادعا، صورت‌وضعیت و مالی</option>
                    <option value="HANDOVER">تحویل موقت / قطعی و راه‌اندازی</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-black text-stone-700 mb-1.5">
                    تاریخ تشکیل جلسه <span className="text-red-500">*</span>
                  </label>
                  <ShamsiDatePicker
                    value={formData.date}
                    onChange={(val) => setFormData({ ...formData, date: val })}
                    placeholder="انتخاب تاریخ شمسی"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-1">
                  <label className="block text-xs font-black text-stone-700 mb-1.5">
                    عنوان و موضوع اصلی جلسه <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={formData.title}
                    onChange={(e) =>
                      setFormData({ ...formData, title: e.target.value })
                    }
                    placeholder="مثال: بررسی روند بتن‌ریزی و رفع موانع جبهه شمالی"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-xs font-bold text-stone-800 focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-black text-stone-700 mb-1.5">
                    ساعت برگزاری
                  </label>
                  <input
                    type="text"
                    value={formData.time}
                    onChange={(e) =>
                      setFormData({ ...formData, time: e.target.value })
                    }
                    placeholder="مثال: ۱۰:۰۰ الی ۱۲:۰۰"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-xs font-bold text-stone-800 focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-black text-stone-700 mb-1.5">
                    محل تشکیل جلسه
                  </label>
                  <input
                    type="text"
                    value={formData.location}
                    onChange={(e) =>
                      setFormData({ ...formData, location: e.target.value })
                    }
                    placeholder="مثال: اتاق جلسات کارگاه مرکزی"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 text-xs font-bold text-stone-800 focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none"
                  />
                </div>
              </div>

              {/* Smart Selectors for Chairperson & Secretary */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-stone-50/70 p-4 rounded-2xl border border-stone-200/80">
                <div>
                  <label className="block text-xs font-black text-stone-700 mb-1.5">
                    رئیس / مدیر جلسه (انتخاب از ارکان پروژه یا تایپ)
                  </label>
                  <div className="space-y-1.5">
                    <select
                      value=""
                      onChange={(e) => {
                        if (e.target.value) {
                          setFormData({ ...formData, chairperson: e.target.value });
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white text-xs font-bold text-stone-700 outline-none"
                    >
                      <option value="">انتخاب سریع از مدیران و اعضای پروژه...</option>
                      {nonAdminUsers.map((u) => {
                        const display = `${u.fullName}${u.jobTitle ? ` (${u.jobTitle})` : ''}`;
                        return (
                          <option key={u.id} value={display}>
                            {display}
                          </option>
                        );
                      })}
                    </select>
                    <input
                      type="text"
                      value={formData.chairperson}
                      onChange={(e) =>
                        setFormData({ ...formData, chairperson: e.target.value })
                      }
                      placeholder="نام و سمت رئیس جلسه..."
                      className="w-full px-3.5 py-2 rounded-xl border border-stone-200 bg-white text-xs font-bold text-stone-800 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-black text-stone-700 mb-1.5">
                    دبیر / تنظیم‌کننده صورت‌جلسه
                  </label>
                  <div className="space-y-1.5">
                    <select
                      value=""
                      onChange={(e) => {
                        if (e.target.value) {
                          setFormData({ ...formData, secretary: e.target.value });
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white text-xs font-bold text-stone-700 outline-none"
                    >
                      <option value="">تغییر دبیر جلسه از لیست افراد پروژه...</option>
                      {nonAdminUsers.map((u) => {
                        const display = `${u.fullName}${u.jobTitle ? ` (${u.jobTitle})` : ''}`;
                        return (
                          <option key={u.id} value={display}>
                            {display}
                          </option>
                        );
                      })}
                    </select>
                    <input
                      type="text"
                      value={formData.secretary}
                      onChange={(e) =>
                        setFormData({ ...formData, secretary: e.target.value })
                      }
                      placeholder="نام و سمت دبیر جلسه..."
                      className="w-full px-3.5 py-2 rounded-xl border border-stone-200 bg-white text-xs font-bold text-stone-800 outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Integrated Agenda Section inside Step 1 */}
              <div className="bg-amber-50/40 border border-amber-200/80 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-stone-800 flex items-center gap-1.5">
                    <ListOrdered size={16} className="text-amber-600" />
                    محورها و دستور کار جلسه ({formData.agenda.length} بند)
                  </label>
                  <span className="text-[10px] font-bold text-stone-500">
                    افزودن سریع از قالب‌های استاندارد یا تایپ مستقیم
                  </span>
                </div>

                {/* Quick Templates */}
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_AGENDA_TEMPLATES.map((tpl, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleAddAgendaText(tpl)}
                      className="text-[10px] font-bold bg-white hover:bg-amber-100/70 text-stone-700 border border-stone-200/90 px-2.5 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1"
                    >
                      <Sparkles size={11} className="text-amber-600" />
                      <span>+ {tpl}</span>
                    </button>
                  ))}
                </div>

                {/* Add Agenda Input */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newAgendaInput}
                    onChange={(e) => setNewAgendaInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddAgendaText(newAgendaInput);
                      }
                    }}
                    placeholder="بند جدید دستور کار را بنویسید و Enter بزنید..."
                    className="flex-1 px-3.5 py-2 rounded-xl border border-stone-200 bg-white text-xs font-bold text-stone-800 outline-none focus:border-amber-500"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddAgendaText(newAgendaInput)}
                    className="px-4 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Plus size={14} />
                    <span>افزودن بند</span>
                  </button>
                </div>

                {/* Agenda Items List */}
                {formData.agenda.length > 0 && (
                  <div className="space-y-2 pt-1">
                    {formData.agenda.map((item, idx) => (
                      <div
                        key={idx}
                        className="flex items-center gap-2 bg-white p-2 rounded-xl border border-stone-200"
                      >
                        <span className="w-6 h-6 rounded-lg bg-amber-100 text-amber-900 font-black text-xs flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          value={item}
                          onChange={(e) =>
                            handleUpdateAgendaItem(idx, e.target.value)
                          }
                          className="flex-1 text-xs font-bold text-stone-800 bg-transparent outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveAgendaItem(idx)}
                          className="p-1.5 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* STEP 2: ATTENDEES & SIGNATORIES (COMPACT & SMART)              */}
          {/* ============================================================== */}
          {activeStep === 'attendees' && (
            <div className="space-y-5 animate-fadeIn">
              {attendeeNotice && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2">
                  <Check size={15} className="text-emerald-600" />
                  <span>{attendeeNotice}</span>
                </div>
              )}

              {/* One-Click Organization Personnel Selector */}
              <div className="bg-stone-50 border border-stone-200 rounded-2xl p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {visibleOrgCategories.map((cat) => {
                      const isActive = activeCategory?.id === cat.id;
                      const countInCat = (usersByOrgCategory[cat.id] || []).length;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setSelectedOrgTab(cat.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                            isActive
                              ? 'bg-stone-900 text-white shadow-xs'
                              : 'bg-white text-stone-600 border border-stone-200 hover:bg-stone-100'
                          }`}
                        >
                          <span>{cat.label}</span>
                          <span className="text-[10px] opacity-75">
                            ({countInCat})
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2">
                    {activeCategory && (
                      <button
                        type="button"
                        onClick={() => handleAddAllCategoryUsers(activeCategory)}
                        className="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-950 rounded-xl text-[11px] font-black transition-colors cursor-pointer"
                      >
                        + افزودن همه اعضای {activeCategory.label}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setShowManualGuestDrawer(!showManualGuestDrawer)
                      }
                      className="px-3 py-1.5 bg-white hover:bg-stone-100 text-stone-700 border border-stone-300 rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <UserPlus size={13} />
                      <span>افزودن مدعو خارج از چارت</span>
                    </button>
                  </div>
                </div>

                {/* Search Box */}
                <div className="relative">
                  <Search
                    size={14}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400"
                  />
                  <input
                    type="text"
                    value={attendeeSearchQuery}
                    onChange={(e) => setAttendeeSearchQuery(e.target.value)}
                    placeholder={`جستجوی نام یا سمت در ${activeCategory?.label || 'چارت پروژه'}...`}
                    className="w-full pr-9 pl-3 py-2 bg-white border border-stone-200 rounded-xl text-xs font-bold text-stone-800 outline-none focus:border-amber-500"
                  />
                </div>

                {/* Personnel Chips Grid (Click to toggle) */}
                {activeCategory && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 max-h-44 overflow-y-auto p-1">
                    {(usersByOrgCategory[activeCategory.id] || [])
                      .filter((u) => {
                        if (!attendeeSearchQuery.trim()) return true;
                        const q = attendeeSearchQuery.toLowerCase();
                        return (
                          (u.fullName || '').toLowerCase().includes(q) ||
                          (u.jobTitle || '').toLowerCase().includes(q)
                        );
                      })
                      .map((user) => {
                        const isSelected = formData.attendeeList.some(
                          (a) => a.userId === user.id,
                        );
                        return (
                          <button
                            key={user.id}
                            type="button"
                            onClick={() =>
                              handleToggleUserAttendee(user, activeCategory)
                            }
                            className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer flex items-center justify-between gap-2 ${
                              isSelected
                                ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                                : 'bg-white border-stone-200 hover:border-amber-400 text-stone-800'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-black truncate">
                                {user.fullName}
                              </div>
                              <div className="text-[10px] font-bold text-stone-500 truncate">
                                {user.jobTitle || user.jobLevel || 'کارشناس پروژه'}
                              </div>
                            </div>
                            <div
                              className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                                isSelected
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-stone-100 text-stone-400'
                              }`}
                            >
                              {isSelected ? <Check size={12} /> : <Plus size={12} />}
                            </div>
                          </button>
                        );
                      })}
                  </div>
                )}

                {/* Collapsible Manual Guest Drawer */}
                {showManualGuestDrawer && (
                  <div className="bg-white border border-amber-300 rounded-xl p-3 space-y-2.5 animate-fadeIn">
                    <div className="text-[11px] font-black text-stone-800 flex items-center justify-between">
                      <span>افزودن مدعو / مهمان خارج از چارت پروژه (امضای فیزیکی در نسخه چاپی یا ثبت امضای لمسی در محل جلسه)</span>
                      <button
                        type="button"
                        onClick={() => setShowManualGuestDrawer(false)}
                        className="text-stone-400 hover:text-stone-600"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={guestDraft.name}
                        onChange={(e) =>
                          setGuestDraft({ ...guestDraft, name: e.target.value })
                        }
                        placeholder="نام و نام خانوادگی مدعو *"
                        className="px-3 py-2 border border-stone-200 rounded-lg text-xs font-bold outline-none"
                      />
                      <input
                        type="text"
                        value={guestDraft.role}
                        onChange={(e) =>
                          setGuestDraft({ ...guestDraft, role: e.target.value })
                        }
                        placeholder="سمت / عنوان"
                        className="px-3 py-2 border border-stone-200 rounded-lg text-xs font-bold outline-none"
                      />
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={guestDraft.organization}
                          onChange={(e) =>
                            setGuestDraft({
                              ...guestDraft,
                              organization: e.target.value,
                            })
                          }
                          placeholder="نام سازمان / شرکت"
                          className="flex-1 px-3 py-2 border border-stone-200 rounded-lg text-xs font-bold outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleConfirmManualGuest}
                          className="px-3 py-2 bg-stone-900 text-white rounded-lg text-xs font-black shrink-0 cursor-pointer"
                        >
                          ثبت مدعو
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Compact Attendees Table */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-stone-800 flex items-center gap-1.5">
                    <Users size={15} className="text-amber-600" />
                    جدول نهایی حاضرین و وضعیت حضور / امضا ({formData.attendeeList.length} نفر)
                  </h4>
                  <span className="text-[10px] font-bold text-stone-500">
                    وضعیت حضور (حاضر / غیبت موجه / غایب) را از ستون وضعیت تعیین کنید
                  </span>
                </div>

                {formData.attendeeList.length === 0 ? (
                  <div className="border-2 border-dashed border-stone-200 rounded-2xl p-8 text-center text-xs font-bold text-stone-400">
                    هنوز فردی به لیست حاضرین اضافه نشده است. از بخش بالا روی نام افراد کلیک کنید.
                  </div>
                ) : (
                  <div className="border border-stone-200 rounded-2xl overflow-hidden">
                    <table className="w-full text-right text-xs">
                      <thead>
                        <tr className="bg-stone-100 text-stone-700 border-b border-stone-200">
                          <th className="p-2.5 pr-4 font-black w-10 text-center">ردیف</th>
                          <th className="p-2.5 font-black">نام و نام خانوادگی</th>
                          <th className="p-2.5 font-black">سمت سازمانی</th>
                          <th className="p-2.5 font-black">سازمان / رکن</th>
                          <th className="p-2.5 font-black text-center w-32">وضعیت حضور</th>
                          <th className="p-2.5 font-black text-center w-28">نوع عضویت</th>
                          <th className="p-2.5 font-black text-center w-12">حذف</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 bg-white">
                        {formData.attendeeList.map((att, idx) => (
                          <tr key={att.id || idx} className="hover:bg-stone-50/80">
                            <td className="p-2.5 text-center font-bold text-stone-400">
                              {idx + 1}
                            </td>
                            <td className="p-2.5 font-black text-stone-900">
                              {att.name}
                            </td>
                            <td className="p-2.5 font-bold text-stone-600">
                              {att.role || 'نماینده رسمی'}
                            </td>
                            <td className="p-2.5 font-bold text-stone-600">
                              {att.organization || '-'}
                            </td>
                            <td className="p-2.5 text-center">
                              <select
                                value={att.attendanceStatus || 'PRESENT'}
                                onChange={(e) =>
                                  handleUpdateAttendeeStatus(
                                    idx,
                                    e.target.value as 'PRESENT' | 'EXCUSED' | 'ABSENT',
                                  )
                                }
                                className={`px-2 py-1 rounded-lg text-[11px] font-black border outline-none cursor-pointer ${
                                  att.attendanceStatus === 'ABSENT'
                                    ? 'bg-red-50 text-red-700 border-red-200'
                                    : att.attendanceStatus === 'EXCUSED'
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                }`}
                              >
                                <option value="PRESENT">حاضر در جلسه</option>
                                <option value="EXCUSED">غیبت موجه</option>
                                <option value="ABSENT">غایب</option>
                              </select>
                            </td>
                            <td className="p-2.5 text-center">
                              {att.isManualGuest ? (
                                <div className="flex flex-col items-center gap-1">
                                  {att.signed && att.signature ? (
                                    <>
                                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-black">
                                        ✓ امضا شده (در محل جلسه)
                                      </span>
                                      {att.attendanceStatus !== 'ABSENT' && (
                                        <button
                                          type="button"
                                          onClick={() => setGuestPadIndex(idx)}
                                          className="text-[10px] font-bold text-stone-500 hover:text-amber-700 underline cursor-pointer"
                                        >
                                          تغییر امضا
                                        </button>
                                      )}
                                    </>
                                  ) : (
                                    <>
                                      <span className="px-2 py-0.5 rounded-md bg-stone-100 text-stone-600 border border-stone-200 text-[10px] font-bold">
                                        امضای فیزیکی (نسخه چاپی)
                                      </span>
                                      {att.attendanceStatus !== 'ABSENT' && (
                                        <button
                                          type="button"
                                          onClick={() => setGuestPadIndex(idx)}
                                          className="px-2 py-0.5 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-[10px] font-black inline-flex items-center gap-1 cursor-pointer transition-colors"
                                        >
                                          <PenTool size={10} />
                                          <span>دریافت امضای مدعو</span>
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              ) : (
                                <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200/70 text-[10px] font-black">
                                  امضاکننده رسمی
                                </span>
                              )}
                            </td>
                            <td className="p-2.5 text-center">
                              <button
                                type="button"
                                onClick={() => handleRemoveAttendee(idx)}
                                className="p-1.5 text-stone-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* STEP 3: DECISIONS, ACTION ITEMS & NEXT MEETING                 */}
          {/* ============================================================== */}
          {activeStep === 'decisions' && (
            <div className="space-y-6 animate-fadeIn">
              {/* Decisions Section */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-black text-stone-800 flex items-center gap-1.5">
                      <CheckSquare size={16} className="text-amber-600" />
                      مصوبات، تصمیمات و تکالیف اجرایی جلسه
                    </h4>
                    <p className="text-[10px] font-bold text-stone-500 mt-0.5">
                      مسئول پیگیری هر مصوبه را از بین حاضرین جلسه یا ارکان پروژه انتخاب کنید
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddDecision}
                    className="px-3.5 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Plus size={14} />
                    <span>افزودن بند مصوبه جدید</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {formData.structuredDecisions.map((dec, idx) => (
                    <div
                      key={dec.id || idx}
                      className="bg-stone-50 border border-stone-200 rounded-2xl p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="px-2.5 py-0.5 rounded-lg bg-amber-500 text-stone-950 font-black text-[11px]">
                          مصوبه شماره {idx + 1}
                        </span>
                        {formData.structuredDecisions.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveDecision(idx)}
                            className="text-stone-400 hover:text-red-600 p-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1 text-[11px] font-bold"
                          >
                            <Trash2 size={13} />
                            <span>حذف بند</span>
                          </button>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-black text-stone-700 mb-1">
                          شرح دقیق مصوبه و تکلیف اجرایی <span className="text-red-500">*</span>
                        </label>
                        <textarea
                          rows={2}
                          value={dec.description}
                          onChange={(e) =>
                            handleUpdateDecision(idx, 'description', e.target.value)
                          }
                          placeholder="شرح تصمیم، تعهد یا اقدام لازم‌الاجرا را بنویسید..."
                          className="w-full px-3.5 py-2 rounded-xl border border-stone-200 bg-white text-xs font-bold text-stone-800 outline-none focus:border-amber-500"
                        />
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {/* Smart Action Party Selector */}
                        <div>
                          <label className="block text-[11px] font-black text-stone-700 mb-1">
                            مسئول پیگیری / متعهد اقدام
                          </label>
                          <div className="space-y-1.5">
                            <select
                              value=""
                              onChange={(e) => {
                                if (e.target.value) {
                                  handleUpdateDecision(
                                    idx,
                                    'actionParty',
                                    e.target.value,
                                  );
                                }
                              }}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white text-[11px] font-bold text-stone-700 outline-none"
                            >
                              <option value="">انتخاب از حاضرین / ارکان پروژه...</option>
                              {actionPartySuggestions.map((opt, oIdx) => (
                                <option key={oIdx} value={opt.label}>
                                  [{opt.group}] {opt.label}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={dec.actionParty}
                              onChange={(e) =>
                                handleUpdateDecision(
                                  idx,
                                  'actionParty',
                                  e.target.value,
                                )
                              }
                              placeholder="نام فرد یا رکن مسئول..."
                              className="w-full px-3 py-1.5 rounded-lg border border-stone-200 bg-white text-xs font-bold text-stone-800 outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-black text-stone-700 mb-1">
                            مهلت انجام تعهد
                          </label>
                          <ShamsiDatePicker
                            value={dec.deadline || formData.date}
                            onChange={(val) =>
                              handleUpdateDecision(idx, 'deadline', val)
                            }
                            placeholder="انتخاب مهلت اقدام"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-black text-stone-700 mb-1">
                            اولویت پیگیری
                          </label>
                          <select
                            value={dec.priority || 'MEDIUM'}
                            onChange={(e) =>
                              handleUpdateDecision(idx, 'priority', e.target.value)
                            }
                            className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white text-xs font-bold text-stone-800 outline-none"
                          >
                            <option value="LOW">عادی</option>
                            <option value="MEDIUM">متوسط</option>
                            <option value="HIGH">فوری (High)</option>
                            <option value="CRITICAL">بحرانی (Critical)</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Next Meeting & Secretariat Notes */}
              <div className="bg-stone-50 border border-stone-200 rounded-2xl p-4 space-y-4">
                <h4 className="text-xs font-black text-stone-800 flex items-center gap-1.5">
                  <Calendar size={15} className="text-amber-600" />
                  برنامه جلسه آتی و ملاحظات تکمیلی دبیرخانه (اختیاری)
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-black text-stone-700 mb-1">
                      تاریخ جلسه آتی
                    </label>
                    <ShamsiDatePicker
                      value={formData.nextMeetingDate}
                      onChange={(val) =>
                        setFormData({ ...formData, nextMeetingDate: val })
                      }
                      placeholder="انتخاب تاریخ جلسه بعدی"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-black text-stone-700 mb-1">
                      محل تشکیل جلسه آتی
                    </label>
                    <input
                      type="text"
                      value={formData.nextMeetingLocation}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          nextMeetingLocation: e.target.value,
                        })
                      }
                      placeholder="مثال: دفتر کارگاه پروژه"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 bg-white text-xs font-bold text-stone-800 outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-black text-stone-700 mb-1">
                      دستور کار پیشنهادی جلسه آتی
                    </label>
                    <textarea
                      rows={2}
                      value={formData.nextMeetingAgenda}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          nextMeetingAgenda: e.target.value,
                        })
                      }
                      placeholder="موضوعات جلسه بعدی..."
                      className="w-full px-3.5 py-2 rounded-xl border border-stone-200 bg-white text-xs font-bold text-stone-800 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-black text-stone-700 mb-1">
                      ملاحظات و توضیحات تکمیلی دبیرخانه
                    </label>
                    <textarea
                      rows={2}
                      value={formData.notes}
                      onChange={(e) =>
                        setFormData({ ...formData, notes: e.target.value })
                      }
                      placeholder="توضیحات تکمیلی پیرامون صورت‌جلسه..."
                      className="w-full px-3.5 py-2 rounded-xl border border-stone-200 bg-white text-xs font-bold text-stone-800 outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </form>

        {/* Modal Footer */}
        <div className="bg-stone-100 border-t border-stone-200 p-4 px-6 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            {activeStep !== 'info' && (
              <button
                type="button"
                onClick={() =>
                  setActiveStep(activeStep === 'decisions' ? 'attendees' : 'info')
                }
                className="px-4 py-2 bg-white hover:bg-stone-200/70 text-stone-700 border border-stone-300 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <ChevronRight size={15} />
                <span>گام قبلی</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-stone-200 hover:bg-stone-300 text-stone-700 rounded-xl text-xs font-bold cursor-pointer"
            >
              انصراف
            </button>

            {activeStep !== 'decisions' ? (
              <button
                type="button"
                onClick={() =>
                  setActiveStep(activeStep === 'info' ? 'attendees' : 'decisions')
                }
                className="px-5 py-2 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <span>گام بعدی</span>
                <ChevronLeft size={15} />
              </button>
            ) : null}

            <button
              type="button"
              onClick={handleSubmit}
              className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-stone-950 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-md shadow-amber-500/20"
            >
              <Check size={15} strokeWidth={3} />
              <span>
                {effectiveInitial ? 'ذخیره تغییرات صورت‌جلسه' : 'ثبت نهایی صورت‌جلسه'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Live Signature Pad / Upload Modal for Manual Guests */}
      <GuestSignaturePadModal
        isOpen={guestPadIndex !== null}
        onClose={() => setGuestPadIndex(null)}
        guestName={
          guestPadIndex !== null ? formData.attendeeList[guestPadIndex]?.name || '' : ''
        }
        guestRole={
          guestPadIndex !== null ? formData.attendeeList[guestPadIndex]?.role : undefined
        }
        guestOrganization={
          guestPadIndex !== null
            ? formData.attendeeList[guestPadIndex]?.organization
            : undefined
        }
        initialSignature={
          guestPadIndex !== null
            ? formData.attendeeList[guestPadIndex]?.signature
            : undefined
        }
        onSaveSignature={handleSaveManualGuestSignature}
      />
    </div>
  );
};
