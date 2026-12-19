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
            initial={{ opacity: 0, scale: 0.98, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
            style={{ ...searchPopoverStyle, transformOrigin: 'top center' }}
            className="flex max-h-[60vh] flex-col overflow-hidden rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-high)] shadow-[0_16px_40px_-12px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.05)] md:max-h-[50vh]"
          >
            <div className="shrink-0 border-b border-[color:var(--border)] px-3.5 py-2">
              <p className="eyebrow">{searchResults.length} {searchResults.length === 1 ? 'result' : 'results'}</p>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain p-1">
              {searchResults.length > 0 ? (
                searchResults.map((result) => (
                  <button
                    key={result.id}
                    type="button"
                    onClick={() => onRunSearchResult(result.id)}
                    className="group flex w-full items-center justify-between gap-4 rounded-lg px-3 py-2 text-left transition-colors duration-100 hover:bg-[color:color-mix(in_srgb,var(--text)_6%,transparent)]"
                  >
                    <div className="min-w-0">
                      <span className="text-sm font-medium text-[color:var(--text)]">{result.title}</span>
                      <p className="truncate text-[13px] text-[color:var(--muted)]">{result.subtitle}</p>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-[color:var(--muted)] transition-colors group-hover:text-[color:var(--accent)]">{result.actionLabel}</span>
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
                initial={{ opacity: 0, scale: 0.97, y: -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
                style={{ transformOrigin: 'top right' }}
                className="overflow-hidden rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-high)] shadow-[0_16px_40px_-12px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.05)]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[color:var(--border)] py-1.5 pl-3.5 pr-1.5">
                  <p className="text-sm font-medium text-[color:var(--text)]">
                    Notifications <span className="font-normal text-[color:var(--muted)] tabular-nums">{notificationItems.length}</span>
                  </p>
                  <button
                    type="button"
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      onMarkAllNotificationsRead();
                    }}
                    onClick={(event) => event.stopPropagation()}
                    className="pressable inline-flex h-8 items-center justify-center rounded-lg px-2.5 text-xs font-medium text-[color:var(--muted)] transition-colors duration-150 hover:bg-[color:color-mix(in_srgb,var(--text)_7%,transparent)] hover:text-[color:var(--text)]"
                  >
                    Mark all read
                  </button>
                </div>
                <div className="max-h-[22rem] overflow-y-auto p-1">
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
                          'flex w-full items-start justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors duration-100 hover:bg-[color:color-mix(in_srgb,var(--text)_6%,transparent)]',
                          item.isRead && 'opacity-60'
                        )}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs text-[color:var(--muted)]">
                            <span className={cn('font-medium capitalize', !item.isRead && 'text-[color:var(--accent)]')}>{item.kind}</span>
                            <span aria-hidden>·</span>
                            <span>{item.detail}</span>
                          </div>
                          <p className="mt-0.5 truncate text-sm font-medium text-[color:var(--text)]">{item.title}</p>
                          <p className="mt-0.5 truncate text-xs text-[color:var(--muted)]">{item.subtitle}</p>
                        </div>
                        {!item.isRead && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--accent)]" aria-label="Unread" />}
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
                    className="block w-full border-t border-[color:var(--border)] px-4 py-2.5 text-center text-xs font-medium text-[color:var(--muted)] transition-colors duration-150 hover:bg-[color:color-mix(in_srgb,var(--text)_5%,transparent)] hover:text-[color:var(--text)]"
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
    <header ref={searchRef} className="workspace-navbar relative mx-[var(--workspace-edge-inset)] mt-[var(--workspace-nav-inset-top)] grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] h-[var(--workspace-nav-bar)] items-center gap-2 md:gap-3 rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-med)]/85 px-2.5 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-md sm:px-3">
      <button type="button" onClick={onGoLanding} className={cn("flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors duration-150 hover:bg-[color:color-mix(in_srgb,var(--text)_6%,transparent)] md:max-w-full justify-self-start", isSearchOpen && "max-md:hidden")}>
        <div className="min-w-0 flex items-center gap-2 text-[15px]">
          <span className="truncate font-semibold tracking-tight text-[color:var(--text)]">My-Notion</span>
          <span className="hidden md:inline text-[color:var(--muted)]/50">/</span>
          <span className="hidden md:inline truncate text-[color:var(--muted)]">{activeBreadcrumb}</span>
        </div>
      </button>

      <div className={cn("flex items-center justify-center justify-self-center", isSearchOpen && "max-md:col-span-3 max-md:w-full")}>
        <div 
          ref={desktopSearchRef} 
          className={cn(
            "relative transition-[width] duration-200 ease-out",
            isSearchOpen ? "w-full md:w-[400px]" : "hidden md:block md:w-[260px]"
          )}
        >
          <div
            onClick={() => searchInputRef.current?.focus()}
            className={cn(
              "flex h-9 cursor-text items-center gap-2 rounded-[10px] border bg-[color:var(--surface-low)] pl-3 pr-1 transition-[border-color,box-shadow] duration-150",
              isSearchOpen
                ? "border-[color:var(--accent)] shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_18%,transparent)]"
                : "border-[color:var(--border)] hover:border-[color:color-mix(in_srgb,var(--text)_16%,transparent)]"
            )}
          >
            <Search className="h-4 w-4 shrink-0 text-[color:var(--muted)]" aria-hidden />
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
              placeholder="Search…"
              className="w-full bg-transparent text-sm text-[color:var(--text)] outline-none focus-visible:outline-none placeholder:text-[color:var(--muted)]"
            />
            {isSearchOpen && (
              <button
                type="button"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[color:var(--muted)] transition-colors duration-150 hover:bg-[color:color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[color:var(--text)]"
                onClick={() => onSearchOpen(false)}
                aria-label="Close search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {searchResultsPopover}
        </div>
        {!isSearchOpen && (
          <button type="button" onClick={() => onSearchOpen(true)} className="icon-btn h-9 w-9 text-[color:var(--muted)] hover:bg-[color:color-mix(in_srgb,var(--text)_7%,transparent)] hover:text-[color:var(--text)] md:hidden" aria-label="Search">
            <Search className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className={cn("flex items-center gap-1.5 justify-self-end", isSearchOpen && "max-md:hidden")}>
        <button
          ref={notificationsButtonRef}
          type="button"
          onClick={onOpenNotifications}
          className={cn(
            'icon-btn relative h-9 w-9 text-[color:var(--muted)] hover:bg-[color:color-mix(in_srgb,var(--text)_7%,transparent)] hover:text-[color:var(--text)]',
            isNotificationsOpen && 'bg-[color:color-mix(in_srgb,var(--text)_7%,transparent)] text-[color:var(--text)]'
          )}
          aria-label={upcomingCount > 0 ? `Notifications, ${upcomingCount} unread` : 'Notifications'}
          aria-expanded={isNotificationsOpen}
        >
          <Bell className="h-[18px] w-[18px]" />
          {upcomingCount > 0 ? (
            <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[color:var(--accent)] px-1 text-[10px] font-semibold leading-none text-[color:var(--on-accent)] tabular-nums ring-2 ring-[color:var(--surface-med)]">
              {upcomingCount > 99 ? '99+' : upcomingCount}
            </span>
          ) : null}
        </button>
        <button
          type="button"
          onClick={onOpenAi}
          aria-label="Open AI assistant"
          className="btn-primary h-9 gap-1.5 px-3.5 text-[13px] max-md:w-9 max-md:px-0"
        >
          <Sparkles className="h-4 w-4 shrink-0" />
          <span className="hidden md:inline">Ask AI</span>
        </button>
      </div>

      {notificationsPopover}
    </header>
  );
}
