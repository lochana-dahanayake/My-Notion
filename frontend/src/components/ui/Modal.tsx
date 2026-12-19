import React, { useEffect } from 'react';
import ReactDOM from 'react-dom';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidthClassName?: string;
}

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClassName = 'max-w-lg',
}: ModalProps) {
  const reduceMotion = useReducedMotion();

  // Disable body scroll while open
  useEffect(() => {
    if (!isOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [isOpen]);

  // Escape closes
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // AnimatePresence stays mounted so the exit animation can play.
  return ReactDOM.createPortal(
    <AnimatePresence>
      {isOpen && (
        <div key="modal" className="fixed inset-0 z-[9999] flex items-end justify-center p-3 sm:items-center sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.2, ease: 'easeOut' } }}
            exit={{ opacity: 0, transition: { duration: 0.15, ease: 'easeOut' } }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 backdrop-blur-[3px]"
          />

          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.24, ease: EASE_OUT } }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 4, transition: { duration: 0.15, ease: 'easeOut' } }}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={cn(
              'relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-[20px] border border-[color:var(--border)] bg-[color:var(--surface-med)] p-5 sm:p-6',
              'shadow-[0_24px_64px_-16px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.05)] focus:outline-none',
              maxWidthClassName
            )}
          >
            <div className="mb-5 flex shrink-0 items-start justify-between gap-4">
              <div className="min-w-0">
                {subtitle && <p className="eyebrow mb-1">{subtitle}</p>}
                <h2 className="text-lg font-semibold tracking-tight text-[color:var(--text)]">{title}</h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="-mr-1.5 -mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[color:var(--muted)] transition-colors duration-150 hover:bg-[color:var(--surface-high)] hover:text-[color:var(--text)]"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="-mr-1 flex-1 overflow-y-auto overflow-x-visible pr-1">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
