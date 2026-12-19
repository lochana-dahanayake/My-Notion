import React from 'react';
import { cn } from '../../lib/utils';

// --- Input Component ---
export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, error, type = 'text', ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          'flex h-10 w-full px-3.5 py-2 rounded-[10px] border border-[color:var(--border)] bg-[color:var(--surface-low)] text-sm text-[color:var(--text)] shadow-[inset_0_1px_2px_rgba(0,0,0,0.12)] transition-[border-color,box-shadow,background-color] duration-150 ease-out placeholder:text-[color:color-mix(in_srgb,var(--muted)_75%,transparent)] hover:border-[color:color-mix(in_srgb,var(--text)_16%,transparent)] focus:border-[color:var(--accent)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_18%,transparent)] focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
          error ? 'border-rose-500/70 focus:border-rose-500 focus:shadow-[0_0_0_3px_rgba(244,63,94,0.18)]' : '',
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = 'Input';

// --- Textarea Component ---
export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  error?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, error, rows = 4, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          'flex min-h-[96px] w-full resize-y px-3.5 py-2.5 leading-relaxed rounded-[10px] border border-[color:var(--border)] bg-[color:var(--surface-low)] text-sm text-[color:var(--text)] shadow-[inset_0_1px_2px_rgba(0,0,0,0.12)] transition-[border-color,box-shadow,background-color] duration-150 ease-out placeholder:text-[color:color-mix(in_srgb,var(--muted)_75%,transparent)] hover:border-[color:color-mix(in_srgb,var(--text)_16%,transparent)] focus:border-[color:var(--accent)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_18%,transparent)] focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
          error ? 'border-rose-500/70 focus:border-rose-500 focus:shadow-[0_0_0_3px_rgba(244,63,94,0.18)]' : '',
          className
        )}
        ref={ref}
        rows={rows}
        {...props}
      />
    );
  }
);
Textarea.displayName = 'Textarea';

// --- Select Component ---
export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  error?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, error, children, ...props }, ref) => {
    return (
      <div className="relative w-full">
        <style>{`
          select {
            position: relative;
          }
          select option {
            background-color: var(--surface-med, #1a254f);
            color: var(--text, #e5e7eb);
            padding: 10px 8px;
            line-height: 1.5;
            border: none;
          }
          select option:checked {
            background: linear-gradient(var(--accent, #6366f1), var(--accent, #6366f1));
            background-color: var(--accent, #6366f1);
            color: #ffffff;
          }
          select option:hover {
            background-color: var(--accent, #6366f1);
            color: #ffffff;
          }
        `}</style>
        <select
          className={cn(
            'flex h-10 w-full cursor-pointer appearance-none px-3.5 py-2 pr-10 rounded-[10px] border border-[color:var(--border)] bg-[color:var(--surface-low)] text-sm text-[color:var(--text)] shadow-[inset_0_1px_2px_rgba(0,0,0,0.12)] transition-[border-color,box-shadow,background-color] duration-150 ease-out placeholder:text-[color:color-mix(in_srgb,var(--muted)_75%,transparent)] hover:border-[color:color-mix(in_srgb,var(--text)_16%,transparent)] focus:border-[color:var(--accent)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_18%,transparent)] focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
            error ? 'border-rose-500/70 focus:border-rose-500 focus:shadow-[0_0_0_3px_rgba(244,63,94,0.18)]' : '',
            className
          )}
          ref={ref}
          {...props}
        >
          {children}
        </select>
        <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-[color:var(--muted)]">
          <svg className="h-4.5 w-4.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </div>
    );
  }
);
Select.displayName = 'Select';
