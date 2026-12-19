import React from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { cn } from './utils';

/**
 * Unified application-wide spring physics configuration (Linear + Raycast precision).
 * Shared with root <MotionConfig reducedMotion="user" transition={SPRING_UNIFIED}>.
 */
export const SPRING_UNIFIED = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 32,
};

export const SPRING_SNAPPY = SPRING_UNIFIED;

export const EASE_SHADCN: [number, number, number, number] = [0.16, 1, 0.3, 1];

export const BUTTON_TAP_EFFECT = { scale: 0.97 };

export const MODAL_OVERLAY_VARIANTS = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.16, ease: 'easeOut' as const } },
  exit: { opacity: 0, transition: { duration: 0.13, ease: 'easeIn' as const } },
};

export const MODAL_CONTENT_VARIANTS = {
  hidden: { opacity: 0, scale: 0.98, y: 6 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: SPRING_UNIFIED,
  },
  exit: {
    opacity: 0,
    scale: 0.98,
    y: 6,
    transition: { duration: 0.13, ease: 'easeIn' as const },
  },
};

export const FORM_ENTRANCE_VARIANTS = {
  hidden: { opacity: 0, scale: 0.98, y: 6 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: SPRING_UNIFIED,
  },
  exit: {
    opacity: 0,
    scale: 0.98,
    y: -4,
    transition: { duration: 0.12, ease: 'easeIn' as const },
  },
};

export const TAB_CONTENT_VARIANTS = {
  hidden: { opacity: 0, scale: 0.98, y: 6 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: SPRING_UNIFIED,
  },
  exit: {
    opacity: 0,
    scale: 0.99,
    y: -4,
    transition: { duration: 0.12, ease: 'easeIn' as const },
  },
};

interface MotionModalProps {
  isOpen: boolean;
  onClose?: () => void;
  children: React.ReactNode;
  className?: string;
  overlayClassName?: string;
  maxWidthClass?: string;
  dir?: 'rtl' | 'ltr';
}

export const MotionModal: React.FC<MotionModalProps> = ({
  isOpen,
  onClose,
  children,
  className = '',
  overlayClassName = 'z-[120]',
  maxWidthClass = 'max-w-md',
  dir = 'rtl',
}) => {
  const modalNode = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          role="dialog"
          aria-modal="true"
          data-modal="true"
          dir={dir}
          variants={MODAL_OVERLAY_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="exit"
          onClick={onClose}
          className={cn(
            'fixed inset-0 flex items-center justify-center p-4 bg-black/45 dark:bg-black/65 backdrop-blur-[2px]',
            overlayClassName
          )}
        >
          <motion.div
            variants={MODAL_CONTENT_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'relative w-full rounded-xl bg-card border border-border shadow-lg text-card-foreground',
              maxWidthClass,
              className
            )}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') {
    return null;
  }

  return createPortal(modalNode, document.body);
};

interface MotionFormContainerProps {
  children: React.ReactNode;
  className?: string;
  onSubmit?: React.FormEventHandler<HTMLFormElement>;
  noValidate?: boolean;
  dir?: 'rtl' | 'ltr';
}

export const MotionFormContainer: React.FC<MotionFormContainerProps> = ({
  children,
  className,
  onSubmit,
  noValidate = true,
  dir = 'rtl',
}) => {
  if (onSubmit) {
    return (
      <motion.form
        dir={dir}
        noValidate={noValidate}
        onSubmit={onSubmit}
        variants={FORM_ENTRANCE_VARIANTS}
        initial="hidden"
        animate="visible"
        exit="exit"
        className={cn('space-y-4', className)}
      >
        {children}
      </motion.form>
    );
  }

  return (
    <motion.div
      dir={dir}
      variants={FORM_ENTRANCE_VARIANTS}
      initial="hidden"
      animate="visible"
      exit="exit"
      className={cn('space-y-4', className)}
    >
      {children}
    </motion.div>
  );
};

interface MotionTabPanelProps {
  tabKey: string;
  children: React.ReactNode;
  className?: string;
}

export const MotionTabPanel: React.FC<MotionTabPanelProps> = ({
  tabKey,
  children,
  className = '',
}) => {
  return (
    <motion.div
      key={tabKey}
      variants={TAB_CONTENT_VARIANTS}
      initial="hidden"
      animate="visible"
      className={className}
    >
      {children}
    </motion.div>
  );
};
