import { RefObject, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Menu, Search, Sparkles, X } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../lib/utils';
import { WorkspaceNotificationItem } from '../lib/notifications';
import { Button } from './ui/Button';

export interface SearchResultItem {
  id: string;
  kind: string;
  title: string;
  subtitle: string;
  actionLabel: string;
}

interface WorkspaceNavbarProps {
  activeBreadcrumb: string;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  isSearchOpen: boolean;
  onSearchOpen: (open: boolean) => void;
  searchResults: SearchResultItem[];
  onRunSearchResult: (id: string) => void;
  searchRef: RefObject<HTMLDivElement | null>;
  upcomingCount: number;
  onOpenNotifications: () => void;
  notificationItems: WorkspaceNotificationItem[];
  onOpenNotificationItem: (item: WorkspaceNotificationItem) => void;
  onMarkAllNotificationsRead: () => void;
  isNotificationsOpen: boolean;
  onNotificationsOpen: (open: boolean) => void;
  onOpenMobileSidebar: () => void;
  onGoLanding: () => void;
  onOpenAi: () => void;
  onViewAllNotifications?: () => void;
}

export function WorkspaceNavbar({
  activeBreadcrumb,
  searchQuery,
  onSearchChange,
  isSearchOpen,
  onSearchOpen,
  searchResults,
  onRunSearchResult,
  searchRef,
  upcomingCount,
  onOpenNotifications,
  notificationItems,
  onOpenNotificationItem,
  onMarkAllNotificationsRead,
  isNotificationsOpen,
  onNotificationsOpen,
  onOpenMobileSidebar,
  onGoLanding,
  onOpenAi,
  onViewAllNotifications,
}: WorkspaceNavbarProps) {
  // Unread first, then soonest.
  const popoverItems = [...notificationItems]
    .sort((a, b) => Number(a.isRead) - Number(b.isRead) || a.dueAt.getTime() - b.dueAt.getTime())
    .slice(0, 5);
  const desktopSearchRef = useRef<HTMLDivElement>(null);
  const mobileSearchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const notificationsButtonRef = useRef<HTMLButtonElement | null>(null);
  const [searchPopoverStyle, setSearchPopoverStyle] = useState<CSSProperties | null>(null);
  const [notificationsPopoverStyle, setNotificationsPopoverStyle] = useState<CSSProperties | null>(null);

  useEffect(() => {
    if (!isSearchOpen) {
      setSearchPopoverStyle(null);
      return;
    }

    const updateStyle = () => {
      let activeEl = desktopSearchRef.current;
      if (mobileSearchRef.current && mobileSearchRef.current.offsetWidth > 0) {
        activeEl = mobileSearchRef.current;
      }
      if (!activeEl) return;
      const rect = activeEl.getBoundingClientRect();
      if (rect.width > 0) {
        setSearchPopoverStyle({ position: 'fixed', left: rect.left, top: rect.bottom + 10, width: rect.width, zIndex: 220 });
      }
    };

    updateStyle();
    window.addEventListener('resize', updateStyle);
    window.addEventListener('scroll', updateStyle, true);
    
    const observer = new ResizeObserver(updateStyle);
    if (desktopSearchRef.current) observer.observe(desktopSearchRef.current);
    if (mobileSearchRef.current) observer.observe(mobileSearchRef.current);

    return () => {
      window.removeEventListener('resize', updateStyle);
      window.removeEventListener('scroll', updateStyle, true);
      observer.disconnect();
    };
  }, [isSearchOpen]);

  useEffect(() => {
    if (!isNotificationsOpen || !notificationsButtonRef.current) {
      setNotificationsPopoverStyle(null);
      return;
    }

    const updateStyle = () => {
      const rect = notificationsButtonRef.current?.getBoundingClientRect();
      if (!rect) return;
      
      if (window.innerWidth < 640) {
        setNotificationsPopoverStyle({
          position: 'fixed',
          left: 12,
          right: 12,
          top: rect.bottom + 10,
          zIndex: 220,
        });
      } else {
        const actualRight = Math.max(12, window.innerWidth - rect.right);
        setNotificationsPopoverStyle({
          position: 'fixed',
          right: actualRight,
          top: rect.bottom + 10,
          width: 416,
          zIndex: 220,
        });
      }
    };

    updateStyle();
    window.addEventListener('resize', updateStyle);
    window.addEventListener('scroll', updateStyle, true);
    return () => {
      window.removeEventListener('resize', updateStyle);
      window.removeEventListener('scroll', updateStyle, true);
    };
  }, [isNotificationsOpen]);

  useEffect(() => {
    if (!isNotificationsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onNotificationsOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isNotificationsOpen, onNotificationsOpen]);

  useEffect(() => {
    if (isSearchOpen) {
      searchInputRef.current?.focus();
    }
  }, [isSearchOpen]);

  const searchResultsPopover =
    isSearchOpen && searchPopoverStyle
      ? createPortal(
          <motion.div
            onMouseDown={(event) => event.stopPropagation()}
            initial={{ opacity: 0, scale: 0.98, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 4 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            style={searchPopoverStyle}
            className="overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-high)]/95 shadow-2xl backdrop-blur-md will-change-transform transform-gpu flex flex-col max-h-[60vh] md:max-h-[50vh]"
          >
            <div className="border-b border-[color:var(--border)] px-4 py-2.5 shrink-0">
              <p className="text-[10px] uppercase tracking-[0.24em] text-[color:var(--muted)]">Search · {searchResults.length} results</p>
            </div>
            <div className="flex-1 overflow-y-auto p-1.5 overscroll-contain">
              {searchResults.length > 0 ? (
                searchResults.map((result) => (
                  <button
                    key={result.id}
                    type="button"
                    onClick={() => onRunSearchResult(result.id)}
                    className="flex w-full items-center justify-between gap-4 rounded-xl px-3.5 py-2.5 text-left hover:bg-white/5"
                  >
                    <div className="min-w-0">
                      <span className="text-sm font-semibold text-[color:var(--text)]">{result.title}</span>
                      <p className="truncate text-sm text-[color:var(--muted)]">{result.subtitle}</p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold text-[color:var(--accent)]">{result.actionLabel}</span>
                  </button>
                ))
              ) : (
                <div className="px-4 py-8 text-center text-sm text-[color:var(--muted)]">No matches found.</div>
              )}
            </div>
          </motion.div>,
          document.body
        )
      : null;

  const notificationsPopover =
    isNotificationsOpen && notificationsPopoverStyle
      ? createPortal(
          <>
            <div className="fixed inset-0 z-[210] bg-transparent" onMouseDown={() => onNotificationsOpen(false)} aria-hidden />
            <div style={notificationsPopoverStyle} className="fixed z-[220]">
              <motion.div
                onMouseDown={(event) => event.stopPropagation()}
                onPointerDown={(event) => event.stopPropagation()}
                initial={{ opacity: 0, scale: 0.98, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 0.18 }}
                className="overflow-hidden rounded-2xl border border-white/10 bg-[color:var(--surface-high)]/95 shadow-2xl backdrop-blur-sm will-change-transform transform-gpu"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[color:var(--border)] px-4 py-2.5">
                  <p className="text-[10px] uppercase tracking-[0.24em] text-[color:var(--muted)]">Notifications · {notificationItems.length}</p>
                  <button
                    type="button"
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      onMarkAllNotificationsRead();
                    }}
                    onClick={(event) => event.stopPropagation()}
                    className="inline-flex h-8 min-w-[7.5rem] items-center justify-center rounded-full border border-[color:var(--border)] bg-[color:var(--surface-med)] px-3 text-[10px] font-medium uppercase tracking-[0.18em] text-[color:var(--text)] transition-all duration-150 ease hover:bg-[color:var(--surface-high)] active:scale-[0.98]"
                  >
                    Mark all read
                  </button>
                </div>
                <div className="max-h-[22rem] overflow-y-auto p-1.5">
                  {popoverItems.length > 0 ? (
                    popoverItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onOpenNotificationItem(item);
                          onNotificationsOpen(false);
                        }}
                        className={cn(
                          'flex w-full items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors duration-150 ease',
                          item.isRead
                            ? 'border-[color:var(--border)] bg-[color:var(--surface-med)]/60 opacity-70 hover:bg-[color:var(--surface-med)]/80'
                            : 'border-[color:var(--border-focus)]/20 bg-[color:var(--surface-med)] hover:bg-[color:var(--surface-med)]/80'
                        )}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={cn(
                                'inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.18em]',
                                item.isRead ? 'bg-[color:var(--surface-high)] text-[color:var(--muted)]' : 'bg-[color:var(--accent)]/15 text-[color:var(--accent)]'
                              )}
                            >
                              {item.kind}
                            </span>
                            <span className="text-xs text-[color:var(--muted)]">{item.detail}</span>
                          </div>
                          <p className="mt-1 truncate text-sm font-semibold text-[color:var(--text)]">{item.title}</p>
                          <p className="mt-0.5 truncate text-xs text-[color:var(--muted)]">{item.subtitle}</p>
                        </div>
                        <span className={cn('mt-1 h-2 w-2 shrink-0 rounded-full', item.isRead ? 'bg-[color:var(--border-focus)]' : 'bg-[color:var(--accent)]')} />
                      </button>
                    ))
                  ) : (
                    <div className="px-4 py-8 text-center text-sm text-[color:var(--muted)]">No notifications right now.</div>
                  )}
                </div>
                {onViewAllNotifications && (
                  <button
                    type="button"
                    onClick={() => {
                      onNotificationsOpen(false);
                      onViewAllNotifications();
                    }}
                    className="block w-full border-t border-[color:var(--border)] px-4 py-2.5 text-center text-xs font-semibold text-[color:var(--accent)] hover:bg-[color:var(--surface-med)]"
                  >
                    View all notifications
                  </button>
                )}
              </motion.div>
            </div>
          </>,
          document.body
        )
      : null;

  return (
    <header ref={searchRef} className="workspace-navbar relative mx-[var(--workspace-edge-inset)] mt-[var(--workspace-nav-inset-top)] grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] h-[var(--workspace-nav-bar)] items-center gap-2 md:gap-3 rounded-[2rem] border border-[color:var(--nav-glass-border)] bg-[color:var(--surface-med)]/78 px-3 shadow-[0_8px_30px_rgba(4,10,28,0.3)] backdrop-blur-sm will-change-transform transform-gpu sm:px-5">
      <button type="button" onClick={onGoLanding} className={cn("flex min-w-0 items-center gap-2 rounded-full px-1.5 py-1 text-left hover:bg-white/5 md:max-w-full justify-self-start", isSearchOpen && "max-md:hidden")}>
        <div className="min-w-0 flex items-center gap-2 text-base">
          <span className="truncate font-semibold text-[color:var(--text)]">My-Notion</span>
          <span className="hidden md:inline text-[color:var(--muted)]">/</span>
          <span className="hidden md:inline truncate text-[color:var(--muted)]">{activeBreadcrumb}</span>
        </div>
      </button>

      <div className={cn("flex items-center justify-center justify-self-center", isSearchOpen && "max-md:col-span-3 max-md:w-full")}>
        <div 
          ref={desktopSearchRef} 
          className={cn(
            "relative transition-all duration-300 ease-in-out",
            isSearchOpen ? "w-full md:w-[400px]" : "hidden md:block md:w-[240px]"
          )}
        >
          <div className="flex items-center gap-2 rounded-full border border-[color:var(--nav-glass-border)] bg-[color:var(--surface-low)]/80 px-3 py-1.5">
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(event) => onSearchChange(event.target.value)}
              onFocus={() => onSearchOpen(true)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && searchResults[0]) {
                  event.preventDefault();
                  onRunSearchResult(searchResults[0].id);
                }
              }}
              aria-label="Search your workspace"
              placeholder="Search anything..."
              className="w-full bg-transparent text-sm text-[color:var(--text)] outline-none placeholder:text-[color:var(--muted)]"
            />
            {isSearchOpen ? (
              <button 
                type="button" 
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-[color:var(--muted)] hover:bg-white/10 hover:text-[color:var(--text)]" 
                onClick={() => onSearchOpen(false)}
                aria-label="Close search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button 
                type="button" 
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-[color:var(--muted)] hover:bg-white/10 hover:text-[color:var(--text)]" 
                onClick={() => onSearchOpen(true)}
                aria-label="Open search"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {searchResultsPopover}
        </div>
        {!isSearchOpen && (
          <button type="button" onClick={() => onSearchOpen(true)} className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[color:var(--nav-glass-border)] bg-[color:var(--surface-low)]/75 text-[color:var(--muted)] hover:bg-white/10 hover:text-[color:var(--text)] md:hidden" aria-label="Search">
            <Search className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className={cn("flex items-center gap-2 justify-self-end", isSearchOpen && "max-md:hidden")}>
        <button ref={notificationsButtonRef} type="button" onClick={onOpenNotifications} className="relative flex h-10 w-10 items-center justify-center rounded-full border border-[color:var(--nav-glass-border)] bg-[color:var(--surface-low)]/75 text-[color:var(--muted)] hover:bg-white/10 hover:text-[color:var(--text)]" aria-label={upcomingCount > 0 ? `Notifications, ${upcomingCount} unread` : 'Notifications'}>
          <Bell className="h-4 w-4" />
          {upcomingCount > 0 ? <span className="absolute -right-1 -top-1 rounded-full bg-[color:var(--accent)] px-1.5 py-0.5 text-[10px] font-semibold text-white">{upcomingCount > 99 ? '99+' : upcomingCount}</span> : null}
        </button>
        <button type="button" onClick={onOpenAi} aria-label="Open AI assistant" className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-[color:var(--nav-glass-border)] bg-gradient-to-r from-[color:var(--accent)]/85 to-[color:var(--accent-2)]/85 px-4 max-md:w-10 max-md:px-0 text-sm font-semibold text-white shadow-[0_8px_18px_rgba(99,102,241,0.35)] hover:brightness-110">
          <Sparkles className="h-4 w-4 shrink-0" />
          <span className="hidden md:inline">Say Hello</span>
        </button>
      </div>

      {notificationsPopover}
    </header>
  );
}
