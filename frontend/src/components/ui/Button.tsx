import React from 'react';
import { cn } from '../../lib/utils';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const base =
  'relative inline-flex select-none items-center justify-center whitespace-nowrap rounded-[10px] font-medium ' +
  'transition-[transform,background-color,border-color,color,box-shadow,filter] duration-150 ease-out ' +
  'active:scale-[0.97] motion-reduce:active:scale-100 disabled:pointer-events-none disabled:opacity-50';

const variants = {
  primary:
    'bg-[color:var(--accent)] text-[color:var(--on-accent)] border border-[color:color-mix(in_srgb,var(--accent)_78%,#000)] ' +
    'shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_1px_2px_rgba(0,0,0,0.18)] hover:brightness-[1.08]',
  secondary:
    'bg-[color:var(--surface-med)] text-[color:var(--text)] border border-[color:var(--border)] ' +
    'shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] hover:bg-[color:var(--surface-high)]',
  ghost: 'bg-transparent text-[color:var(--muted)] hover:bg-[color:var(--surface-med)] hover:text-[color:var(--text)]',
  danger: 'bg-rose-500/10 text-[color:var(--danger-text)] border border-rose-500/20 hover:bg-rose-500/18',
};

const sizes = {
  sm: 'h-8 gap-1.5 px-3 text-[13px] [&_svg]:h-3.5 [&_svg]:w-3.5',
  md: 'h-10 gap-2 px-4 text-sm [&_svg]:h-4 [&_svg]:w-4',
  lg: 'h-11 gap-2 px-5 text-[15px] [&_svg]:h-4 [&_svg]:w-4',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', isLoading, leftIcon, rightIcon, children, disabled, ...props }, ref) => (
    <button
      ref={ref}
      disabled={disabled || isLoading}
      aria-busy={isLoading || undefined}
      className={cn(base, variants[variant], sizes[size], className)}
      {...props}
    >
      {isLoading ? (
        <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-[1.5px] border-current border-r-transparent" aria-hidden />
      ) : (
        leftIcon && <span className="flex shrink-0">{leftIcon}</span>
      )}
      <span>{children}</span>
      {!isLoading && rightIcon && <span className="flex shrink-0">{rightIcon}</span>}
    </button>
  )
);

Button.displayName = 'Button';
