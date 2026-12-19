import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle } from 'lucide-react';
import { cn } from './utils';
import { SPRING_UNIFIED } from './MotionPrimitives';

/* ============================================================================
   EFFERD RADIX-NOVA MONOCHROME FORM CONTROL TOKENS
   ============================================================================ */
export const CONTROL_BASE_CLASS =
  'w-full rounded-lg border border-input bg-background text-xs sm:text-[13px] font-normal text-foreground placeholder:text-muted-foreground transition-[border-color,box-shadow,background-color] duration-150 focus:outline-none focus-visible:outline-none focus:border-ring focus:ring-2 focus:ring-ring/30 focus-visible:ring-2 focus-visible:ring-ring/30 disabled:opacity-50 disabled:cursor-not-allowed';

export const CONTROL_ERROR_CLASS =
  'border-destructive focus:border-destructive focus:ring-destructive/25';

/* ============================================================================
   LABEL
   ============================================================================ */
export interface LabelProps extends React.LabelHTMLAttributes<HTMLLabelElement> {
  required?: boolean;
}

export const Label = React.forwardRef<HTMLLabelElement, LabelProps>(
  ({ className, children, required, ...props }, ref) => (
    <label
      ref={ref}
      className={cn(
        'block text-xs font-medium text-foreground leading-snug select-none',
        className
      )}
      {...props}
    >
      {children}
      {required && (
        <span className="text-destructive mr-1 font-semibold" aria-hidden="true">
          *
        </span>
      )}
    </label>
  )
);
Label.displayName = 'Label';

/* ============================================================================
   INPUT
   ============================================================================ */
export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
  startIcon?: React.ReactNode;
  endIcon?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, hasError, startIcon, endIcon, ...props }, ref) => {
    if (startIcon || endIcon) {
      return (
        <div className="relative flex items-center">
          {startIcon && (
            <span className="pointer-events-none absolute right-3 text-muted-foreground flex items-center">
              {startIcon}
            </span>
          )}
          <input
            ref={ref}
            aria-invalid={hasError || undefined}
            className={cn(
              CONTROL_BASE_CLASS,
              'h-9 px-3 py-1.5',
              startIcon && 'pr-9',
              endIcon && 'pl-9',
              hasError && CONTROL_ERROR_CLASS,
              className
            )}
            {...props}
          />
          {endIcon && (
            <span className="absolute left-2.5 text-muted-foreground flex items-center">
              {endIcon}
            </span>
          )}
        </div>
      );
    }

    return (
      <input
        ref={ref}
        aria-invalid={hasError || undefined}
        className={cn(
          CONTROL_BASE_CLASS,
          'h-9 px-3 py-1.5',
          hasError && CONTROL_ERROR_CLASS,
          className
        )}
        {...props}
      />
    );
  }
);
Input.displayName = 'Input';

/* ============================================================================
   SELECT
   ============================================================================ */
export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, hasError, children, ...props }, ref) => (
    <select
      ref={ref}
      aria-invalid={hasError || undefined}
      className={cn(
        CONTROL_BASE_CLASS,
        'h-9 px-3 py-1.5 cursor-pointer',
        hasError && CONTROL_ERROR_CLASS,
        className
      )}
      {...props}
    >
      {children}
    </select>
  )
);
Select.displayName = 'Select';

/* ============================================================================
   TEXTAREA
   ============================================================================ */
export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, hasError, rows = 3, ...props }, ref) => (
    <textarea
      ref={ref}
      rows={rows}
      aria-invalid={hasError || undefined}
      className={cn(
        CONTROL_BASE_CLASS,
        'min-h-[84px] px-3 py-2 leading-relaxed resize-y',
        hasError && CONTROL_ERROR_CLASS,
        className
      )}
      {...props}
    />
  )
);
Textarea.displayName = 'Textarea';

/* ============================================================================
   FORM FIELD WRAPPER
   ============================================================================ */
export interface FormFieldProps {
  label?: React.ReactNode;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}

export const FormField: React.FC<FormFieldProps> = ({
  label,
  htmlFor,
  required,
  hint,
  error,
  className,
  children,
}) => {
  return (
    <div className={cn('space-y-1.5', className)}>
      {label && (
        <Label htmlFor={htmlFor} required={required}>
          {label}
        </Label>
      )}
      {children}
      <AnimatePresence mode="wait" initial={false}>
        {error ? (
          <motion.p
            key="error"
            role="alert"
            initial={{ opacity: 0, y: -3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -3 }}
            transition={SPRING_UNIFIED}
            className="flex items-center gap-1.5 text-[11px] font-medium text-destructive pt-0.5 leading-snug"
          >
            <AlertCircle size={13} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </motion.p>
        ) : hint ? (
          <motion.p
            key="hint"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="text-[11px] text-muted-foreground leading-snug"
          >
            {hint}
          </motion.p>
        ) : null}
      </AnimatePresence>
    </div>
  );
};

/* ============================================================================
   EFFERD RADIX-NOVA FLAT CARD SYSTEM
   ============================================================================ */
export const Card = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'rounded-xl bg-card border border-border text-card-foreground',
        className
      )}
      {...props}
    />
  )
);
Card.displayName = 'Card';

export const CardHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('flex flex-col space-y-1 p-4', className)}
      {...props}
    />
  )
);
CardHeader.displayName = 'CardHeader';

export const CardTitle = React.forwardRef<HTMLHeadingElement, React.HTMLAttributes<HTMLHeadingElement>>(
  ({ className, ...props }, ref) => (
    <h3
      ref={ref}
      className={cn('text-sm font-medium tracking-tight text-card-foreground', className)}
      {...props}
    />
  )
);
CardTitle.displayName = 'CardTitle';

export const CardDescription = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLParagraphElement>>(
  ({ className, ...props }, ref) => (
    <p
      ref={ref}
      className={cn('text-xs text-muted-foreground leading-relaxed', className)}
      {...props}
    />
  )
);
CardDescription.displayName = 'CardDescription';

export const CardContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('px-4 pb-4', className)} {...props} />
  )
);
CardContent.displayName = 'CardContent';

export const CardFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'flex items-center justify-between gap-2 px-4 py-3 border-t border-border bg-muted/40 rounded-b-xl',
        className
      )}
      {...props}
    />
  )
);
CardFooter.displayName = 'CardFooter';
