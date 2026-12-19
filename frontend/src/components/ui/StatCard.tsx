import React from 'react';
import { cn } from '../../lib/utils';

export interface StatCardProps {
  label: string;
  value: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  hint?: string;
  className?: string;
}

/** Compact metric tile used on overview pages. */
export function StatCard({ label, value, icon: Icon, hint, className }: StatCardProps) {
  return (
    <div
      className={cn(
        'rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-low)] px-4 py-3.5 sm:px-5 sm:py-4',
        'shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]',
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[13px] font-medium text-[color:var(--muted)]">{label}</p>
        {Icon && <Icon className="h-4 w-4 shrink-0 text-[color:var(--muted)] opacity-70" />}
      </div>
      <p className="mt-2 text-[28px] font-semibold leading-none tracking-[-0.03em] text-[color:var(--text)] tabular-nums">{value}</p>
      {hint && <p className="mt-1.5 truncate text-xs text-[color:var(--muted)]">{hint}</p>}
    </div>
  );
}
