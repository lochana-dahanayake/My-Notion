import { ArrowRight, Bell, Clock3, CalendarDays, CircleAlert, CheckCheck } from 'lucide-react';
import { WorkspaceNotificationItem } from '../lib/notifications';
import { Button } from './ui/Button';
import { StatCard } from './ui/StatCard';
import { cn } from '../lib/utils';

interface NotificationsPageProps {
  items: WorkspaceNotificationItem[];
  onOpenItem: (item: WorkspaceNotificationItem) => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}

function sectionTitle(severity: WorkspaceNotificationItem['severity']) {
  if (severity === 'overdue') return 'Overdue';
  if (severity === 'today') return 'Today';
  if (severity === 'upcoming') return 'Upcoming';
  return 'Later';
}

function sectionIcon(severity: WorkspaceNotificationItem['severity']) {
  if (severity === 'overdue') return CircleAlert;
  if (severity === 'today') return Clock3;
  if (severity === 'upcoming') return CalendarDays;
  return Bell;
}

export function NotificationsPage({ items, onOpenItem, onMarkRead, onMarkAllRead }: NotificationsPageProps) {
  const unreadCount = items.filter((item) => !item.isRead).length;
  const grouped = ['overdue', 'today', 'upcoming', 'later'] as const;
  // The next few reminders that are not overdue yet.
  const recentItems = items.filter((item) => item.severity !== 'overdue').slice(0, 4);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.025em] text-[color:var(--text)] sm:text-[28px]">Notifications</h1>
        <Button type="button" variant="secondary" onClick={onMarkAllRead} disabled={unreadCount === 0} leftIcon={<CheckCheck className="h-4 w-4" />}>
          Mark all read
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[
          { label: 'Unread', value: unreadCount },
          { label: 'Total', value: items.length },
          { label: 'Tasks', value: items.filter((item) => item.kind === 'task').length },
          { label: 'Events', value: items.filter((item) => item.kind === 'event').length },
        ].map((stat) => (
          <StatCard key={stat.label} label={stat.label} value={stat.value} />
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr] xl:items-start">
        <div className="space-y-4">
          {items.length === 0 && (
            <div className="rounded-2xl border border-dashed border-[color:var(--border)] px-6 py-12 text-center">
              <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-low)] text-[color:var(--muted)]">
                <Bell className="h-[18px] w-[18px]" />
              </span>
              <p className="mt-3 text-[15px] font-medium text-[color:var(--text)]">You're all caught up</p>
              <p className="mx-auto mt-1 max-w-sm text-[13px] text-[color:var(--muted)]">
                Tasks with a due date, calendar events with a reminder, and timetable classes with a reminder show up here.
              </p>
            </div>
          )}
          {grouped.map((severity) => {
            const groupItems = items.filter((item) => item.severity === severity);
            if (groupItems.length === 0) return null;
            const Icon = sectionIcon(severity);
            return (
              <section key={severity} className="overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-low)]">
                <div className="flex items-center gap-2 border-b border-[color:var(--border)] px-4 py-3">
                  <Icon className={cn('h-4 w-4', severity === 'overdue' ? 'text-[color:var(--danger-text)]' : 'text-[color:var(--muted)]')} />
                  <h2 className="text-sm font-semibold text-[color:var(--text)]">{sectionTitle(severity)}</h2>
                  <span className="text-[13px] text-[color:var(--muted)] tabular-nums">{groupItems.length}</span>
                </div>

                <ul className="divide-y divide-[color:var(--border)]">
                  {groupItems.map((item) => (
                    <li
                      key={item.id}
                      className={cn(
                        'group flex flex-col gap-2 px-4 py-3 transition-colors duration-150 hover:bg-[color:color-mix(in_srgb,var(--text)_3%,transparent)] sm:flex-row sm:items-center sm:gap-4',
                        item.isRead && 'opacity-60'
                      )}
                    >
                      <button type="button" className="flex min-w-0 flex-1 items-start gap-3 text-left" onClick={() => onOpenItem(item)}>
                        <span
                          className={cn('mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full', item.isRead ? 'bg-transparent' : 'bg-[color:var(--accent)]')}
                          aria-label={item.isRead ? undefined : 'Unread'}
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-[color:var(--text)]">{item.title}</span>
                          <span className="mt-0.5 block text-[13px] text-[color:var(--muted)]">
                            <span className="capitalize">{item.kind}</span> · {item.detail}
                            {item.subtitle ? <> · {item.subtitle}</> : null}
                          </span>
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center gap-1 pl-[18px] sm:pl-0">
                        {!item.isRead && (
                          <Button variant="ghost" size="sm" onClick={() => onMarkRead(item.id)}>
                            Mark read
                          </Button>
                        )}
                        <Button variant="secondary" size="sm" onClick={() => onOpenItem(item)} rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                          Open
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>

        <div className="overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-low)]">
          <h2 className="border-b border-[color:var(--border)] px-4 py-3 text-sm font-semibold text-[color:var(--text)]">Next reminders</h2>
          {recentItems.length === 0 ? (
            <p className="px-4 py-6 text-center text-[13px] text-[color:var(--muted)]">Nothing coming up.</p>
          ) : (
            <div className="p-1.5">
              {recentItems.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => onOpenItem(item)}
                  className="w-full rounded-[10px] px-2.5 py-2 text-left transition-colors duration-150 hover:bg-[color:color-mix(in_srgb,var(--text)_5%,transparent)]"
                >
                  <p className="truncate text-sm font-medium text-[color:var(--text)]">{item.title}</p>
                  <p className="text-xs text-[color:var(--muted)]">{item.detail}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
