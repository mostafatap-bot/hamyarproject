import React, { useState } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { MotionModal } from './ui/MotionPrimitives';
import { Button } from './ui/Button';
import { appToast } from './ui/AppToaster';

interface DeleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: string;
  children?: React.ReactNode;
  confirmLabel?: string;
}

const DeleteModal: React.FC<DeleteModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  children,
  confirmLabel = 'تایید و حذف',
}) => {
  const [isDeleting, setIsDeleting] = useState(false);

  const handleConfirm = async () => {
    if (isDeleting) return;
    setIsDeleting(true);
    try {
      await Promise.resolve(onConfirm());
      appToast.success('عملیات حذف انجام شد', title);
    } catch (err: any) {
      appToast.error('خطا در انجام عملیات حذف', err?.message || 'لطفاً مجدداً تلاش کنید.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <MotionModal
      isOpen={isOpen}
      onClose={isDeleting ? undefined : onClose}
      overlayClassName="z-[120]"
      maxWidthClass="max-w-md"
      className="p-6"
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 rounded-xl border border-rose-200/80 dark:border-rose-900/60 flex items-center justify-center shrink-0">
            <AlertTriangle size={20} strokeWidth={2} />
          </div>
          <h3 className="text-sm sm:text-base font-semibold text-zinc-900 dark:text-zinc-50 text-right">
            {title}
          </h3>
        </div>
        <Button
          variant="ghost"
          size="icon"
          disabled={isDeleting}
          onClick={onClose}
          className="h-8 w-8 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
          aria-label="بستن"
        >
          <X size={16} />
        </Button>
      </div>
      <p className="text-xs sm:text-[13px] text-zinc-600 dark:text-zinc-400 leading-relaxed text-right">
        {description}
      </p>
      {children && <div className="mt-4 text-right">{children}</div>}
      <div className="flex items-center gap-2.5 mt-6">
        <Button
          variant="outline"
          disabled={isDeleting}
          onClick={onClose}
          className="flex-1"
        >
          انصراف
        </Button>
        <Button
          variant="destructive"
          isLoading={isDeleting}
          loadingText="در حال حذف..."
          leftIcon={<Trash2 size={14} />}
          onClick={handleConfirm}
          className="flex-1"
        >
          {confirmLabel}
        </Button>
      </div>
    </MotionModal>
  );
};

export default DeleteModal;
