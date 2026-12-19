import { addDays, endOfDay, format, formatDistanceToNowStrict, isBefore, isSameDay, parseISO, subMinutes } from 'date-fns';
import { Event, Module, Task } from '../types';

export type WorkspaceTab = 'home' | 'academic' | 'personal' | 'timetable' | 'calendar' | 'settings' | 'profile' | 'notifications';

export type WorkspaceNotificationKind = 'task' | 'event';

export type WorkspaceNotificationSeverity = 'overdue' | 'today' | 'upcoming' | 'later';

export interface WorkspaceNotificationItem {
  id: string;
  kind: WorkspaceNotificationKind;
  title: string;
  subtitle: string;
  detail: string;
  targetTab: WorkspaceTab;
  moduleId?: string | null;
  dueAt: Date;
  severity: WorkspaceNotificationSeverity;
  isRead: boolean;
}

/** How far ahead calendar and timetable reminders are listed. */
const EVENT_LOOKAHEAD_DAYS = 7;

/** A date-only due date ("2026-12-20") means "by the end of that day", not midnight. */
function taskDueAt(value: string) {
  const parsed = safeParseDate(value);
  if (!parsed) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? endOfDay(parsed) : parsed;
}

function safeParseDate(value: string) {
  try {
    const parsed = parseISO(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  } catch {
    return null;
  }
}

function formatWhen(date: Date, now: Date) {
  const dateLabel = format(date, 'MMM d');
  const timeLabel = format(date, 'p');

  if (isSameDay(date, now)) {
    return `Today · ${timeLabel}`;
  }

  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (isSameDay(date, tomorrow)) {
    return `Tomorrow · ${timeLabel}`;
  }

  return `${dateLabel} · ${timeLabel}`;
}

function formatRelativeDue(date: Date, now: Date, dateOnly = false) {
  const diffMinutes = Math.round((date.getTime() - now.getTime()) / 60000);
  if (diffMinutes < 0) {
    return `Overdue by ${formatDistanceToNowStrict(date, { addSuffix: false })}`;
  }
  if (dateOnly) {
    if (isSameDay(date, now)) return 'Due today';
    if (isSameDay(date, addDays(now, 1))) return 'Due tomorrow';
    return `Due ${format(date, 'EEE, MMM d')}`;
  }
  if (diffMinutes < 60) {
    return `In ${Math.max(1, diffMinutes)} min`;
  }
  return `Due ${formatDistanceToNowStrict(date, { addSuffix: true })}`;
}

function getSeverity(date: Date, now: Date): WorkspaceNotificationSeverity {
  if (isBefore(date, now)) return 'overdue';
  if (isSameDay(date, now)) return 'today';
  const inThreeDays = addDays(now, 3);
  if (isBefore(date, inThreeDays) || isSameDay(date, inThreeDays)) return 'upcoming';
  return 'later';
}

export function buildWorkspaceNotifications({
  tasks,
  events,
  modules,
  readNotificationIds,
  now = new Date(),
}: {
  tasks: Task[];
  events: Event[];
  modules: Module[];
  readNotificationIds: string[];
  now?: Date;
}): WorkspaceNotificationItem[] {
  const items: WorkspaceNotificationItem[] = [];

  for (const task of tasks) {
    if (task.done || !task.dueDate) continue;
    const dueAt = taskDueAt(task.dueDate);
    if (!dueAt) continue;
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(task.dueDate.trim());

    const module = task.moduleId ? modules.find((entry) => entry.id === task.moduleId) : null;
    const id = `task-${task.id}`;
    items.push({
      id,
      kind: 'task',
      title: task.title,
      subtitle: module ? `${module.code} · Task reminder` : 'Task reminder',
      detail: formatRelativeDue(dueAt, now, dateOnly),
      targetTab: module ? 'academic' : 'personal',
      moduleId: module?.id ?? null,
      dueAt,
      severity: getSeverity(dueAt, now),
      isRead: readNotificationIds.includes(id),
    });
  }

  for (const event of events) {
    const startAt = safeParseDate(event.startTime);
    if (!startAt) continue;
    // Finished events, and events more than a week away, are not reminders yet.
    const endAt = (event.endTime && safeParseDate(event.endTime)) || startAt;
    if (isBefore(endAt, now)) continue;
    if (startAt.getTime() > addDays(now, EVENT_LOOKAHEAD_DAYS).getTime()) continue;

    const leadMinutes = event.reminderMinutes === null || event.reminderMinutes < 0 ? null : Math.max(0, event.reminderMinutes ?? 15);
    if (leadMinutes === null) continue;

    const notifyAt = subMinutes(startAt, leadMinutes);
    const id = `event-${event.id}`;
    const reminderLabel = leadMinutes === 0 ? 'At start' : leadMinutes < 60 ? `${leadMinutes} min before` : `${Math.round(leadMinutes / 60)} h before`;

    items.push({
      id,
      kind: 'event',
      title: event.title,
      subtitle: `Calendar event · ${reminderLabel}`,
      detail: formatWhen(startAt, now),
      targetTab: 'calendar',
      dueAt: notifyAt,
      // An event under way (or whose reminder time passed) is happening today, not "overdue".
      severity: isBefore(notifyAt, now) ? 'today' : getSeverity(notifyAt, now),
      isRead: readNotificationIds.includes(id),
    });
  }

  return items.sort((left, right) => left.dueAt.getTime() - right.dueAt.getTime());
}
