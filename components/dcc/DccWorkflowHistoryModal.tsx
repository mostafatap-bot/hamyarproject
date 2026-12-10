import React from 'react';
import { X, ScrollText, ArrowLeftCircle } from 'lucide-react';
import { DccDocument } from '../../types/dcc';
import { WorkflowEvent } from '../../types';
import { WorkflowService } from '../../services/workflowService';
import { WorkflowHistoryParticipants } from '../../src/components/common/WorkflowIdentityBadges';

interface DccWorkflowHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  document: DccDocument | null;
}

export const DccWorkflowHistoryModal: React.FC<DccWorkflowHistoryModalProps> = ({
  isOpen,
  onClose,
  document: doc
}) => {
  if (!isOpen || !doc) return null;

  const rawItem = doc.rawItem || doc;
  const history: WorkflowEvent[] = (rawItem.workflowHistory && rawItem.workflowHistory.length > 0)
    ? rawItem.workflowHistory
    : (doc.workflowHistory && doc.workflowHistory.length > 0)
      ? doc.workflowHistory
      : (rawItem.history && Array.isArray(rawItem.history))
        ? rawItem.history
        : [
            {
              id: 'initial_event',
              action: 'CREATE',
              actorUserId: 'author',
              actorName: doc.authorName || 'کارشناس صادرکننده',
              timestamp: Date.now(),
              comment: 'ثبت و بایگانی سند در سامانه'
            } as WorkflowEvent
          ];

  return (
    <div className="fixed inset-0 bg-stone-950/60 backdrop-blur-xs z-[1200] flex items-center justify-center p-4" dir="rtl">
      <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl max-h-[82vh] flex flex-col text-stone-700 dark:text-slate-200 border border-stone-200 dark:border-slate-800">
        <div className="p-5 border-b border-stone-200 dark:border-slate-800 flex justify-between items-center bg-stone-50 dark:bg-slate-800/80">
          <div className="min-w-0">
            <h3 className="font-black text-stone-900 dark:text-white flex items-center gap-2 text-sm md:text-base">
              <ScrollText size={19} className="text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="truncate">تاریخچه گردش کار: {doc.title}</span>
            </h3>
            <p className="text-[11px] font-mono text-stone-500 dark:text-slate-400 mt-0.5">
              {doc.documentNumber} · {doc.revision || 'Rev 00'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 hover:bg-stone-200 dark:hover:bg-slate-700 rounded-xl transition-colors text-stone-500 dark:text-slate-400 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4 text-right" dir="rtl">
          {!history || history.length === 0 ? (
            <div className="text-center text-stone-400 dark:text-slate-500 py-8 text-sm font-bold">
              هیچ سابقه‌ای ثبت نشده است.
            </div>
          ) : (
            [...history]
              .sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0))
              .map((event, idx) => (
                <div key={event.id || idx} className="flex gap-3.5 relative">
                  <div className="flex flex-col items-center">
                    <div
                      className={`w-3 h-3 rounded-full z-10 mt-1 ${
                        event.action === 'APPROVE' ||
                        String(event.action) === 'APPROVE_INTERNAL' ||
                        event.action === 'FINAL_APPROVE'
                          ? 'bg-emerald-500'
                          : event.action === 'REJECT' ||
                            event.action === 'RETURN_TO_CONTRACTOR' ||
                            event.action === 'RETURN_TO_CONSULTANT'
                          ? 'bg-rose-500'
                          : 'bg-amber-500'
                      }`}
                    />
                    {idx < history.length - 1 && (
                      <div className="w-0.5 flex-1 bg-stone-200 dark:bg-slate-700 my-1" />
                    )}
                  </div>
                  <div className="flex-1 pb-5 text-right" dir="rtl">
                    <div className="flex justify-between items-start gap-2 mb-1.5">
                      <span className="font-black text-stone-900 dark:text-white text-xs">
                        {WorkflowService.getActionLabel(event.action, undefined, event.actorUserId)}
                      </span>
                      <span className="text-[10px] text-stone-400 dark:text-slate-500 font-bold tabular-nums dir-ltr shrink-0">
                        {event.timestamp
                          ? new Date(event.timestamp).toLocaleString('fa-IR')
                          : (event as any).date || '---'}
                      </span>
                    </div>
                    <WorkflowHistoryParticipants event={event} />
                    {event.comment && event.action !== 'EDIT' && (
                      <div className="text-[11px] text-stone-600 dark:text-slate-300 bg-stone-50 dark:bg-slate-800/70 p-2.5 rounded-xl border border-stone-200 dark:border-slate-700">
                        <span className="block">«{event.comment}»</span>
                      </div>
                    )}
                    {event.comment && event.action === 'EDIT' && (
                      <div className="text-[10px] text-stone-600 dark:text-slate-300 bg-stone-50 dark:bg-slate-800/70 p-2.5 rounded-xl border border-stone-200 dark:border-slate-700">
                        <div className="space-y-1 text-right" dir="rtl">
                          <span className="font-black text-stone-900 dark:text-white block text-[10px] mb-1">
                            اقلام تغییر یافته:
                          </span>
                          {event.comment.split(' | ').map((changeStr: string, cIdx: number) => {
                            const parts = changeStr.split(': ');
                            if (parts.length === 2) {
                              return (
                                <div
                                  key={cIdx}
                                  className="bg-white dark:bg-slate-900 p-2 rounded-lg border border-stone-200 dark:border-slate-700 flex items-start gap-1 font-bold"
                                >
                                  <span className="text-stone-500 dark:text-slate-400 font-black shrink-0">
                                    {parts[0]}:
                                  </span>
                                  <span className="text-stone-800 dark:text-slate-200">{parts[1]}</span>
                                </div>
                              );
                            }
                            return (
                              <div
                                key={cIdx}
                                className="bg-white dark:bg-slate-900 p-2 rounded-lg border border-stone-200 dark:border-slate-700 text-stone-800 dark:text-slate-200 font-bold"
                              >
                                {changeStr}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {(event.fromStatus || event.toStatus) && (
                      <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300">
                          {WorkflowService.getStatusLabel(event.fromStatus)}
                        </span>
                        <ArrowLeftCircle size={11} className="text-stone-400" />
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-200">
                          {WorkflowService.getStatusLabel(event.toStatus)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ))
          )}
        </div>
      </div>
    </div>
  );
};
