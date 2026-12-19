import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  Eye,
  FileText,
  Send,
  XCircle,
} from 'lucide-react';
import { ContractChangeRequest, Project } from '../../types';

interface MyContractRequestsPanelProps {
  mySubmittedContracts: Project[];
  myChangeRequests: ContractChangeRequest[];
  getContractTypeLabel: (type?: string) => string;
  onEditRejectedOrPendingContract: (p: Project) => void;
  onOpenContract360: (p: Project) => void;
  projectsById: Map<string, Project>;
}

type StatusFilter = 'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED';

export const MyContractRequestsPanel: React.FC<MyContractRequestsPanelProps> = ({
  mySubmittedContracts,
  myChangeRequests,
  getContractTypeLabel,
  onEditRejectedOrPendingContract,
  onOpenContract360,
  projectsById,
}) => {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [expandedReqId, setExpandedReqId] = useState<string | null>(null);

  const pendingOrRejectedContracts = useMemo(
    () =>
      mySubmittedContracts.filter(
        (p) => p.approvalStatus === 'PENDING_APPROVAL' || p.approvalStatus === 'REJECTED'
      ),
    [mySubmittedContracts]
  );

  const filteredRequests = useMemo(() => {
    if (statusFilter === 'ALL') return myChangeRequests;
    return myChangeRequests.filter((r) => r.status === statusFilter);
  }, [myChangeRequests, statusFilter]);

  const counts = useMemo(
    () => ({
      all: myChangeRequests.length,
      pending: myChangeRequests.filter((r) => r.status === 'PENDING').length,
      approved: myChangeRequests.filter((r) => r.status === 'APPROVED').length,
      rejected: myChangeRequests.filter((r) => r.status === 'REJECTED').length,
    }),
    [myChangeRequests]
  );

  return (
    <div className="space-y-4 text-right" dir="rtl">
      {/* 1. Pending / Rejected New Contracts Submitted by Current User */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-stone-900 dark:text-white">
              قراردادهای ثبت‌شده در انتظار تأیید یا نیازمند اصلاح
            </h3>
            <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 mt-0.5">
              وضعیت ابلاغ قراردادهای جدیدی که ثبت کرده‌اید و در صورت برگشت، امکان اصلاح و ارسال مجدد آن‌ها.
            </p>
          </div>
          <span className="text-xs font-mono font-black text-stone-500 dark:text-slate-400 tabular-nums">
            {pendingOrRejectedContracts.length.toLocaleString('fa-IR')} مورد
          </span>
        </div>

        {pendingOrRejectedContracts.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs font-bold text-stone-400 dark:text-slate-500">
            هیچ قرارداد جدید در انتظار تأیید یا برگشت‌خورده‌ای به نام شما ثبت نشده است.
          </div>
        ) : (
          <div className="divide-y divide-stone-100 dark:divide-slate-800">
            {pendingOrRejectedContracts.map((proj) => {
              const isRejected = proj.approvalStatus === 'REJECTED';
              return (
                <div
                  key={proj.id}
                  className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap text-[11px] font-bold">
                      <span className="font-mono font-black text-amber-700 dark:text-amber-400">
                        {proj.contractNumber || `PRJ-${proj.id}`}
                      </span>
                      <span className="text-stone-300 dark:text-slate-600">·</span>
                      <span className="text-stone-500 dark:text-slate-400">
                        {getContractTypeLabel(proj.contractType)}
                      </span>
                      <span className="text-stone-300 dark:text-slate-600">·</span>
                      <span
                        className={`font-black ${
                          isRejected
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {isRejected ? 'برگشت‌خورده جهت اصلاح' : 'در انتظار تأیید نهایی مدیر کل'}
                      </span>
                    </div>
                    <div className="text-sm font-black text-stone-900 dark:text-white">{proj.title}</div>
                    {isRejected && proj.rejectionReason && (
                      <div className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-start gap-1.5 pt-0.5">
                        <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                        <span>علت برگشت مدیر کل: {proj.rejectionReason}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenContract360(proj)}
                      className="px-3 py-1.5 rounded-lg border border-stone-200 dark:border-slate-700 text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 text-xs font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Eye size={13} />
                      <span>نمای ۳۶۰ درجه</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditRejectedOrPendingContract(proj)}
                      className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Edit3 size={13} />
                      <span>{isRejected ? 'اصلاح و ارسال مجدد' : 'ویرایش پیش از تأیید'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. Change / Archive / Restore Requests History */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-stone-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-stone-900 dark:text-white">
              پیگیری درخواست‌های ویرایش و بایگانی ارسال‌شده
            </h3>
            <p className="text-[11px] font-bold text-stone-500 dark:text-slate-400 mt-0.5">
              وضعیت بررسی مدیر کل سیستم، یادداشت تصمیم و جزئیات فیلدهای پیشنهادی شما.
            </p>
          </div>

          <div className="flex bg-stone-100 dark:bg-slate-800 p-0.5 rounded-xl border border-stone-200/70 dark:border-slate-700/80">
            {(
              [
                { id: 'ALL', label: `همه (${counts.all.toLocaleString('fa-IR')})` },
                { id: 'PENDING', label: `در انتظار (${counts.pending.toLocaleString('fa-IR')})` },
                { id: 'APPROVED', label: `تأییدشده (${counts.approved.toLocaleString('fa-IR')})` },
                { id: 'REJECTED', label: `ردشده (${counts.rejected.toLocaleString('fa-IR')})` },
              ] as { id: StatusFilter; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                  statusFilter === opt.id
                    ? 'bg-white dark:bg-slate-900 text-stone-900 dark:text-white shadow-xs'
                    : 'text-stone-500 dark:text-slate-400 hover:text-stone-800 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {filteredRequests.length === 0 ? (
          <div className="px-5 py-10 text-center space-y-2">
            <Send size={22} className="mx-auto text-stone-300 dark:text-slate-600" />
            <p className="text-xs font-bold text-stone-400 dark:text-slate-500">
              درخواستی در این وضعیت ثبت نشده است.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-stone-100 dark:divide-slate-800">
            {filteredRequests.map((req) => {
              const isExpanded = expandedReqId === req.id;
              const liveProj = projectsById.get(req.projectId);
              const reqTypeLabel =
                req.requestType === 'EDIT'
                  ? 'درخواست ویرایش قرارداد'
                  : req.requestType === 'ARCHIVE'
                    ? 'درخواست بایگانی قرارداد'
                    : 'درخواست بازگردانی از بایگانی';

              return (
                <div key={req.id} className="px-5 py-4 space-y-2.5">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap text-[11px] font-bold">
                        <span className="font-mono font-black text-amber-700 dark:text-amber-400">
                          {req.contractNumber}
                        </span>
                        <span className="text-stone-300 dark:text-slate-600">·</span>
                        <span className="text-stone-600 dark:text-slate-300">{reqTypeLabel}</span>
                        <span className="text-stone-300 dark:text-slate-600">·</span>
                        <span className="font-mono text-stone-400 tabular-nums">{req.requestedShamsiDate}</span>
                      </div>
                      <div className="text-sm font-black text-stone-900 dark:text-white">{req.projectTitle}</div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-xs font-black flex items-center gap-1 ${
                          req.status === 'APPROVED'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : req.status === 'REJECTED'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {req.status === 'APPROVED' ? (
                          <CheckCircle2 size={14} />
                        ) : req.status === 'REJECTED' ? (
                          <XCircle size={14} />
                        ) : (
                          <Clock size={14} />
                        )}
                        <span>
                          {req.status === 'APPROVED'
                            ? 'تأیید و اعمال شد'
                            : req.status === 'REJECTED'
                              ? 'رد شد'
                              : 'در انتظار بررسی مدیر کل'}
                        </span>
                      </span>

                      {liveProj && (
                        <button
                          type="button"
                          onClick={() => onOpenContract360(liveProj)}
                          className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-slate-700 text-[11px] font-black text-stone-700 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                        >
                          مشاهده قرارداد
                        </button>
                      )}

                      {req.diffs && req.diffs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedReqId(isExpanded ? null : req.id)}
                          className="px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-slate-800 hover:bg-stone-200 dark:hover:bg-slate-700 text-[11px] font-black text-stone-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer whitespace-nowrap tabular-nums"
                        >
                          <span>{req.diffs.length.toLocaleString('fa-IR')} تغییر</span>
                          {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="text-xs font-bold text-stone-600 dark:text-slate-300">
                    علت درخواست شما: {req.reason || '—'}
                  </div>

                  {req.reviewedByName && (
                    <div
                      className={`text-xs font-bold flex flex-wrap items-center gap-x-3 gap-y-1 ${
                        req.status === 'REJECTED'
                          ? 'text-rose-700 dark:text-rose-300'
                          : 'text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      <span>بررسی‌شده توسط: {req.reviewedByName}</span>
                      {req.reviewedShamsiDate && (
                        <span className="font-mono tabular-nums">({req.reviewedShamsiDate})</span>
                      )}
                      {req.reviewNote && <span>· یادداشت مدیر کل: {req.reviewNote}</span>}
                    </div>
                  )}

                  {isExpanded && req.diffs && req.diffs.length > 0 && (
                    <div className="pt-2 border-t border-stone-100 dark:border-slate-800">
                      <table className="w-full text-right text-[11px] border-collapse">
                        <thead>
                          <tr className="text-stone-400 dark:text-slate-500 border-b border-stone-100 dark:border-slate-800">
                            <th className="py-1.5 font-black">بخش</th>
                            <th className="py-1.5 font-black">فیلد</th>
                            <th className="py-1.5 font-black">مقدار قبلی</th>
                            <th className="py-1.5 font-black">مقدار پیشنهادی</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-slate-800">
                          {req.diffs.map((d) => (
                            <tr key={d.id}>
                              <td className="py-1.5 font-bold text-stone-500 dark:text-slate-400">{d.sectionLabel}</td>
                              <td className="py-1.5 font-black text-stone-800 dark:text-slate-200">{d.fieldLabel}</td>
                              <td className="py-1.5 text-rose-600 dark:text-rose-400 line-through">{d.oldValue}</td>
                              <td className="py-1.5 font-bold text-emerald-700 dark:text-emerald-400">{d.newValue}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
