import React from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { cn } from './utils';
import { BUTTON_TAP_EFFECT, SPRING_UNIFIED } from './MotionPrimitives';

export type ButtonVariant = 'primary' | 'outline' | 'ghost' | 'destructive';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm';

export interface ButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  loadingText?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
  children?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-primary-foreground border border-primary hover:opacity-90',
  outline:
    'bg-background text-foreground border border-border hover:bg-muted',
  ghost:
    'bg-transparent text-muted-foreground border border-transparent hover:bg-muted hover:text-foreground',
  destructive:
    'bg-destructive text-destructive-foreground border border-destructive hover:opacity-90',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-xs gap-1.5 rounded-lg',
  md: 'h-8 px-3.5 text-xs gap-2 rounded-lg',
  lg: 'h-10 px-4 text-xs sm:text-[13px] gap-2 rounded-lg',
  icon: 'h-8 w-8 p-0 rounded-lg justify-center',
  'icon-sm': 'h-7 w-7 p-0 rounded-lg justify-center',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      isLoading = false,
      loadingText,
      leftIcon,
      rightIcon,
      fullWidth = false,
      disabled,
      className,
      type = 'button',
      children,
      ...rest
    },
    ref
  ) => {
    const isDisabled = Boolean(disabled || isLoading);
    const isIconOnly = size === 'icon' || size === 'icon-sm';

    return (
      <motion.button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={isLoading || undefined}
        whileTap={isDisabled ? undefined : BUTTON_TAP_EFFECT}
        transition={SPRING_UNIFIED}
        className={cn(
          'inline-flex items-center justify-center font-medium whitespace-nowrap select-none cursor-pointer transition-[background-color,border-color,color,opacity,box-shadow] duration-150',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-1 focus-visible:ring-offset-background',
          'disabled:opacity-50 disabled:pointer-events-none disabled:cursor-not-allowed',
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          fullWidth && 'w-full',
          className
        )}
        {...rest}
      >
        {isLoading ? (
          <>
            <Loader2
              size={size === 'sm' || size === 'icon-sm' ? 13 : 14}
              strokeWidth={1.75}
              className="animate-spin transform-gpu shrink-0"
              aria-hidden="true"
            />
            {!isIconOnly && (
              <span>{loadingText || children || 'در حال پردازش...'}</span>
            )}
          </>
        ) : (
          <>
            {leftIcon && <span className="inline-flex shrink-0">{leftIcon}</span>}
            {children}
            {rightIcon && <span className="inline-flex shrink-0">{rightIcon}</span>}
          </>
        )}
      </motion.button>
    );
  }
);

Button.displayName = 'Button';
export default Button;
