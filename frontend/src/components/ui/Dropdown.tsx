import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface DropdownOption {
  id: string;
  label: string;
  badge?: string;
}

export interface DropdownProps {
  options: DropdownOption[];
  selectedId: string;
  onSelect: (id: string) => void;
  triggerClassName?: string;
  menuClassName?: string;
  placeholder?: string;
}

export function Dropdown({
  options,
  selectedId,
  onSelect,
  triggerClassName,
  menuClassName,
  placeholder = 'Select option',
}: DropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = options.find((opt) => opt.id === selectedId);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!dropdownRef.current?.contains(target) && !menuRef.current?.contains(target)) setIsOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  // Position the menu while open. The last position is kept after closing so the exit animation stays in place.
  useEffect(() => {
    if (!isOpen || !dropdownRef.current) return;

    const updateMenuPosition = () => {
      const rect = dropdownRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.max(rect.width, 180);
      const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);
      setMenuStyle({ position: 'fixed', left, top: rect.bottom + 6, width, zIndex: 10000, transformOrigin: 'top center' });
    };

    updateMenuPosition();
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);
    return () => {
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    };
  }, [isOpen]);

  return (
    <div ref={dropdownRef} className="relative inline-block w-full text-left">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
        className={cn(
          'flex h-10 w-full items-center justify-between gap-2 rounded-[10px] border border-[color:var(--border)] bg-[color:var(--surface-low)] px-3.5 text-sm text-[color:var(--text)]',
          'transition-[border-color,box-shadow,background-color] duration-150 ease-out hover:border-[color:color-mix(in_srgb,var(--text)_16%,transparent)]',
          isOpen && 'border-[color:var(--accent)] shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_18%,transparent)]',
          triggerClassName
        )}
      >
        <span className="truncate">
          {selectedOption ? (
            <>
              {selectedOption.label}
              {selectedOption.badge && <span className="ml-1.5 text-xs text-[color:var(--muted)]">· {selectedOption.badge}</span>}
            </>
          ) : (
            <span className="text-[color:var(--muted)]">{placeholder}</span>
          )}
        </span>
        <ChevronDown
          className={cn('h-4 w-4 shrink-0 text-[color:var(--muted)] transition-transform duration-200 ease-out', isOpen && 'rotate-180')}
          aria-hidden
        />
      </button>

      {ReactDOM.createPortal(
        <AnimatePresence>
          {isOpen && menuStyle && (
            <motion.div
              key="menu"
              ref={menuRef}
              role="listbox"
              onMouseDown={(event) => event.stopPropagation()}
              initial={{ opacity: 0, scale: 0.96, y: -4 }}
              animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.16, ease: [0.23, 1, 0.32, 1] } }}
              exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.1, ease: 'easeOut' } }}
              style={menuStyle}
              className={cn(
                'max-h-[min(320px,60dvh)] overflow-y-auto rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-high)] p-1',
                'shadow-[0_12px_32px_-8px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.05)] focus:outline-none',
                menuClassName
              )}
            >
              {options.map((option) => {
                const isSelected = option.id === selectedId;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onSelect(option.id);
                      setIsOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors duration-100',
                      isSelected
                        ? 'text-[color:var(--text)] font-medium'
                        : 'text-[color:var(--muted)] hover:bg-[color:color-mix(in_srgb,var(--text)_7%,transparent)] hover:text-[color:var(--text)]'
                    )}
                  >
                    <Check className={cn('h-3.5 w-3.5 shrink-0 text-[color:var(--accent)]', !isSelected && 'invisible')} aria-hidden />
                    <span className="truncate">{option.label}</span>
                    {option.badge && <span className="ml-auto pl-2 text-xs text-[color:var(--muted)]">{option.badge}</span>}
                  </button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </div>
  );
}
