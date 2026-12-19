import React, { useId } from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/utils';

export interface TabItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
}

export interface TabsProps {
  tabs: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  className?: string;
  tabClassName?: string;
}

/** Segmented control. Each instance gets its own indicator id so two tab bars never animate into each other. */
export function Tabs({ tabs, activeId, onChange, className, tabClassName }: TabsProps) {
  const indicatorId = useId();

  return (
    <div
      role="tablist"
      className={cn(
        'no-scrollbar inline-flex max-w-full min-w-0 gap-0.5 overflow-x-auto rounded-[10px] border border-[color:var(--border)] bg-[color:var(--surface-low)] p-[3px]',
        className
      )}
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={cn(
              'relative flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-3 text-[13px] font-medium transition-colors duration-150 [&_svg]:h-3.5 [&_svg]:w-3.5',
              isActive ? 'text-[color:var(--text)]' : 'text-[color:var(--muted)] hover:text-[color:var(--text)]',
              tabClassName
            )}
          >
            {isActive && (
              <motion.span
                layoutId={`tab-indicator-${indicatorId}`}
                className="absolute inset-0 -z-0 rounded-[7px] border border-[color:var(--border)] bg-[color:var(--surface-high)] shadow-[0_1px_2px_rgba(0,0,0,0.2)]"
                transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
              />
            )}
            {tab.icon && <span className="relative flex shrink-0">{tab.icon}</span>}
            <span className="relative">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
