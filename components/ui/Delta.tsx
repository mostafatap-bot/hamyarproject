import React from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { cn } from './utils';

export interface DeltaProps extends React.HTMLAttributes<HTMLSpanElement> {
  value: string;
  direction?: 'up' | 'down' | 'neutral';
  tone?: 'positive' | 'negative' | 'neutral';
  variant?: 'default' | 'badge';
  showIcon?: boolean;
}

export const Delta: React.FC<DeltaProps> = ({
  value,
  direction = 'up',
  tone,
  variant = 'default',
  showIcon = true,
  className,
  ...props
}) => {
  const resolvedTone =
    tone ?? (direction === 'up' ? 'positive' : direction === 'down' ? 'negative' : 'neutral');

  const Icon = direction === 'down' ? TrendingDown : TrendingUp;

  const toneClasses =
    variant === 'badge'
      ? resolvedTone === 'positive'
        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20'
        : resolvedTone === 'negative'
          ? 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20'
          : 'bg-muted text-muted-foreground border-border'
      : resolvedTone === 'positive'
        ? 'text-emerald-600 dark:text-emerald-400'
        : resolvedTone === 'negative'
          ? 'text-rose-600 dark:text-rose-400'
          : 'text-muted-foreground';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 text-xs font-medium tabular-nums whitespace-nowrap',
        variant === 'badge' && 'rounded-md border px-1.5 py-0.5 text-[11px]',
        toneClasses,
        className
      )}
      {...props}
    >
      {showIcon && direction !== 'neutral' && (
        <Icon className="size-3 shrink-0" strokeWidth={2} aria-hidden="true" />
      )}
      <span>{value}</span>
    </span>
  );
};

export default Delta;
