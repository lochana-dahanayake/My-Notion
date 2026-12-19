import React from 'react';
import { cn } from '../../lib/utils';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Kept for compatibility; the mouse-follow glow was removed. */
  spotlight?: boolean;
  interactive?: boolean;
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, spotlight: _spotlight, interactive = false, children, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'relative overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-med)]',
        'shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] transition-[background-color,border-color,box-shadow] duration-150 ease-out',
        interactive &&
          'cursor-pointer hover:border-[color:color-mix(in_srgb,var(--accent)_35%,var(--border))] hover:bg-[color:color-mix(in_srgb,var(--surface-med)_85%,var(--surface-high))]',
        className
      )}
      {...props}
    >
      <div className="relative z-10 w-full">{children}</div>
    </div>
  )
);

Card.displayName = 'Card';
