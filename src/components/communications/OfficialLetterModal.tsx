import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  X, Save, Paperclip, Plus, Trash2,
  Bold, Italic, Underline, AlignRight, AlignCenter,
  AlignJustify, Table as TableIcon,
  Sparkles, Check, AlertCircle, Shield,
  Send, UserCheck, PenTool, Users, Lock, Edit3, Inbox, Stamp
} from 'lucide-react';
import {
  OfficialLetter, LetterScope, LetterType, LetterPriority,
  LetterConfidentiality, LetterAttachment, LetterTranscript,
  Project
} from '../../../types';
import { SystemAdminService } from '../../../services/systemAdminService';
import { HRService } from '../../../services/hrService';
import { SystemUser } from '../../../systemAdminTypes';
import { formatUserDisplayFormal } from '../../utils/userFormatter';
import { ShamsiDatePicker } from '../ShamsiDatePicker';
import {
  generateNextSequentialLetterNumber,
  generateNextIndicatorNumber,
  isAuthorizedLetterSignatory,
  getOrganizationSignatoryManagers
} from '../../utils/secretariatUtils';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Button,
  MODAL_OVERLAY_VARIANTS,
  MODAL_CONTENT_VARIANTS,
  SPRING_UNIFIED,
  appToast,
} from '../../../components/ui';
import { escapeHtml, sanitizeReportHtml } from '../../../services/officialReportTemplate';

export type LetterSubmissionMode =
  | 'DRAFT'
  | 'SUBMIT_FOR_SIGNATURE'
  | 'SIGN_AND_ISSUE'
  | 'REGISTER_INCOMING';

export type OfficialLetterSavePayload = Partial<OfficialLetter> & {
  submissionMode?: LetterSubmissionMode;
  targetSignatoryUserId?: string;
  attachDigitalSignature?: boolean;
  sendDirectly?: boolean;
  isIncomingExternal?: boolean;
};

interface OfficialLetterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (letterData: OfficialLetterSavePayload) => void;
  initialLetter?: OfficialLetter | null;
  initialRegistrationMode?: 'OUTGOING' | 'INCOMING_EXTERNAL';
  selectedProjectId: string;
  projects: Project[];
  currentUser: SystemUser | null;
  existingLetters?: OfficialLetter[];
}

const FONT_FAMILIES = [
  { id: 'Vazirmatn', label: 'وزیرمتن (استاندارد)' },
  { id: 'B Nazanin', label: 'بی نازنین (B Nazanin)' },
  { id: 'B Titr', label: 'بی تیتر (B Titr)' },
  { id: 'B Zar', label: 'بی زر (B Zar)' },
  { id: 'B Mitra', label: 'بی میترا (B Mitra)' },
  { id: 'B Lotus', label: 'بی لوتوس (B Lotus)' },
  { id: 'IRANSans', label: 'ایران‌سنس (IRANSans)' },
  { id: 'Tahoma', label: 'تاهوُما (Tahoma)' },
];

const FONT_SIZES = [
  { id: '11px', label: '۱۱ (ریز)' },
  { id: '12px', label: '۱۲ (متوسط ریز)' },
  { id: '13px', label: '۱۳ (اداری فشرده)' },
  { id: '14px', label: '۱۴ (استاندارد اداری)' },
  { id: '15px', label: '۱۵ (متوسط درشت)' },
  { id: '16px', label: '۱۶ (بزرگ)' },
  { id: '18px', label: '۱۸ (تیتر)' },
];

const LETTER_TEMPLATES: {
  id: string;
  title: string;
  type: LetterType;
  subject: string;
  content: string;
}[] = [
  {
    id: 'tpl_drawings_review',
    title: 'ارسال نقشه‌های کارگاهی (Shop Drawing) جهت تصویب',
    type: 'TECHNICAL',
    subject: 'ارسال نقشه‌های کارگاهی (Shop Drawing) جهت بررسی و ابلاغ اجرا',
    content: `<p><strong>با سلام و احترام؛</strong></p><p>به پیوست یک سری کامل نقشه‌های کارگاهی (Shop Drawing) به همراه مدارک فنی مربوطه جهت بررسی، اظهارنظر و ابلاغ جهت اجرا (IFC) ایفاد می‌گردد.</p><p>مستدعی است دستور فرمایید نتیجه بررسی و تاییدیه مربوطه را به این شرکت ابلاغ نمایند تا عملیات اجرایی طبق برنامه ادامه یابد.</p><p><strong>با تشکر و تجدید احترام</strong></p>`
  },
  {
    id: 'tpl_statement_submit',
    title: 'ارسال صورت‌وضعیت موقت کارکرد اجرایی',
    type: 'FINANCIAL',
    subject: 'ارسال صورت‌وضعیت موقت کارکرد اجرایی به همراه خلاصه متره و ریزمتره پیوست',
    content: `<p><strong>با سلام و احترام؛</strong></p><p>به پیوست یک نسخه کامل صورت‌وضعیت موقت کارکرد این شرکت به همراه خلاصه متره، ریزمتره، صورتمجالس کارگاهی و مستندات کنترل کیفیت تاییدشده جهت رسیدگی و صدور گواهی پرداخت تقدیم می‌گردد.</p><p>خواهشمند است دستور فرمایید نسبت به بررسی و انعکاس آن به کارفرمای محترم اقدام مقتضی معمول گردد.</p><p><strong>با تشکر و تجدید احترام</strong></p>`
  },
  {
    id: 'tpl_site_obstacles',
    title: 'اعلام معارضات کارگاهی و درخواست تحویل جبهه کاری',
    type: 'CONTRACTUAL',
    subject: 'اعلام وجود معارضات در محدوده عملیات و درخواست رفع مانع جبهه کاری',
    content: `<p><strong>با سلام و احترام؛</strong></p><p>پیرو بازدیدهای میدانی، به استحضار می‌رساند در محدوده جبهه کاری پروژه معارضات تاسیساتی/ملکی وجود دارد که امکان ادامه عملیات اجرایی را سلب نموده است.</p><p>لذا خواهشمند است دستور فرمایید جهت هماهنگی و رفع معارض اقدام لازم به عمل آید.</p><p><strong>با تشکر و تجدید احترام</strong></p>`
  },
  {
    id: 'tpl_variation_order',
    title: 'درخواست ابلاغ دستور کار / قیمت جدید',
    type: 'TECHNICAL',
    subject: 'ارسال برآورد و مدارک فنی جهت بررسی و ابلاغ دستور کار رسمی',
    content: `<p><strong>با سلام و احترام؛</strong></p><p>عطف به نیازهای فنی کارگاه، به پیوست جدول برآورد مقادیر و مدارک فنی آیتم‌های جدید کارگاهی جهت بررسی و ابلاغ دستور کار رسمی تقدیم می‌گردد.</p><p>خواهشمند است دستور فرمایید مراتب بررسی و ابلاغیه رسمی جهت شروع عملیات اجرایی صادر گردد.</p><p><strong>با تشکر و تجدید احترام</strong></p>`
  },
  {
    id: 'tpl_hse_notice',
    title: 'ابلاغ موارد ایمنی و بهداشت کارگاه (HSE)',
    type: 'SAFETY',
    subject: 'ابلاغ گزارش بازرسی ایمنی کارگاه و لزوم رعایت الزامات HSE',
    content: `<p><strong>با سلام و احترام؛</strong></p><p>پیرو بازرسی ایمنی و بهداشت حرفه‌ای (HSE) صورت‌گرفته از جبهه‌های کاری، موارد نیازمند ایمن‌سازی به شرح گزارش پیوست مشاهده گردیده است.</p><p>مقتضی است نسبت به ایمن‌سازی کامل محدوده و ارسال گزارش اقدام اصلاحی به واحد HSE اقدام فرمایید.</p><p><strong>با تشکر و تجدید احترام</strong></p>`
  },
  {
    id: 'tpl_general_admin',
    title: 'مکاتبه اداری و هماهنگی عمومی پروژه',
    type: 'ADMINISTRATIVE',
    subject: 'هماهنگی اداری و اعلام مراتب جهت استحضار و دستور اقدام',
    content: `<p><strong>با سلام و احترام؛</strong></p><p>احتراماً، بدین‌وسیله به استحضار می‌رساند...</p><p><br></p><p><strong>با تشکر و تجدید احترام</strong></p>`
  }
];

const TRANSCRIPT_NOTE_PRESETS = [
  'جهت استحضار',
  'جهت استحضار و صدور دستور اقدام لازم',
  'جهت پیگیری و اقدام مقتضی',
  'جهت بهره‌برداری و ضبط در پرونده پروژه',
];

export const OfficialLetterModal: React.FC<OfficialLetterModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialLetter,
  initialRegistrationMode = 'OUTGOING',
  selectedProjectId,
  projects,
  currentUser,
  existingLetters = []
}) => {
  // 2 Agile Tabs instead of 4 bloated steps
  const [activeTab, setActiveTab] = useState<'DETAILS_RECIPIENT' | 'ATTACH_CC'>('DETAILS_RECIPIENT');
  const [registrationMode, setRegistrationMode] = useState<'OUTGOING' | 'INCOMING_EXTERNAL'>(initialRegistrationMode);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittingMode, setSubmittingMode] = useState<LetterSubmissionMode | null>(null);

  // Toggle for custom overriding recipient titles (collapsed by default to avoid redundant boxes)
  const [isCustomRecipientEditOpen, setIsCustomRecipientEditOpen] = useState(false);
  // Toggle for adding a custom out-of-chart transcript recipient
  const [isCustomTranscriptOpen, setIsCustomTranscriptOpen] = useState(false);

  const [projectId, setProjectId] = useState(initialLetter?.projectId || selectedProjectId);
  const [letterNumber, setLetterNumber] = useState(initialLetter?.letterNumber || '');
  const [indicatorNumber, setIndicatorNumber] = useState(initialLetter?.indicatorNumber || '');
  const [incomingIndicatorNumber, setIncomingIndicatorNumber] = useState(initialLetter?.incomingIndicatorNumber || '');
  const [date, setDate] = useState(initialLetter?.date || '');
  const [subject, setSubject] = useState(initialLetter?.subject || '');
  const [scope, setScope] = useState<LetterScope>(initialLetter?.scope || 'EXTERNAL');
  const [letterType, setLetterType] = useState<LetterType>(initialLetter?.letterType || 'TECHNICAL');
  const [priority, setPriority] = useState<LetterPriority>(initialLetter?.priority || 'NORMAL');
  const [confidentiality, setConfidentiality] = useState<LetterConfidentiality>(initialLetter?.confidentiality || 'NORMAL');

  // Incoming external letter specific fields
  const [externalSenderOrgName, setExternalSenderOrgName] = useState('');
  const [externalSenderPersonName, setExternalSenderPersonName] = useState('');

  const [receiverTitle, setReceiverTitle] = useState(initialLetter?.receiverTitle || '');
  const [receiverNameTitle, setReceiverNameTitle] = useState(initialLetter?.receiverNameTitle || '');
  const [receiverJobTitle, setReceiverJobTitle] = useState(initialLetter?.receiverJobTitle || initialLetter?.receiverTitle || '');
  const [receiverOrgName, setReceiverOrgName] = useState(initialLetter?.receiverOrgName || '');
  const [receiverOrgId, setReceiverOrgId] = useState(initialLetter?.receiverOrgId || '');
  const [receiverUserId, setReceiverUserId] = useState(initialLetter?.receiverUserId || '');
  const [attentionTo, setAttentionTo] = useState(initialLetter?.attentionTo || '');
  const [parentLetterId, setParentLetterId] = useState(initialLetter?.parentLetterId || '');

  const [fontFamily, setFontFamily] = useState(initialLetter?.fontFamily || 'Vazirmatn');
  const [fontSize, setFontSize] = useState(initialLetter?.fontSize || '14px');
  const [content, setContent] = useState(initialLetter?.content || '<p><strong>با سلام و احترام؛</strong></p><p><br></p>');

  const [attachments, setAttachments] = useState<LetterAttachment[]>(initialLetter?.attachments || []);
  const [transcripts, setTranscripts] = useState<LetterTranscript[]>(initialLetter?.transcripts || []);

  // Systemic transcript selector state
  const [selectedTranscriptUserId, setSelectedTranscriptUserId] = useState('');
  const [selectedTranscriptOrgId, setSelectedTranscriptOrgId] = useState('');
  const [newTranscriptName, setNewTranscriptName] = useState('');
  const [newTranscriptOrg, setNewTranscriptOrg] = useState('');
  const [newTranscriptRole, setNewTranscriptRole] = useState('');
  const [newTranscriptNote, setNewTranscriptNote] = useState('جهت استحضار');

  // RBAC & Digital Signature State
  const [attachDigitalSignature, setAttachDigitalSignature] = useState(true);
  const [targetSignatoryUserId, setTargetSignatoryUserId] = useState('');

  // Table Generator Modal State
  const [isTableModalOpen, setIsTableModalOpen] = useState(false);
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(3);

  const editorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const organizations = useMemo(() => SystemAdminService.getOrganizations(), [isOpen]);
  const allUsers = useMemo(() => SystemAdminService.getUsers(), [isOpen]);
  const currentOrg = useMemo(
    () => (currentUser ? SystemAdminService.getOrganization(currentUser.orgId) : undefined),
    [currentUser, isOpen]
  );

  const canSignDirectly = useMemo(
    () => isAuthorizedLetterSignatory(currentUser),
    [currentUser]
  );

  const orgSignatoryManagers = useMemo(
    () => getOrganizationSignatoryManagers(currentUser?.orgId, allUsers, currentUser?.id),
    [currentUser, allUsers]
  );

  useEffect(() => {
    if (orgSignatoryManagers.length > 0 && !targetSignatoryUserId) {
      setTargetSignatoryUserId(orgSignatoryManagers[0].id);
    }
  }, [orgSignatoryManagers, targetSignatoryUserId]);

  const activeProject = useMemo(
    () => projects.find(p => String(p.id) === String(projectId)) || null,
    [projects, projectId]
  );

  // Candidate recipient users based on mode, selected scope & receiverOrgId
  const candidateRecipientUsers = useMemo(() => {
    if (registrationMode === 'INCOMING_EXTERNAL' || scope === 'INTERNAL') {
      return allUsers.filter(u => u.orgId === currentUser?.orgId && u.isActive !== false);
    }
    if (receiverOrgId) {
      return allUsers.filter(u => u.orgId === receiverOrgId && u.isActive !== false);
    }
    return allUsers.filter(u => u.orgId !== currentUser?.orgId && u.isActive !== false);
  }, [registrationMode, scope, receiverOrgId, allUsers, currentUser]);

  // Smart Auto-Fill when selecting a recipient user from organizational chart
  const handleSelectRecipientUser = (userId: string) => {
    setReceiverUserId(userId);
    const userObj = allUsers.find(u => u.id === userId);
    if (!userObj) return;

    const userOrg = organizations.find(o => o.id === userObj.orgId);
    if (userOrg) {
      setReceiverOrgId(userOrg.id);
      setReceiverOrgName(userOrg.name);
    }

    const rawJob = (userObj.jobTitle || userObj.jobLevel || 'مسئول').trim();
    const formalJob = rawJob.includes('محترم') ? rawJob : `${rawJob} محترم ${userOrg?.name || ''}`.trim();
    const formalName = userObj.fullName.startsWith('جناب') || userObj.fullName.startsWith('سرکار')
      ? userObj.fullName
      : `جناب آقای / سرکار خانم ${userObj.fullName}`;

    setReceiverJobTitle(formalJob);
    setReceiverNameTitle(formalName);
    setReceiverTitle(`${formalName} - ${formalJob}`);
    if (formError) setFormError(null);
  };

  // Initialize or reset form values whenever modal opens or initialLetter changes
  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setActiveTab('DETAILS_RECIPIENT');
    setIsCustomRecipientEditOpen(false);
    setIsCustomTranscriptOpen(false);

    if (initialLetter && initialLetter.id) {
      const c = initialLetter.content || '<p><strong>با سلام و احترام؛</strong></p><p><br></p>';
      setRegistrationMode('OUTGOING');
      setProjectId(initialLetter.projectId || selectedProjectId);
      setLetterNumber(initialLetter.letterNumber || '');
      setIndicatorNumber(initialLetter.indicatorNumber || '');
      setIncomingIndicatorNumber(initialLetter.incomingIndicatorNumber || '');
      setDate(initialLetter.date || '');
      setSubject(initialLetter.subject || '');
      setScope(initialLetter.scope || 'INTERNAL');
      setLetterType(initialLetter.letterType || 'TECHNICAL');
      setPriority(initialLetter.priority || 'NORMAL');
      setConfidentiality(initialLetter.confidentiality || 'NORMAL');
      setReceiverTitle(initialLetter.receiverTitle || '');
      setReceiverNameTitle(initialLetter.receiverNameTitle || '');
      setReceiverJobTitle(initialLetter.receiverJobTitle || initialLetter.receiverTitle || '');
      setReceiverOrgName(initialLetter.receiverOrgName || '');
      setReceiverOrgId(initialLetter.receiverOrgId || '');
      setReceiverUserId(initialLetter.receiverUserId || '');
      setAttentionTo(initialLetter.attentionTo || '');
      setParentLetterId(initialLetter.parentLetterId || '');
      setFontFamily(initialLetter.fontFamily || 'Vazirmatn');
      setFontSize(initialLetter.fontSize || '14px');
      const safeLoadedContent = sanitizeReportHtml(c);
      setContent(safeLoadedContent);
      setAttachments(initialLetter.attachments || []);
      setTranscripts(initialLetter.transcripts || []);

      if (editorRef.current) {
        editorRef.current.innerHTML = safeLoadedContent;
      }
    } else {
      const todayFa = new Date().toLocaleDateString('fa-IR');
      const modeToUse = initialRegistrationMode || 'OUTGOING';
      setRegistrationMode(modeToUse);

      const resolvedScope: LetterScope = modeToUse === 'INCOMING_EXTERNAL'
        ? 'EXTERNAL'
        : (initialLetter?.scope || 'EXTERNAL');
      const defaultContent = initialLetter?.content || '<p><strong>با سلام و احترام؛</strong></p><p>احتراماً، به استحضار می‌رساند...</p>';

      const defaultTargetOrg = modeToUse === 'INCOMING_EXTERNAL'
        ? currentOrg
        : resolvedScope === 'EXTERNAL'
          ? organizations.find(o => o.id !== currentUser?.orgId && (o.type === 'CONSULTANT' || o.type === 'EMPLOYER'))
          : currentOrg;

      setProjectId(initialLetter?.projectId || selectedProjectId);
      setLetterNumber(
        modeToUse === 'INCOMING_EXTERNAL'
          ? ''
          : (initialLetter?.letterNumber || generateNextSequentialLetterNumber(existingLetters, resolvedScope, currentOrg?.type))
      );
      setIndicatorNumber(initialLetter?.indicatorNumber || '');
      setIncomingIndicatorNumber(
        modeToUse === 'INCOMING_EXTERNAL'
          ? generateNextIndicatorNumber(existingLetters, 'IN')
          : ''
      );
      setExternalSenderOrgName('');
      setExternalSenderPersonName('');
      setDate(initialLetter?.date || todayFa);
      setSubject(initialLetter?.subject || '');
      setScope(resolvedScope);
      setLetterType(initialLetter?.letterType || 'TECHNICAL');
      setPriority(initialLetter?.priority || 'NORMAL');
      setConfidentiality(initialLetter?.confidentiality || 'NORMAL');

      setReceiverOrgId(initialLetter?.receiverOrgId || defaultTargetOrg?.id || '');
      setReceiverOrgName(initialLetter?.receiverOrgName || defaultTargetOrg?.name || '');

      // Auto-select default recipient manager from target org if not pre-supplied
      if (initialLetter?.receiverTitle || initialLetter?.receiverJobTitle) {
        setReceiverTitle(initialLetter?.receiverTitle || '');
        setReceiverNameTitle(initialLetter?.receiverNameTitle || '');
        setReceiverJobTitle(initialLetter?.receiverJobTitle || '');
        setReceiverUserId(initialLetter?.receiverUserId || '');
      } else if (defaultTargetOrg) {
        const targetManagers = getOrganizationSignatoryManagers(defaultTargetOrg.id, allUsers);
        if (targetManagers.length > 0) {
          const mgr = targetManagers[0];
          const rawJob = (mgr.jobTitle || mgr.jobLevel || 'مدیر پروژه').trim();
          const formalJob = rawJob.includes('محترم') ? rawJob : `${rawJob} محترم ${defaultTargetOrg.name}`;
          const formalName = `جناب آقای / سرکار خانم ${mgr.fullName}`;
          setReceiverUserId(mgr.id);
          setReceiverJobTitle(formalJob);
          setReceiverNameTitle(formalName);
          setReceiverTitle(`${formalName} - ${formalJob}`);
        } else {
          setReceiverUserId('');
          setReceiverJobTitle('');
          setReceiverNameTitle('');
          setReceiverTitle('');
        }
      }

      setAttentionTo(initialLetter?.attentionTo || '');
      setParentLetterId(initialLetter?.parentLetterId || '');
      setFontFamily(initialLetter?.fontFamily || 'Vazirmatn');
      setFontSize(initialLetter?.fontSize || '14px');
      const safeDefaultContent = sanitizeReportHtml(defaultContent);
      setContent(safeDefaultContent);
      setAttachments(initialLetter?.attachments || []);
      setTranscripts(initialLetter?.transcripts || []);

      if (editorRef.current) {
        editorRef.current.innerHTML = safeDefaultContent;
      }
    }
  }, [initialLetter, initialRegistrationMode, isOpen, selectedProjectId]);

  // Switch between OUTGOING and INCOMING_EXTERNAL modes cleanly
  const handleSwitchRegistrationMode = (nextMode: 'OUTGOING' | 'INCOMING_EXTERNAL') => {
    setRegistrationMode(nextMode);
    setFormError(null);
    if (nextMode === 'INCOMING_EXTERNAL') {
      setScope('EXTERNAL');
      setLetterNumber('');
      setIncomingIndicatorNumber(generateNextIndicatorNumber(existingLetters, 'IN'));
      if (currentOrg) {
        setReceiverOrgId(currentOrg.id);
        setReceiverOrgName(currentOrg.name);
        const myOrgManagers = getOrganizationSignatoryManagers(currentOrg.id, allUsers);
        if (myOrgManagers.length > 0) {
          handleSelectRecipientUser(myOrgManagers[0].id);
        }
      }
    } else {
      setIncomingIndicatorNumber('');
      setLetterNumber(generateNextSequentialLetterNumber(existingLetters, scope, currentOrg?.type));
      const targetOrg = scope === 'EXTERNAL'
        ? organizations.find(o => o.id !== currentUser?.orgId && (o.type === 'CONSULTANT' || o.type === 'EMPLOYER'))
        : currentOrg;
      if (targetOrg) {
        setReceiverOrgId(targetOrg.id);
        setReceiverOrgName(targetOrg.name);
        const mgrs = getOrganizationSignatoryManagers(targetOrg.id, allUsers);
        if (mgrs.length > 0) {
          handleSelectRecipientUser(mgrs[0].id);
        }
      }
    }
  };

  // Sync content from contentEditable
  const handleEditorInput = () => {
    if (editorRef.current) {
      setContent(editorRef.current.innerHTML);
    }
  };

  useEffect(() => {
    const safeContent = sanitizeReportHtml(content);
    if (editorRef.current && safeContent !== editorRef.current.innerHTML) {
      editorRef.current.innerHTML = safeContent;
    }
  }, [isOpen, initialLetter]);

  // Editor formatting commands
  const execCmd = (cmd: string, value: string | undefined = undefined) => {
    document.execCommand(cmd, false, value);
    if (editorRef.current) {
      setContent(editorRef.current.innerHTML);
    }
  };

  // Insert Table into A4 Sheet
  const handleInsertTable = () => {
    let tableHtml = `<table style="width: 100%; border-collapse: collapse; margin: 12px auto; border: 1px solid #475569; font-size: 12px;"><thead><tr style="background: #f1f5f9;">`;
    for (let c = 1; c <= tableCols; c++) {
      tableHtml += `<th style="border: 1px solid #475569; padding: 6px 8px; font-weight: bold; text-align: center;">ستون ${c}</th>`;
    }
    tableHtml += `</tr></thead><tbody>`;
    for (let r = 1; r <= tableRows; r++) {
      tableHtml += `<tr>`;
      for (let c = 1; c <= tableCols; c++) {
        tableHtml += `<td style="border: 1px solid #475569; padding: 6px 8px; text-align: center;">مقدار ${r}-${c}</td>`;
      }
      tableHtml += `</tr>`;
    }
    tableHtml += `</tbody></table><p><br></p>`;

    if (editorRef.current) {
      editorRef.current.focus();
    }
    execCmd('insertHTML', tableHtml);
    setIsTableModalOpen(false);
  };

  // Apply standard correspondence template
  const handleApplyTemplate = (tpl: typeof LETTER_TEMPLATES[0]) => {
    const safeTplContent = sanitizeReportHtml(tpl.content);
    setLetterType(tpl.type);
    setSubject(tpl.subject);
    setContent(safeTplContent);
    if (editorRef.current) {
      editorRef.current.innerHTML = safeTplContent;
    }
    if (formError) setFormError(null);
  };

  // Insert reference sentence into letter body
  const handleInsertParentRefText = (parentLet: OfficialLetter) => {
    const refHtml = sanitizeReportHtml(
      `<p><strong>با سلام و احترام؛</strong></p><p>بازگشت / پیرو نامه شماره <strong>${escapeHtml(parentLet.letterNumber || '')}</strong> مورخ <strong>${escapeHtml(parentLet.date || '')}</strong> در خصوص <em>«${escapeHtml(parentLet.subject || '')}»</em>، به استحضار می‌رساند:</p><p><br></p>`
    );
    setContent(refHtml);
    if (editorRef.current) {
      editorRef.current.innerHTML = refHtml;
    }
  };

  // Attachments handler
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    Array.from(files).forEach(file => {
      const reader = new FileReader();
      reader.onload = (uploadEvent) => {
        const newAttachment: LetterAttachment = {
          id: 'att-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7),
          name: file.name,
          size: (file.size / 1024).toFixed(1) + ' KB',
          type: file.type || 'application/octet-stream',
          dataUrl: uploadEvent.target?.result as string,
          uploadDate: new Date().toLocaleDateString('fa-IR')
        };
        setAttachments(prev => [...prev, newAttachment]);
      };
      reader.readAsDataURL(file);
    });

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments(prev => prev.filter(a => a.id !== id));
  };

  // Systemic Transcript selection from organizational chart
  const handleSelectTranscriptUser = (userId: string) => {
    setSelectedTranscriptUserId(userId);
    if (!userId) return;
    const u = allUsers.find(user => user.id === userId);
    if (!u) return;
    const org = organizations.find(o => o.id === u.orgId);
    setSelectedTranscriptOrgId(org?.id || '');
    setNewTranscriptName(u.fullName);
    setNewTranscriptRole(u.jobTitle || u.jobLevel || '');
    setNewTranscriptOrg(org?.name || '');
  };

  const handleAddTranscript = () => {
    if (!newTranscriptName.trim()) return;
    const newTranscript: LetterTranscript = {
      id: 'tr-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      userId: selectedTranscriptUserId || undefined,
      orgId: selectedTranscriptOrgId || undefined,
      recipientName: newTranscriptName.trim(),
      orgName: newTranscriptOrg.trim() || undefined,
      roleOrJobTitle: newTranscriptRole.trim() || undefined,
      note: newTranscriptNote.trim() || undefined
    };
    setTranscripts(prev => [...prev, newTranscript]);
    setSelectedTranscriptUserId('');
    setSelectedTranscriptOrgId('');
    setNewTranscriptName('');
    setNewTranscriptOrg('');
    setNewTranscriptRole('');
    setIsCustomTranscriptOpen(false);
  };

  const handleRemoveTranscript = (id: string) => {
    setTranscripts(prev => prev.filter(t => t.id !== id));
  };

  // Unified Submit Handler supporting Outgoing (DRAFT / SUBMIT_FOR_SIGNATURE / SIGN_AND_ISSUE) and Incoming External (REGISTER_INCOMING)
  const handleExecuteSubmission = async (mode: LetterSubmissionMode) => {
    if (submittingMode) return;

    if (registrationMode === 'INCOMING_EXTERNAL') {
      if (!letterNumber.trim()) {
        const msg = 'لطفاً شماره نامه درج‌شده روی سربرگ سازمان فرستنده را وارد نمایید.';
        setFormError(msg);
        appToast.error(msg);
        setActiveTab('DETAILS_RECIPIENT');
        return;
      }
      if (!externalSenderOrgName.trim()) {
        const msg = 'لطفاً نام سازمان یا مقام فرستنده نامه وارده را وارد نمایید.';
        setFormError(msg);
        appToast.error(msg);
        setActiveTab('DETAILS_RECIPIENT');
        return;
      }
    }

    if (!subject.trim()) {
      const msg = 'لطفاً موضوع رسمی نامه را وارد نمایید.';
      setFormError(msg);
      appToast.error(msg);
      setActiveTab('DETAILS_RECIPIENT');
      return;
    }

    const calculatedTitle = [receiverNameTitle.trim(), receiverJobTitle.trim()].filter(Boolean).join(' - ') || receiverTitle.trim();
    if (!calculatedTitle && !receiverJobTitle.trim() && !receiverNameTitle.trim()) {
      const msg = 'لطفاً مخاطب / گیرنده نامه را از چارت سازمانی انتخاب نمایید.';
      setFormError(msg);
      appToast.error(msg);
      setActiveTab('DETAILS_RECIPIENT');
      return;
    }

    setFormError(null);
    setSubmittingMode(mode);

    const currentSenderOrg = currentUser?.orgId ? SystemAdminService.getOrganization(currentUser.orgId) : undefined;
    const senderUserTitle = currentUser?.jobTitle || currentUser?.jobLevel || 'کارشناس';
    const receiverOrg = receiverOrgId ? organizations.find(o => o.id === receiverOrgId) : undefined;
    const receiverUser = receiverUserId ? allUsers.find(u => u.id === receiverUserId) : undefined;

    const finalReceiverOrgName =
      receiverOrgName.trim() ||
      receiverOrg?.name ||
      (scope === 'INTERNAL' || registrationMode === 'INCOMING_EXTERNAL' ? currentSenderOrg?.name : undefined);

    // Outgoing system-locked letter number
    const finalLetterNumber =
      registrationMode === 'INCOMING_EXTERNAL'
        ? letterNumber.trim()
        : (letterNumber.trim() || generateNextSequentialLetterNumber(existingLetters, scope, currentOrg?.type));

    const shouldAssignOutgoingIndicator = mode === 'SIGN_AND_ISSUE';
    const assignedOutgoingIndicator = shouldAssignOutgoingIndicator
      ? (indicatorNumber.trim() || generateNextIndicatorNumber(existingLetters, 'IND'))
      : (initialLetter?.indicatorNumber || undefined);

    const assignedIncomingIndicator =
      mode === 'REGISTER_INCOMING'
        ? (incomingIndicatorNumber.trim() || generateNextIndicatorNumber(existingLetters, 'IN'))
        : (initialLetter?.incomingIndicatorNumber || undefined);

    const payload: OfficialLetterSavePayload = {
      projectId,
      letterNumber: finalLetterNumber,
      indicatorNumber: assignedOutgoingIndicator,
      incomingIndicatorNumber: assignedIncomingIndicator,
      incomingRegistrationDate: mode === 'REGISTER_INCOMING' ? new Date().toLocaleDateString('fa-IR') : initialLetter?.incomingRegistrationDate,
      registeredAt: (assignedOutgoingIndicator || assignedIncomingIndicator) ? (initialLetter?.registeredAt || Date.now()) : undefined,
      date: date.trim(),
      subject: subject.trim(),
      scope: registrationMode === 'INCOMING_EXTERNAL' ? 'EXTERNAL' : scope,
      letterType,
      priority,
      confidentiality,
      receiverTitle: calculatedTitle || 'مقام محترم گیرنده',
      receiverNameTitle: receiverNameTitle.trim() || undefined,
      receiverJobTitle: receiverJobTitle.trim() || calculatedTitle || undefined,
      receiverOrgId: registrationMode === 'INCOMING_EXTERNAL' ? (currentUser?.orgId || receiverOrgId) : (receiverOrgId || undefined),
      receiverOrgName: finalReceiverOrgName,
      receiverUserId: receiverUserId || undefined,
      receiverUserName: receiverUser ? formatUserDisplayFormal(receiverUser, SystemAdminService.getOrganization(receiverUser.orgId)) : undefined,
      attentionTo: attentionTo.trim() || undefined,
      parentLetterId: parentLetterId || undefined,
      content: sanitizeReportHtml(content),
      fontFamily,
      fontSize,
      senderOrgId: registrationMode === 'INCOMING_EXTERNAL' ? 'EXTERNAL_ORG' : (currentUser?.orgId || 'org-1'),
      senderOrgName: registrationMode === 'INCOMING_EXTERNAL' ? externalSenderOrgName.trim() : (currentSenderOrg?.name || 'سازمان کاربر'),
      senderUserFullName: registrationMode === 'INCOMING_EXTERNAL'
        ? (externalSenderPersonName.trim() || externalSenderOrgName.trim())
        : (currentUser ? currentUser.fullName : 'کاربر سیستم'),
      senderUserJobTitle: registrationMode === 'INCOMING_EXTERNAL' ? 'مقام فرستنده بیرونی' : senderUserTitle,
      hasAttachment: attachments.length > 0,
      attachments,
      transcripts,
      submissionMode: mode,
      targetSignatoryUserId: mode === 'SUBMIT_FOR_SIGNATURE' ? targetSignatoryUserId : undefined,
      attachDigitalSignature: registrationMode === 'INCOMING_EXTERNAL' ? false : attachDigitalSignature,
      sendDirectly: mode === 'SIGN_AND_ISSUE' || mode === 'REGISTER_INCOMING',
      isIncomingExternal: registrationMode === 'INCOMING_EXTERNAL'
    };

    try {
      await Promise.resolve(onSave(payload));
      const successMsg =
        mode === 'REGISTER_INCOMING'
          ? 'نامه وارده در دفتر اندیکاتور ثبت و به کارتابل گیرنده ارجاع شد.'
          : mode === 'DRAFT'
          ? 'پیش‌نویس نامه با موفقیت ذخیره شد.'
          : mode === 'SUBMIT_FOR_SIGNATURE'
          ? 'نامه جهت بررسی و امضا به کارتابل سرپرست / مدیر ارسال شد.'
          : 'نامه رسمی با امضای دیجیتال ثبت اندیکاتور و ارسال گردید.';
      appToast.success(successMsg);
    } catch (err: any) {
      appToast.error(err?.message || 'خطا در ثبت مکاتبه رسمی.');
    } finally {
      setSubmittingMode(null);
    }
  };

  const userSignatureImg = currentUser
    ? (HRService.getUserSignature(currentUser) || currentUser.signature || HRService.generateDefaultSignature(currentUser))
    : undefined;

  const selectedSignatoryManager = allUsers.find(u => u.id === targetSignatoryUserId);

  const priorityLabel =
    priority === 'INSTANT' ? 'آنی' :
    priority === 'VERY_URGENT' ? 'خیلی فوری' :
    priority === 'URGENT' ? 'فوری' : 'عادی';

  const confidentialityLabel =
    confidentiality === 'HIGHLY_CONFIDENTIAL' ? 'به کلی سری' :
    confidentiality === 'CONFIDENTIAL' ? 'محرمانه' : 'عادی';

  const letterTypeLabel =
    letterType === 'TECHNICAL' ? 'نامه فنی و مهندسی' :
    letterType === 'ADMINISTRATIVE' ? 'نامه اداری' :
    letterType === 'FINANCIAL' ? 'نامه مالی و صورت‌وضعیت' :
    letterType === 'CONTRACTUAL' ? 'نامه قراردادی و حقوقی' :
    letterType === 'WORK_PERMIT_REQUEST' ? 'درخواست مجوز کارگاهی' :
    letterType === 'SAFETY' ? 'نامه ایمنی و بهداشت (HSE)' : 'سایر مکاتبات';

  const nextPreviewIndicator = indicatorNumber.trim() || generateNextIndicatorNumber(existingLetters, 'IND');
  const nextIncomingIndicator = incomingIndicatorNumber.trim() || generateNextIndicatorNumber(existingLetters, 'IN');

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          variants={MODAL_OVERLAY_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="exit"
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-[150] flex items-center justify-center p-2 md:p-3 bg-stone-950/75 backdrop-blur-md overflow-hidden"
          dir="rtl"
        >
          <motion.div
            variants={MODAL_CONTENT_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            transition={SPRING_UNIFIED}
            className="bg-[#f7f4ee] rounded-2xl shadow-2xl border border-stone-300 w-full max-w-[1440px] h-[94vh] flex flex-col overflow-hidden"
          >
        
        {/* Top Studio Header */}
        <div className="px-5 py-3 bg-stone-900 text-white border-b border-stone-800 flex flex-wrap justify-between items-center gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/20 border border-amber-400/30 text-amber-400 flex items-center justify-center font-black">
              {registrationMode === 'INCOMING_EXTERNAL' ? <Inbox size={20} /> : <PenTool size={20} />}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-black text-white text-sm md:text-base">
                  {initialLetter?.id
                    ? 'استودیو ویرایش و صدور مکاتبه رسمی'
                    : registrationMode === 'INCOMING_EXTERNAL'
                    ? 'ثبت نامه وارده و اختصاص مهر اندیکاتور دبیرخانه'
                    : 'استودیو تدوین و صدور نامه رسمی (سربرگ زنده A4)'}
                </h2>
                {!initialLetter?.id && (
                  <div className="flex items-center bg-stone-800 p-0.5 rounded-xl border border-stone-700 text-[11px]">
                    <button
                      type="button"
                      onClick={() => handleSwitchRegistrationMode('OUTGOING')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-black transition-all cursor-pointer ${
                        registrationMode === 'OUTGOING'
                          ? 'bg-amber-500 text-stone-950 shadow-xs'
                          : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      <Send size={12} />
                      <span>تدوین نامه صادره / داخلی</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchRegistrationMode('INCOMING_EXTERNAL')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-black transition-all cursor-pointer ${
                        registrationMode === 'INCOMING_EXTERNAL'
                          ? 'bg-emerald-500 text-stone-950 shadow-xs'
                          : 'text-stone-300 hover:text-white'
                      }`}
                    >
                      <Inbox size={12} />
                      <span>ثبت نامه وارده (خارج از سامانه)</span>
                    </button>
                  </div>
                )}
              </div>
              <p className="text-[11px] text-stone-400 font-bold mt-0.5">
                تکمیل سریع مشخصات در ۲ تب سمت راست • امکان تایپ مستقیم موضوع و متن روی کاغذ A4 در سمت چپ
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 bg-stone-800/90 border border-stone-700 px-3 py-1.5 rounded-xl text-[11px]">
              <span className="text-stone-400 font-bold">کاربر ثبت‌کننده:</span>
              <span className="text-amber-400 font-black">{currentUser?.fullName || 'کاربر'}</span>
              <span className="text-stone-500">|</span>
              <span className="text-stone-300 font-bold">{currentOrg?.name || 'سازمان'}</span>
              {registrationMode === 'OUTGOING' && (
                <span className={`px-2 py-0.5 rounded text-[9px] font-black ${
                  canSignDirectly ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                }`}>
                  {canSignDirectly ? 'دارای حق امضای مستقیم' : 'نیازمند امضای مدیر/سرپرست'}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-stone-400 hover:text-white rounded-full hover:bg-stone-800 transition-colors cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Main 2-Column Split Studio */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          
          {/* RIGHT COLUMN: Clean 2-Tab Configuration Panel (5 cols on lg) */}
          <div className="lg:col-span-5 bg-white border-l border-stone-200 flex flex-col overflow-hidden">
            
            {/* 2-Tab Navigation Bar */}
            <div className="grid grid-cols-2 gap-1.5 p-2.5 bg-[#faf8f4] border-b border-[#e5ded0] shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('DETAILS_RECIPIENT')}
                className={`p-2.5 rounded-xl text-right transition-all cursor-pointer border flex items-center justify-between ${
                  activeTab === 'DETAILS_RECIPIENT'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-white text-stone-700 border-stone-200/80 hover:bg-stone-100'
                }`}
              >
                <div>
                  <div className="text-[10px] font-black opacity-75">تب ۱ • اطلاعات پایه</div>
                  <div className="text-xs font-black">مشخصات، گیرنده و موضوع نامه</div>
                </div>
                <UserCheck size={16} className={activeTab === 'DETAILS_RECIPIENT' ? 'text-amber-400' : 'text-stone-400'} />
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('ATTACH_CC')}
                className={`p-2.5 rounded-xl text-right transition-all cursor-pointer border flex items-center justify-between ${
                  activeTab === 'ATTACH_CC'
                    ? 'bg-stone-900 text-white border-stone-900 shadow-sm'
                    : 'bg-white text-stone-700 border-stone-200/80 hover:bg-stone-100'
                }`}
              >
                <div>
                  <div className="text-[10px] font-black opacity-75">تب ۲ • ضمائم و توزیع</div>
                  <div className="text-xs font-black">
                    رونوشت‌ها ({transcripts.length}) و پیوست ({attachments.length})
                  </div>
                </div>
                <Paperclip size={16} className={activeTab === 'ATTACH_CC' ? 'text-amber-400' : 'text-stone-400'} />
              </button>
            </div>

            {/* Tab Content Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
              
              {/* TAB 1: LETTER DETAILS, SMART RECIPIENT, SUBJECT & TEMPLATES */}
              {activeTab === 'DETAILS_RECIPIENT' && (
                <div className="space-y-4 animate-fadeIn">
                  
                  {/* 1. Base Registration & System Numbering Box */}
                  <div className="p-3.5 bg-[#faf8f4] rounded-2xl border border-[#e5ded0] space-y-3">
                    <div className="text-xs font-black text-stone-800 flex items-center justify-between border-b border-stone-200 pb-2">
                      <span>۱. مشخصات ثبت دبیرخانه و طبقه‌بندی</span>
                      {registrationMode === 'OUTGOING' ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                          <Lock size={11} />
                          <span>شماره‌گذاری سیستمی خودکار</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-900 bg-emerald-100 px-2 py-0.5 rounded-md border border-emerald-300">
                          <Stamp size={11} />
                          <span>اندیکاتور وارده: {nextIncomingIndicator}</span>
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-black text-stone-700 block mb-1">پروژه مربوطه:</label>
                        <select
                          value={projectId}
                          onChange={(e) => setProjectId(e.target.value)}
                          className="w-full bg-white border border-stone-300 rounded-xl px-3 py-2 text-xs font-bold text-stone-800 outline-none focus:border-amber-500"
                        >
                          {projects.map(p => (
                            <option key={p.id} value={p.id}>{p.title}</option>
                          ))}
                        </select>
                      </div>

                      {registrationMode === 'OUTGOING' ? (
                        <div>
                          <label className="text-[11px] font-black text-stone-700 block mb-1">دامنه انتشار نامه:</label>
                          <select
                            value={scope}
                            onChange={(e) => {
                              const nextScope = e.target.value as LetterScope;
                              setScope(nextScope);
                              if (!initialLetter?.id) {
                                setLetterNumber(generateNextSequentialLetterNumber(existingLetters, nextScope, currentOrg?.type));
                              }
                              if (nextScope === 'INTERNAL' && currentOrg) {
                                setReceiverOrgId(currentOrg.id);
                                setReceiverOrgName(currentOrg.name);
                              }
                            }}
                            className="w-full bg-white border border-stone-300 rounded-xl px-3 py-2 text-xs font-black text-stone-800 outline-none focus:border-amber-500"
                          >
                            <option value="EXTERNAL">برون‌سازمانی (مشاور / کارفرما / پیمانکار)</option>
                            <option value="INTERNAL">درون‌سازمانی (بین واحدهای همین شرکت)</option>
                          </select>
                        </div>
                      ) : (
                        <div>
                          <label className="text-[11px] font-black text-emerald-900 block mb-1">
                            نام سازمان / شرکت فرستنده بیرونی <span className="text-rose-500">*</span>:
                          </label>
                          <input
                            type="text"
                            value={externalSenderOrgName}
                            onChange={(e) => {
                              setExternalSenderOrgName(e.target.value);
                              if (formError) setFormError(null);
                            }}
                            placeholder="مثلاً: شهرداری منطقه / اداره برق / شرکت..."
                            className="w-full bg-white border border-emerald-400 rounded-xl px-3 py-2 text-xs font-bold text-stone-800 outline-none focus:border-emerald-600"
                          />
                        </div>
                      )}

                      <div>
                        <label className="text-[11px] font-black text-stone-700 block mb-1">
                          {registrationMode === 'INCOMING_EXTERNAL'
                            ? 'شماره نامه فرستنده بیرونی *:'
                            : 'شماره سریال رسمی نامه (قفل دبیرخانه):'}
                        </label>
                        {registrationMode === 'INCOMING_EXTERNAL' ? (
                          <input
                            type="text"
                            value={letterNumber}
                            onChange={(e) => {
                              setLetterNumber(e.target.value);
                              if (formError) setFormError(null);
                            }}
                            placeholder="شماره درج‌شده روی نامه وارده..."
                            className="w-full bg-white border border-emerald-400 rounded-xl px-3 py-2 text-xs font-mono font-black text-stone-800 outline-none dir-ltr text-right"
                          />
                        ) : (
                          <div className="w-full bg-stone-100 border border-stone-300 rounded-xl px-3 py-2 text-xs font-mono font-black text-stone-700 flex items-center justify-between select-none" title="شماره نامه صادره به صورت سریال خودکار توسط دبیرخانه تخصیص می‌یابد">
                            <span className="dir-ltr">{letterNumber}</span>
                            <span className="text-[9.5px] font-sans font-bold text-stone-500 bg-white px-1.5 py-0.5 rounded border border-stone-200">
                              خودکار
                            </span>
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="text-[11px] font-black text-stone-700 block mb-1">تاریخ نامه (شمسی):</label>
                        <ShamsiDatePicker
                          value={date}
                          onChange={setDate}
                          placeholder="1403/03/15"
                          required
                          inputClassName="!bg-white !border-stone-300 !rounded-xl !px-3 !py-2 !text-xs !font-bold !text-stone-800 focus:!border-amber-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div>
                        <label className="text-[10.5px] font-black text-stone-600 block mb-1">نوع مکاتبه:</label>
                        <select
                          value={letterType}
                          onChange={(e) => setLetterType(e.target.value as LetterType)}
                          className="w-full bg-white border border-stone-300 rounded-xl px-2 py-1.5 text-xs font-bold text-stone-800 outline-none"
                        >
                          <option value="TECHNICAL">فنی و مهندسی</option>
                          <option value="ADMINISTRATIVE">اداری و عمومی</option>
                          <option value="FINANCIAL">مالی و صورت‌وضعیت</option>
                          <option value="CONTRACTUAL">قراردادی و حقوقی</option>
                          <option value="WORK_PERMIT_REQUEST">مجوز کارگاهی</option>
                          <option value="SAFETY">ایمنی و HSE</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[10.5px] font-black text-stone-600 block mb-1">فوریت اقدام:</label>
                        <select
                          value={priority}
                          onChange={(e) => setPriority(e.target.value as LetterPriority)}
                          className="w-full bg-white border border-stone-300 rounded-xl px-2 py-1.5 text-xs font-bold text-stone-800 outline-none"
                        >
                          <option value="NORMAL">عادی</option>
                          <option value="URGENT">فوری</option>
                          <option value="VERY_URGENT">خیلی فوری</option>
                          <option value="INSTANT">آنی</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[10.5px] font-black text-stone-600 block mb-1">محرمانگی:</label>
                        <select
                          value={confidentiality}
                          onChange={(e) => setConfidentiality(e.target.value as LetterConfidentiality)}
                          className="w-full bg-white border border-stone-300 rounded-xl px-2 py-1.5 text-xs font-bold text-stone-800 outline-none"
                        >
                          <option value="NORMAL">عادی</option>
                          <option value="CONFIDENTIAL">محرمانه</option>
                          <option value="HIGHLY_CONFIDENTIAL">به کلی سری</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* 2. Smart Recipient Selector (Without 3 redundant manual text boxes!) */}
                  <div className="p-3.5 bg-amber-50/50 rounded-2xl border border-amber-200/80 space-y-3">
                    <div className="flex items-center justify-between border-b border-amber-200/70 pb-2">
                      <div className="flex items-center gap-1.5 text-xs font-black text-amber-950">
                        <UserCheck size={16} className="text-amber-600" />
                        <span>
                          {registrationMode === 'INCOMING_EXTERNAL'
                            ? '۲. انتخاب گیرنده و مسئول اقدام در سازمان شما'
                            : '۲. انتخاب هوشمند گیرنده از چارت سازمانی پروژه'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsCustomRecipientEditOpen(!isCustomRecipientEditOpen)}
                        className="text-[10px] font-black text-amber-800 hover:text-amber-950 bg-amber-100 hover:bg-amber-200 px-2.5 py-0.5 rounded-full transition-colors flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 size={11} />
                        <span>{isCustomRecipientEditOpen ? 'بستن ویرایش دستی' : 'ویرایش سفارشی عنوان'}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5">
                      {registrationMode === 'OUTGOING' && scope === 'EXTERNAL' && (
                        <div>
                          <label className="text-[11px] font-black text-stone-700 block mb-1">
                            سازمان / شرکت مقصد:
                          </label>
                          <select
                            value={receiverOrgId}
                            onChange={(e) => {
                              const orgId = e.target.value;
                              setReceiverOrgId(orgId);
                              const orgObj = organizations.find(o => o.id === orgId);
                              if (orgObj) {
                                setReceiverOrgName(orgObj.name);
                                const targetManagers = getOrganizationSignatoryManagers(orgId, allUsers);
                                if (targetManagers.length > 0) {
                                  handleSelectRecipientUser(targetManagers[0].id);
                                }
                              }
                            }}
                            className="w-full bg-white border border-amber-300 rounded-xl px-3 py-2 text-xs font-bold text-stone-800 outline-none focus:border-amber-500"
                          >
                            <option value="">-- انتخاب سازمان مقصد از ارکان پروژه --</option>
                            {organizations
                              .filter(o => o.id !== currentUser?.orgId)
                              .map(org => {
                                const typeFa = org.type === 'EMPLOYER' ? 'کارفرما' : org.type === 'CONSULTANT' ? 'مشاور / دستگاه نظارت' : 'پیمانکار';
                                return (
                                  <option key={org.id} value={org.id}>
                                    🏢 {org.name} ({typeFa})
                                  </option>
                                );
                              })}
                          </select>
                        </div>
                      )}

                      <div>
                        <label className="text-[11px] font-black text-stone-700 block mb-1">
                          فرد / مقام مخاطب از چارت پرسنلی:
                        </label>
                        <select
                          value={receiverUserId}
                          onChange={(e) => handleSelectRecipientUser(e.target.value)}
                          className="w-full bg-white border border-amber-300 rounded-xl px-3 py-2 text-xs font-bold text-stone-800 outline-none focus:border-amber-500"
                        >
                          <option value="">-- انتخاب مخاطب از لیست پرسنل --</option>
                          {candidateRecipientUsers.map(u => {
                            const uOrg = organizations.find(o => o.id === u.orgId);
                            return (
                              <option key={u.id} value={u.id}>
                                {formatUserDisplayFormal(u, uOrg)}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      {/* Smart Selected Recipient Summary Card */}
                      {(receiverJobTitle || receiverNameTitle || receiverOrgName) && !isCustomRecipientEditOpen && (
                        <div className="p-2.5 rounded-xl bg-white border border-amber-200/90 flex items-center justify-between gap-2 text-xs">
                          <div className="space-y-0.5 truncate">
                            <div className="font-black text-stone-900 truncate">
                              {receiverJobTitle || receiverTitle}
                            </div>
                            <div className="text-[11px] font-bold text-stone-600 truncate">
                              {receiverNameTitle} {receiverOrgName ? `• ${receiverOrgName}` : ''}
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md shrink-0">
                            <Check size={11} />
                            <span>درج روی سربرگ</span>
                          </span>
                        </div>
                      )}

                      {/* Optional Custom Override Fields (Only shown when user clicks "ویرایش سفارشی عنوان") */}
                      {isCustomRecipientEditOpen && (
                        <div className="grid grid-cols-1 gap-2 pt-2 border-t border-amber-200/60 animate-fadeIn">
                          <div>
                            <label className="text-[10.5px] font-black text-stone-700 block mb-1">
                              عنوان سفارشی شرکت / سازمان گیرنده روی سربرگ:
                            </label>
                            <input
                              type="text"
                              value={receiverOrgName}
                              onChange={(e) => setReceiverOrgName(e.target.value)}
                              placeholder="مثال: شرکت مهندسین مشاور طرح و نظارت"
                              className="w-full bg-white border border-stone-300 rounded-xl px-3 py-1.5 text-xs font-bold text-stone-800 outline-none"
                            />
                          </div>
                          <div>
                            <label className="text-[10.5px] font-black text-stone-700 block mb-1">
                              عنوان سفارشی سمت شغلی گیرنده:
                            </label>
                            <input
                              type="text"
                              value={receiverJobTitle}
                              onChange={(e) => setReceiverJobTitle(e.target.value)}
                              placeholder="مثال: مدیر محترم پروژه / سرپرست محترم دستگاه نظارت"
                              className="w-full bg-white border border-stone-300 rounded-xl px-3 py-1.5 text-xs font-bold text-stone-800 outline-none"
                            />
                          </div>
                          <div>
                            <label className="text-[10.5px] font-black text-stone-700 block mb-1">
                              خطاب محترمانه و نام مخاطب:
                            </label>
                            <input
                              type="text"
                              value={receiverNameTitle}
                              onChange={(e) => setReceiverNameTitle(e.target.value)}
                              placeholder="مثال: جناب آقای مهندس رضایی"
                              className="w-full bg-white border border-stone-300 rounded-xl px-3 py-1.5 text-xs font-bold text-stone-800 outline-none"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 3. Subject, Reference Letter (عطف/پیرو) & Ready Templates */}
                  <div className="p-3.5 bg-[#faf8f4] rounded-2xl border border-[#e5ded0] space-y-3">
                    <div className="text-xs font-black text-stone-800 border-b border-stone-200 pb-1.5">
                      ۳. موضوع رسمی، عطف/پیرو و قالب‌های آماده مکاتبه
                    </div>

                    <div>
                      <label className="text-[11px] font-black text-stone-700 block mb-1">
                        موضوع رسمی نامه <span className="text-rose-500">*</span>:
                      </label>
                      <input
                        type="text"
                        value={subject}
                        onChange={(e) => {
                          setSubject(e.target.value);
                          if (formError) setFormError(null);
                        }}
                        placeholder="موضوع صریح نامه را وارد کنید (یا روی کاغذ A4 تایپ نمایید)..."
                        className="w-full bg-white border border-stone-300 rounded-xl px-3 py-2 text-xs font-black text-stone-900 outline-none focus:border-amber-500"
                      />
                    </div>

                    <div className="space-y-2 pt-1 border-t border-stone-200/70">
                      <label className="text-[11px] font-black text-stone-700 block">
                        اتصال به نامه قبلی (عطف / پیرو):
                      </label>
                      <select
                        value={parentLetterId}
                        onChange={(e) => {
                          const pid = e.target.value;
                          setParentLetterId(pid);
                          const pLet = existingLetters.find(l => l.id === pid);
                          if (pLet) {
                            setAttentionTo(`نامه شماره ${pLet.letterNumber} مورخ ${pLet.date}`);
                          } else {
                            setAttentionTo('');
                          }
                        }}
                        className="w-full bg-white border border-stone-300 rounded-xl px-3 py-2 text-xs font-bold text-stone-800 outline-none"
                      >
                        <option value="">-- بدون نامه مرجع (مکاتبه مستقل جدید) --</option>
                        {existingLetters
                          .filter(l => String(l.projectId) === String(projectId) && l.id !== initialLetter?.id)
                          .slice(0, 40)
                          .map(l => (
                            <option key={l.id} value={l.id}>
                              [{l.letterNumber} - {l.date}] {l.subject}
                            </option>
                          ))}
                      </select>

                      {parentLetterId && (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={attentionTo}
                            onChange={(e) => setAttentionTo(e.target.value)}
                            placeholder="متن عطف / پیرو روی سربرگ"
                            className="flex-1 bg-white border border-stone-300 rounded-xl px-3 py-1.5 text-xs font-bold text-stone-800 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const pLet = existingLetters.find(l => l.id === parentLetterId);
                              if (pLet) handleInsertParentRefText(pLet);
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-amber-100 text-amber-900 border border-amber-300 text-[10.5px] font-black hover:bg-amber-200 transition-colors shrink-0 cursor-pointer"
                          >
                            + درج بازگشت در متن
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Quick Correspondence Templates */}
                    <div className="pt-2 border-t border-stone-200/70 space-y-1.5">
                      <div className="text-[11px] font-black text-amber-900 flex items-center gap-1">
                        <Sparkles size={13} className="text-amber-600" />
                        <span>درج سریع متن و موضوع از قالب‌های استاندارد اداری/فنی:</span>
                      </div>
                      <div className="grid grid-cols-1 gap-1.5 max-h-[145px] overflow-y-auto pr-0.5">
                        {LETTER_TEMPLATES.map(tpl => (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => handleApplyTemplate(tpl)}
                            className="text-right px-3 py-2 rounded-xl bg-white hover:bg-amber-50 border border-stone-200 hover:border-amber-300 transition-all flex items-center justify-between gap-2 group cursor-pointer"
                          >
                            <span className="text-[11px] font-black text-stone-800 group-hover:text-amber-950 truncate">
                              {tpl.title}
                            </span>
                            <span className="text-[9.5px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded shrink-0">
                              درج قالب
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* RBAC Signatory Routing Box (when currentUser is an Expert creating an EXTERNAL outgoing letter) */}
                  {registrationMode === 'OUTGOING' && !canSignDirectly && scope === 'EXTERNAL' && (
                    <div className="p-3.5 bg-indigo-50/70 rounded-2xl border border-indigo-200 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-black text-indigo-950">
                        <Shield size={15} className="text-indigo-600 shrink-0" />
                        <span>انتخاب مقام امضاکننده در سازمان شما ({currentOrg?.name}):</span>
                      </div>
                      <select
                        value={targetSignatoryUserId}
                        onChange={(e) => setTargetSignatoryUserId(e.target.value)}
                        className="w-full bg-white border border-indigo-300 rounded-xl px-3 py-2 text-xs font-bold text-stone-800 outline-none focus:border-indigo-500"
                      >
                        {orgSignatoryManagers.map(mgr => (
                          <option key={mgr.id} value={mgr.id}>
                            ✒️ {formatUserDisplayFormal(mgr, currentOrg)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                </div>
              )}

              {/* TAB 2: SYSTEMIC TRANSCRIPTS (CC) & FILE ATTACHMENTS */}
              {activeTab === 'ATTACH_CC' && (
                <div className="space-y-4 animate-fadeIn">
                  
                  {/* Systemic Transcripts (رونوشت‌های سیستمی متصل به کارتابل بدون باکس‌های تکراری) */}
                  <div className="p-4 bg-[#faf8f4] rounded-2xl border border-[#e5ded0] space-y-3">
                    <div className="flex items-center justify-between border-b border-stone-200 pb-2">
                      <span className="text-xs font-black text-stone-800 flex items-center gap-1.5">
                        <Users size={15} className="text-amber-600" />
                        <span>رونوشت‌های رسمی نامه (ارسال خودکار به کارتابل)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsCustomTranscriptOpen(!isCustomTranscriptOpen)}
                        className="text-[10px] font-black text-amber-800 bg-amber-100 hover:bg-amber-200 px-2.5 py-0.5 rounded-full transition-colors cursor-pointer"
                      >
                        {isCustomTranscriptOpen ? 'انتخاب از چارت پروژه' : '+ گیرنده خارج از چارت'}
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {!isCustomTranscriptOpen ? (
                        <div>
                          <label className="text-[11px] font-black text-stone-700 block mb-1">
                            انتخاب گیرنده رونوشت از چارت سازمانی پروژه:
                          </label>
                          <select
                            value={selectedTranscriptUserId}
                            onChange={(e) => handleSelectTranscriptUser(e.target.value)}
                            className="w-full bg-white border border-amber-300 rounded-xl px-3 py-2 text-xs font-bold text-stone-800 outline-none"
                          >
                            <option value="">-- انتخاب فرد / سمت از چارت سازمانی پروژه --</option>
                            {organizations.map(org => {
                              const members = allUsers.filter(u => u.orgId === org.id && u.isActive !== false);
                              if (members.length === 0) return null;
                              return (
                                <optgroup key={org.id} label={`🏢 ${org.name}`}>
                                  {members.map(m => (
                                    <option key={m.id} value={m.id}>
                                      {formatUserDisplayFormal(m, org)}
                                    </option>
                                  ))}
                                </optgroup>
                              );
                            })}
                          </select>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 animate-fadeIn">
                          <input
                            type="text"
                            value={newTranscriptName}
                            onChange={(e) => setNewTranscriptName(e.target.value)}
                            placeholder="نام یا عنوان گیرنده رونوشت *"
                            className="bg-white border border-stone-300 rounded-xl px-3 py-2 text-xs font-bold text-stone-800 outline-none"
                          />
                          <input
                            type="text"
                            value={newTranscriptOrg}
                            onChange={(e) => setNewTranscriptOrg(e.target.value)}
                            placeholder="نام سازمان / واحد"
                            className="bg-white border border-stone-300 rounded-xl px-3 py-2 text-xs font-bold text-stone-800 outline-none"
                          />
                        </div>
                      )}

                      <div>
                        <label className="text-[11px] font-black text-stone-700 block mb-1">
                          علت / شرح رونوشت:
                        </label>
                        <select
                          value={newTranscriptNote}
                          onChange={(e) => setNewTranscriptNote(e.target.value)}
                          className="w-full bg-white border border-stone-300 rounded-xl px-3 py-2 text-xs font-bold text-stone-800 outline-none"
                        >
                          {TRANSCRIPT_NOTE_PRESETS.map((n, i) => (
                            <option key={i} value={n}>{n}</option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={handleAddTranscript}
                        disabled={!newTranscriptName.trim()}
                        className="w-full py-2 rounded-xl bg-amber-600 text-white text-xs font-black hover:bg-amber-700 disabled:opacity-40 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Plus size={15} />
                        <span>افزودن به لیست رونوشت‌های نامه</span>
                      </button>
                    </div>

                    {transcripts.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-stone-200 max-h-[180px] overflow-y-auto">
                        {transcripts.map((t) => (
                          <div key={t.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-stone-200 text-[11px]">
                            <div className="truncate">
                              <span className="font-black text-stone-800">{t.recipientName}</span>
                              {t.roleOrJobTitle && <span className="text-stone-600"> ({t.roleOrJobTitle})</span>}
                              {t.orgName && <span className="text-amber-800 font-bold"> • {t.orgName}</span>}
                              {t.note && <span className="text-stone-500"> — {t.note}</span>}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveTranscript(t.id)}
                              className="p-1 text-rose-500 hover:bg-rose-50 rounded-lg shrink-0 cursor-pointer"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* File Attachments (پیوست‌های نامه) */}
                  <div className="p-4 bg-stone-50 rounded-2xl border border-stone-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-stone-800 flex items-center gap-1.5">
                        <Paperclip size={15} className="text-amber-600" />
                        <span>فایل‌ها و مدارک پیوست نامه</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-xl bg-stone-900 text-white text-[11px] font-black hover:bg-stone-800 flex items-center gap-1 cursor-pointer"
                      >
                        <Plus size={13} />
                        <span>انتخاب فایل پیوست</span>
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                    </div>

                    {attachments.length === 0 ? (
                      <div className="text-center py-5 text-[11px] font-bold text-stone-400 border border-dashed border-stone-300 rounded-xl">
                        فایلی پیوست نشده است (در سربرگ A4 «پیوست: ندارد» درج می‌شود)
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-[180px] overflow-y-auto">
                        {attachments.map(att => (
                          <div key={att.id} className="flex items-center justify-between p-2.5 rounded-xl bg-white border border-stone-200 text-xs">
                            <div className="flex items-center gap-2 truncate">
                              <Paperclip size={13} className="text-amber-600 shrink-0" />
                              <span className="font-bold text-stone-800 truncate">{att.name}</span>
                              <span className="text-[10px] text-stone-400 font-mono shrink-0">({att.size})</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveAttachment(att.id)}
                              className="p-1 text-rose-500 hover:bg-rose-50 rounded-lg shrink-0 cursor-pointer"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                </div>
              )}

            </div>
          </div>

          {/* LEFT COLUMN: Live Interactive A4 Letterhead Studio (7 cols on lg) */}
          <div className="lg:col-span-7 bg-stone-200/80 flex flex-col overflow-hidden">
            
            {/* Rich-Text Formatting & Typography Toolbar */}
            <div className="px-4 py-2.5 bg-white border-b border-stone-300 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={fontFamily}
                  onChange={(e) => setFontFamily(e.target.value)}
                  className="bg-[#faf8f4] border border-stone-300 rounded-lg px-2 py-1 text-xs font-bold text-stone-800 outline-none"
                  title="انتخاب قلم نامه"
                >
                  {FONT_FAMILIES.map(f => (
                    <option key={f.id} value={f.id}>{f.label}</option>
                  ))}
                </select>

                <select
                  value={fontSize}
                  onChange={(e) => setFontSize(e.target.value)}
                  className="bg-[#faf8f4] border border-stone-300 rounded-lg px-2 py-1 text-xs font-bold text-stone-800 outline-none"
                  title="اندازه قلم"
                >
                  {FONT_SIZES.map(s => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>

                <div className="h-4 w-px bg-stone-300 mx-1" />

                <button type="button" onClick={() => execCmd('bold')} className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-700" title="ضخیم (Bold)">
                  <Bold size={15} />
                </button>
                <button type="button" onClick={() => execCmd('italic')} className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-700" title="مورب (Italic)">
                  <Italic size={15} />
                </button>
                <button type="button" onClick={() => execCmd('underline')} className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-700" title="زیرخط (Underline)">
                  <Underline size={15} />
                </button>

                <div className="h-4 w-px bg-stone-300 mx-1" />

                <button type="button" onClick={() => execCmd('justifyRight')} className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-700" title="راست‌چین">
                  <AlignRight size={15} />
                </button>
                <button type="button" onClick={() => execCmd('justifyCenter')} className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-700" title="وسط‌چین">
                  <AlignCenter size={15} />
                </button>
                <button type="button" onClick={() => execCmd('justifyFull')} className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-700" title="تراز دوطرفه (Justify)">
                  <AlignJustify size={15} />
                </button>

                <div className="h-4 w-px bg-stone-300 mx-1" />

                <button
                  type="button"
                  onClick={() => setIsTableModalOpen(true)}
                  className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-amber-100 text-stone-700 hover:text-amber-900 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <TableIcon size={14} />
                  <span>درج جدول در متن</span>
                </button>
              </div>

              {registrationMode === 'OUTGOING' && (
                <label className="flex items-center gap-1.5 cursor-pointer select-none bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                  <input
                    type="checkbox"
                    checked={attachDigitalSignature}
                    onChange={(e) => setAttachDigitalSignature(e.target.checked)}
                    className="w-3.5 h-3.5 rounded text-amber-600 accent-amber-600"
                  />
                  <span className="text-[11px] font-black text-amber-900">درج امضای دیجیتال روی سربرگ</span>
                </label>
              )}
            </div>

            {/* Scrollable Live A4 Sheet Canvas */}
            <div className="flex-1 overflow-y-auto p-4 md:p-6 custom-scrollbar">
              <div className="bg-white rounded-lg shadow-2xl border-2 border-slate-900 p-5 md:p-7 max-w-[195mm] mx-auto min-h-[265mm] flex flex-col justify-between text-slate-900 text-right leading-relaxed">
                
                <div>
                  {/* 1. System Top Banner */}
                  <div className="flex items-center justify-between bg-slate-900 text-white px-3 py-1.5 rounded-t-md text-[10px] font-black mb-3">
                    <span>سامانه جامع مدیریت و کنترل پروژه‌های عمرانی (همیار پروژه)</span>
                    <span>سربرگ رسمی مکاتبات و دبیرخانه فنی و اداری (A4)</span>
                  </div>

                  {/* 2. Official 3-Part Letterhead Box */}
                  <div className="flex flex-col sm:flex-row justify-between items-center border-[1.5px] border-slate-900 rounded-lg p-3.5 mb-3 bg-slate-50/90 gap-3">
                    {/* Right: Sender Organization */}
                    <div className="text-right flex-[1.2] w-full sm:w-auto">
                      <div className="text-base font-black text-slate-900">
                        {registrationMode === 'INCOMING_EXTERNAL'
                          ? (externalSenderOrgName || 'سازمان / مقام فرستنده نامه وارده')
                          : (currentOrg?.name || 'سازمان صادرکننده')}
                      </div>
                      <div className="text-[11px] font-bold text-slate-600 mt-0.5">
                        {registrationMode === 'INCOMING_EXTERNAL'
                          ? `مکاتبه وارده برون‌سازمانی (${letterTypeLabel})`
                          : `${scope === 'INTERNAL' ? 'مکاتبات درون‌سازمانی' : 'مکاتبات رسمی برون‌سازمانی'} (${letterTypeLabel})`}
                      </div>
                    </div>

                    {/* Center: Besm-e-Taala */}
                    <div className="text-center flex-1">
                      <div className="text-sm font-black text-slate-900">بسمه تعالی</div>
                    </div>

                    {/* Left: Official Number, Date & Indicator Box */}
                    <div className="text-right sm:border-r border-slate-300 sm:pr-3 text-[11px] flex-1 w-full sm:w-auto space-y-1">
                      <div className="flex justify-between sm:justify-start gap-1.5">
                        <span className="font-bold text-slate-500">شماره نامه:</span>
                        <span className="font-black text-slate-900 font-mono dir-ltr">{letterNumber || '---'}</span>
                      </div>
                      <div className="flex justify-between sm:justify-start gap-1.5">
                        <span className="font-bold text-slate-500">تاریخ:</span>
                        <span className="font-black text-slate-900 font-mono">{date || '---'}</span>
                      </div>
                      {registrationMode === 'OUTGOING' ? (
                        <div className="flex justify-between sm:justify-start gap-1.5">
                          <span className="font-bold text-slate-500">شماره اندیکاتور:</span>
                          <span className="font-black text-amber-800 font-mono dir-ltr">
                            {indicatorNumber || `${nextPreviewIndicator} (هنگام ثبت)`}
                          </span>
                        </div>
                      ) : (
                        <div className="flex justify-between sm:justify-start gap-1.5">
                          <span className="font-bold text-slate-500">اندیکاتور وارده:</span>
                          <span className="font-black text-emerald-800 font-mono dir-ltr">
                            {nextIncomingIndicator}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between sm:justify-start gap-1.5">
                        <span className="font-bold text-slate-500">پیوست:</span>
                        <span className="font-black text-slate-900">
                          {attachments.length > 0 ? `دارد (${attachments.length} فایل)` : 'ندارد'}
                        </span>
                      </div>
                      <div className="flex justify-between sm:justify-start gap-1.5">
                        <span className="font-bold text-slate-500">اولویت / طبقه:</span>
                        <span className="font-black text-slate-900">{priorityLabel} / {confidentialityLabel}</span>
                      </div>
                    </div>
                  </div>

                  {/* Graphical Secretariat Registration Stamp for Incoming Letters */}
                  {registrationMode === 'INCOMING_EXTERNAL' && (
                    <div className="mb-3 p-2.5 rounded-lg border-2 border-dashed border-emerald-700 bg-emerald-50/70 flex flex-wrap items-center justify-between gap-2 text-emerald-950 text-[11px]">
                      <div className="flex items-center gap-1.5 font-black">
                        <Stamp size={15} className="text-emerald-700" />
                        <span>مهر ثبت دبیرخانه مقصد ({currentOrg?.name || 'سازمان دریافت‌کننده'})</span>
                      </div>
                      <div className="flex items-center gap-4 font-bold">
                        <span>شماره ثبت وارده: <strong className="font-mono dir-ltr text-emerald-800">{nextIncomingIndicator}</strong></span>
                        <span>تاریخ ثبت ورود: <strong className="font-mono">{new Date().toLocaleDateString('fa-IR')}</strong></span>
                      </div>
                    </div>
                  )}

                  {/* 3. Clean Project Identification Bar (Free of WBS/MDR/SLA clutter) */}
                  <div className="bg-slate-50 border border-slate-300 rounded-md p-2.5 text-[11px] mb-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <strong className="text-slate-500">پروژه:</strong>{' '}
                      <span className="font-extrabold text-slate-900">{activeProject?.title || 'پروژه عمرانی'}</span>
                    </div>
                    <div>
                      <strong className="text-slate-500">کارفرما:</strong>{' '}
                      <span className="font-extrabold text-slate-900">{activeProject?.employerName || (activeProject as any)?.employer || 'کارفرما'}</span>
                    </div>
                    <div>
                      <strong className="text-slate-500">پیمانکار/مشاور:</strong>{' '}
                      <span className="font-extrabold text-slate-900">{activeProject?.contractorName || (activeProject as any)?.contractor || 'پیمانکار'}</span>
                    </div>
                  </div>

                  {/* 4. Live Recipient & Directly Editable Subject on A4 Paper */}
                  <div className="mb-4 pb-3 border-b-[1.5px] border-slate-900 space-y-1">
                    {receiverOrgName && (
                      <div className="font-black text-sm text-slate-900">
                        {receiverOrgName}
                      </div>
                    )}
                    <div
                      onClick={() => setActiveTab('DETAILS_RECIPIENT')}
                      className="font-black text-[13.5px] text-slate-900 cursor-pointer hover:text-amber-700 transition-colors"
                      title="کلیک جهت انتخاب گیرنده"
                    >
                      {receiverJobTitle || receiverTitle || 'گیرنده: [مخاطب را از چارت سازمانی در ستون راست انتخاب نمایید]'}
                    </div>
                    {receiverNameTitle && (
                      <div className="font-black text-[13px] text-slate-800">
                        {receiverNameTitle}
                      </div>
                    )}
                    <div className="flex items-center gap-1.5 pt-1">
                      <span className="font-black text-[13.5px] text-slate-900 shrink-0">موضوع:</span>
                      <input
                        type="text"
                        value={subject}
                        onChange={(e) => {
                          setSubject(e.target.value);
                          if (formError) setFormError(null);
                        }}
                        placeholder="[موضوع رسمی نامه را اینجا یا در ستون راست تایپ نمایید...]"
                        className="w-full font-black text-[13.5px] text-slate-900 bg-transparent border-b border-transparent hover:border-amber-400 focus:border-amber-600 focus:bg-amber-50/30 outline-none px-1 py-0.5 rounded transition-colors"
                      />
                    </div>
                    {attentionTo && (
                      <div className="font-bold text-[11.5px] text-slate-600">
                        (عطف به / پیرو: {attentionTo})
                      </div>
                    )}
                  </div>

                  {/* 5. Direct Interactive Editable Letter Body on A4 Sheet */}
                  <div className="relative">
                    <div className="text-[10px] font-bold text-amber-700 bg-amber-50/90 border border-amber-200 px-2.5 py-1 rounded-md mb-2 flex items-center justify-between">
                      <span>✍️ متن نامه را مستقیماً روی کاغذ A4 زیر تایپ و ویرایش نمایید:</span>
                      <span>قلم فعال: {fontFamily} ({fontSize})</span>
                    </div>
                    <div
                      ref={editorRef}
                      contentEditable
                      suppressContentEditableWarning
                      onInput={handleEditorInput}
                      className="min-h-[240px] p-3 rounded-lg border border-dashed border-slate-300 focus:border-amber-500 focus:bg-amber-50/10 outline-none text-slate-900 leading-[2.1] text-justify"
                      style={{
                        fontFamily: `${fontFamily}, Tahoma, sans-serif`,
                        fontSize
                      }}
                    />
                  </div>

                  {/* 6. Live Digital Signature Block on A4 Sheet */}
                  <div className="mt-8 pt-4 flex justify-end">
                    <div className="min-w-[230px] text-center p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                      {registrationMode === 'INCOMING_EXTERNAL' ? (
                        <>
                          <div className="text-xs font-black text-slate-900">مقام صادرکننده نامه وارده</div>
                          <div className="text-[11px] font-bold text-slate-700 mt-0.5">
                            {externalSenderPersonName || externalSenderOrgName || 'سازمان فرستنده بیرونی'}
                          </div>
                          <div className="my-2 py-1.5 px-3 rounded-lg bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-800">
                            ثبت‌شده در دبیرخانه وارده توسط {currentUser?.fullName}
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono">تاریخ نامه: {date}</div>
                        </>
                      ) : !canSignDirectly && scope === 'EXTERNAL' ? (
                        <>
                          <div className="text-xs font-black text-slate-900">
                            {selectedSignatoryManager?.jobTitle || 'سرپرست کارگاه / مدیر پروژه'}
                          </div>
                          <div className="text-[11px] font-bold text-slate-700 mt-0.5">
                            {selectedSignatoryManager?.fullName || 'مقام مجاز امضاکننده'}
                          </div>
                          <div className="text-[10px] text-slate-500">{currentOrg?.name}</div>
                          <div className="my-2 py-2 px-3 rounded-lg bg-amber-50 border border-dashed border-amber-300 text-[10px] font-bold text-amber-800">
                            محل درج امضای دیجیتال مدیر پس از بررسی و تایید
                          </div>
                          <div className="text-[9.5px] text-slate-500">
                            تنظیم‌کننده پیش‌نویس: {currentUser?.fullName} ({currentUser?.jobTitle || 'کارشناس'})
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-xs font-black text-slate-900">
                            {currentUser?.jobTitle || currentUser?.jobLevel || 'مدیر پروژه / سرپرست کارگاه'}
                          </div>
                          <div className="text-[11px] font-bold text-slate-700 mt-0.5">
                            {currentUser?.fullName || 'صادرکننده'}
                          </div>
                          <div className="text-[10px] text-slate-500">{currentOrg?.name}</div>
                          <div className="h-[54px] flex items-center justify-center my-1.5">
                            {attachDigitalSignature && userSignatureImg ? (
                              <img
                                src={userSignatureImg}
                                alt="امضای دیجیتال"
                                className="max-h-[48px] max-w-[140px] object-contain"
                              />
                            ) : (
                              <span className="text-[10px] text-slate-400 border-b border-dotted border-slate-400 px-4 py-1">
                                محل امضا و مهر رسمی
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono">تاریخ: {date}</div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* 7. Live Transcripts (رونوشت‌ها) on A4 Paper */}
                  {transcripts.length > 0 && (
                    <div className="mt-5 pt-2.5 border-t border-dashed border-slate-400 text-[11px] text-slate-700">
                      <div className="font-black text-slate-900 mb-1">رونوشت:</div>
                      <ul className="pr-4 space-y-0.5 list-disc">
                        {transcripts.map(t => (
                          <li key={t.id}>
                            <strong className="font-black text-slate-900">{t.recipientName}</strong>
                            {t.roleOrJobTitle && <span> - {t.roleOrJobTitle}</span>}
                            {t.orgName && <span> ({t.orgName})</span>}
                            {t.note && <span> — {t.note}</span>}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* 8. Live Attachments Footer on A4 Paper */}
                  {attachments.length > 0 && (
                    <div className="mt-3 text-[11px] text-slate-600 flex flex-wrap items-center gap-1.5">
                      <span className="font-black text-slate-900">فایل‌های پیوست:</span>
                      {attachments.map(a => (
                        <span key={a.id} className="inline-flex items-center gap-1 bg-slate-100 border border-slate-300 rounded px-2 py-0.5 text-[10px] text-slate-700">
                          <Paperclip size={10} />
                          <span>{a.name}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* 9. A4 Page Footer */}
                <div className="mt-6 pt-2 border-t border-slate-200 text-[9px] text-slate-400 flex justify-between items-center">
                  <span>صادرشده در دبیرخانه الکترونیک سامانه مدیریت پروژه‌های عمرانی</span>
                  <span>قالب استاندارد سربرگ A4</span>
                </div>

              </div>
            </div>
          </div>

        </div>

        {/* Bottom RBAC-Governed Secretariat Action Bar */}
        <div className="px-5 py-3.5 bg-white border-t border-stone-300 flex flex-col sm:flex-row justify-between items-center gap-3 shrink-0">
          {formError ? (
            <div className="flex items-center gap-2 text-xs font-black text-rose-700 bg-rose-50 border border-rose-200 px-3.5 py-2 rounded-xl">
              <AlertCircle size={16} className="shrink-0" />
              <span>{formError}</span>
            </div>
          ) : (
            <div className="text-[11px] font-bold text-stone-500 flex items-center gap-2">
              <Shield size={15} className="text-amber-600 shrink-0" />
              <span>
                {registrationMode === 'INCOMING_EXTERNAL'
                  ? 'با ثبت نامه وارده، مهر اندیکاتور وارده روی سربرگ درج شده و نامه در کارتابل گیرنده قرار می‌گیرد.'
                  : !canSignDirectly && scope === 'EXTERNAL'
                  ? 'حالت کارشناس: نامه برون‌سازمانی ابتدا جهت بررسی و امضا به کارتابل سرپرست کارگاه / مدیر پروژه ارسال می‌شود.'
                  : 'با امضا و ارسال رسمی، شماره ثبت اندیکاتور به‌صورت خودکار تخصیص یافته و نامه در دفتر اندیکاتور قفل می‌شود.'}
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={!!submittingMode}
            >
              انصراف
            </Button>

            {registrationMode === 'INCOMING_EXTERNAL' ? (
              <Button
                type="button"
                variant="primary"
                isLoading={submittingMode === 'REGISTER_INCOMING'}
                loadingText="در حال ثبت اندیکاتور..."
                disabled={!!submittingMode}
                leftIcon={<Stamp size={16} />}
                onClick={() => handleExecuteSubmission('REGISTER_INCOMING')}
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                ثبت در دفتر اندیکاتور وارده و ارجاع به کارتابل گیرنده
              </Button>
            ) : (
              <>
                {/* Action 1: Save as Draft (No Indicator Number yet) */}
                <Button
                  type="button"
                  variant="outline"
                  isLoading={submittingMode === 'DRAFT'}
                  loadingText="در حال ذخیره..."
                  disabled={!!submittingMode}
                  leftIcon={<Save size={15} />}
                  onClick={() => handleExecuteSubmission('DRAFT')}
                >
                  ذخیره پیش‌نویس (بدون ثبت اندیکاتور)
                </Button>

                {/* Action 2: RBAC-aware Formal Submission */}
                {!canSignDirectly && scope === 'EXTERNAL' ? (
                  <Button
                    type="button"
                    variant="primary"
                    isLoading={submittingMode === 'SUBMIT_FOR_SIGNATURE'}
                    loadingText="در حال ارسال..."
                    disabled={!!submittingMode}
                    leftIcon={<Send size={15} />}
                    onClick={() => handleExecuteSubmission('SUBMIT_FOR_SIGNATURE')}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white"
                  >
                    ثبت و ارسال به سرپرست کارگاه / مدیر پروژه جهت امضا
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="primary"
                    isLoading={submittingMode === 'SIGN_AND_ISSUE'}
                    loadingText="در حال امضا و صدور..."
                    disabled={!!submittingMode}
                    leftIcon={<Check size={16} />}
                    onClick={() => handleExecuteSubmission('SIGN_AND_ISSUE')}
                  >
                    امضای دیجیتال، ثبت در دفتر اندیکاتور و ارسال رسمی
                  </Button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Table Generator Sub-Modal */}
        <AnimatePresence>
          {isTableModalOpen && (
            <motion.div
              variants={MODAL_OVERLAY_VARIANTS}
              initial="hidden"
              animate="visible"
              exit="exit"
              transition={{ duration: 0.14 }}
              className="fixed inset-0 z-[170] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
            >
              <motion.div
                variants={MODAL_CONTENT_VARIANTS}
                initial="hidden"
                animate="visible"
                exit="exit"
                transition={SPRING_UNIFIED}
                className="bg-white rounded-2xl p-5 w-full max-w-xs shadow-2xl border border-stone-200 space-y-4"
              >
                <div className="flex justify-between items-center border-b border-stone-100 pb-2">
                  <h4 className="font-black text-stone-800 text-xs flex items-center gap-1.5">
                    <TableIcon size={15} className="text-amber-600" />
                    درج جدول در متن نامه
                  </h4>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setIsTableModalOpen(false)}
                    aria-label="بستن"
                  >
                    <X size={16} />
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-stone-600 block mb-1">تعداد سطرها:</label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={tableRows}
                      onChange={(e) => setTableRows(Number(e.target.value) || 3)}
                      className="w-full border border-stone-300 rounded-lg px-3 py-1.5 text-xs font-bold text-center"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-stone-600 block mb-1">تعداد ستون‌ها:</label>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={tableCols}
                      onChange={(e) => setTableCols(Number(e.target.value) || 3)}
                      className="w-full border border-stone-300 rounded-lg px-3 py-1.5 text-xs font-bold text-center"
                    />
                  </div>
                </div>
                <div className="flex gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    fullWidth
                    onClick={() => setIsTableModalOpen(false)}
                  >
                    انصراف
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    fullWidth
                    onClick={handleInsertTable}
                  >
                    درج جدول
                  </Button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
