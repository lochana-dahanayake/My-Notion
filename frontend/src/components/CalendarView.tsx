import React, { useMemo, useState } from 'react';
import {
  addDays,
  addMonths,
  compareAsc,
  endOfMonth,
  endOfWeek,
  format,
  isAfter,
  isSameDay,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, Clock, Trash2, Edit3, X, Plus } from 'lucide-react';
import { Event } from '../types';
import { cn } from '../lib/utils';

// Import UI primitives
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { Input, Select, Textarea } from './ui/Input';
import { Modal } from './ui/Modal';
import { SectionHeader } from './ui/SectionHeader';

type ModalView =
  | { type: 'none' }
  | { type: 'day'; date: Date }
  | { type: 'details'; event: Event }
  | { type: 'form'; date: Date; event?: Event };

const colorClasses: Record<Event['color'], string> = {
  blue: 'bg-indigo-500 border-indigo-400',
  amber: 'bg-amber-500 border-amber-400',
  purple: 'bg-purple-500 border-purple-400',
  emerald: 'bg-emerald-500 border-emerald-400',
  rose: 'bg-rose-500 border-rose-400',
};

/** "HH:mm" in the user's own time zone (toISOString would give UTC). */
function toInputTime(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : format(date, 'HH:mm');
}

/** A "yyyy-MM-dd" day plus "HH:mm" local time, as an ISO timestamp. */
function buildDateTime(day: string, time: string) {
  return new Date(`${day}T${time}:00`).toISOString();
}

function isValidDate(value: string) {
  return !Number.isNaN(new Date(value).getTime());
}

const REMINDER_PRESETS = [
  { id: 'none', label: 'No reminder', minutes: null },
  { id: 'start', label: 'At event start', minutes: 0 },
  { id: '5m', label: '5 minutes before', minutes: 5 },
  { id: '15m', label: '15 minutes before', minutes: 15 },
  { id: '30m', label: '30 minutes before', minutes: 30 },
  { id: '1h', label: '1 hour before', minutes: 60 },
  { id: '1d', label: '1 day before', minutes: 1440 },
  { id: 'custom', label: 'Custom minutes before', minutes: 'custom' as const },
] as const;

function reminderPresetId(value?: number | null) {
  if (value === null) return 'none';
  if (value === 0) return 'start';
  if (value === 5) return '5m';
  if (value === 15) return '15m';
  if (value === 30) return '30m';
  if (value === 60) return '1h';
  if (value === 1440) return '1d';
  return 'custom';
}

export default function CalendarView({
  events,
  onAddEvent,
  onRemoveEvent,
  onUpdateEvent,
}: {
  events: Event[];
  onAddEvent: (title: string, startTime: string, endTime: string, color: Event['color'], description?: string, reminderMinutes?: number | null) => void;
  onRemoveEvent: (id: string) => void;
  onUpdateEvent: (id: string, updates: Partial<Event>) => void;
}) {
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [modal, setModal] = useState<ModalView>({ type: 'none' });

  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(monthStart);
  const startDate = startOfWeek(monthStart, { weekStartsOn: 1 });
  const endDate = endOfWeek(monthEnd, { weekStartsOn: 1 });

  const calendarDays = [] as Date[];
  let day = startDate;
  while (day <= endDate) {
    calendarDays.push(day);
    day = addDays(day, 1);
  }

  const eventsByDay = useMemo(() => {
    const map: Record<string, Event[]> = {};
    for (const event of events) {
      if (!isValidDate(event.startTime)) continue;
      try {
        const key = format(parseISO(event.startTime), 'yyyy-MM-dd');
        map[key] = map[key] || [];
        map[key].push(event);
      } catch {
        // ignore malformed dates
      }
    }
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => {
        try {
          return compareAsc(parseISO(a.startTime), parseISO(b.startTime));
        } catch {
          return 0;
        }
      });
    }
    return map;
  }, [events]);

  const upcoming = useMemo(() => {
    return events
      .filter((event) => {
        try {
          return isAfter(parseISO(event.startTime), new Date());
        } catch {
          return false;
        }
      })
      .sort((a, b) => {
        try {
          return compareAsc(parseISO(a.startTime), parseISO(b.startTime));
        } catch {
          return 0;
        }
      })
      .slice(0, 8);
  }, [events]);

  const modalDate = modal.type === 'day' || modal.type === 'form' ? modal.date : null;
  const modalEvent = modal.type === 'details' || modal.type === 'form' ? modal.event : null;

  const openDay = (date: Date) => setModal({ type: 'day', date });
  const openDetails = (event: Event) => setModal({ type: 'details', event });
  const openCreate = (date: Date) => setModal({ type: 'form', date });
  const openEdit = (event: Event) => setModal({ type: 'form', date: new Date(event.startTime), event });
  const closeModal = () => setModal({ type: 'none' });

  return (
    <div className="flex min-h-0 flex-col text-[color:var(--text)]">
      <SectionHeader
        className="mb-4"
        title="Calendar"
        subtitle="Add events and reminders."
        category="Schedule"
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
            <div className="flex h-10 shrink-0 items-center rounded-[10px] border border-[color:var(--border)] bg-[color:var(--surface-low)] p-1">
              <button
                type="button"
                onClick={() => setCurrentMonth((value) => subMonths(value, 1))}
                className="icon-btn h-8 w-8 rounded-md text-[color:var(--muted)] hover:bg-[color:color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[color:var(--text)]"
                aria-label="Previous month"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[96px] px-1 text-center text-sm font-medium tabular-nums text-[color:var(--text)]" aria-live="polite">
                {format(monthStart, 'MMMM yyyy')}
              </span>
              <button
                type="button"
                onClick={() => setCurrentMonth((value) => addMonths(value, 1))}
                className="icon-btn h-8 w-8 rounded-md text-[color:var(--muted)] hover:bg-[color:color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[color:var(--text)]"
                aria-label="Next month"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            {!isSameMonth(currentMonth, new Date()) && (
              <Button variant="secondary" onClick={() => setCurrentMonth(new Date())}>
                Today
              </Button>
            )}
            <Button variant="primary" onClick={() => openCreate(new Date())} leftIcon={<Plus className="h-4 w-4" />}>
              Add event
            </Button>
          </div>
        }
      />

      <div className="grid min-h-0 gap-4 xl:flex-1 xl:grid-cols-[minmax(0,1.55fr)_minmax(18rem,0.72fr)] xl:items-start">
        <div className="min-w-0 overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-low)]">
          <div className="grid grid-cols-7 border-b border-[color:var(--border)] text-center text-[11px] font-medium text-[color:var(--muted)]">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label) => (
              <div key={label} className="py-2">
                {label}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-px bg-[color:var(--border)]">
            {calendarDays.map((date) => {
              const key = format(date, 'yyyy-MM-dd');
              const dayEvents = eventsByDay[key] || [];
              const isCurrentMonth = isSameMonth(date, monthStart);
              const isToday = isSameDay(date, new Date());

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => openDay(date)}
                  aria-label={`${format(date, 'EEEE, MMMM d')}${dayEvents.length ? `, ${dayEvents.length} event${dayEvents.length > 1 ? 's' : ''}` : ''}`}
                  className={cn(
                    'group flex min-h-[56px] flex-col justify-start bg-[color:var(--surface-low)] p-1.5 text-left transition-colors duration-100 sm:min-h-[84px] sm:p-2 xl:min-h-[104px]',
                    'hover:bg-[color:color-mix(in_srgb,var(--surface-low)_88%,var(--text))] focus-visible:relative focus-visible:z-10',
                    !isCurrentMonth && 'pointer-events-none'
                  )}
                >
                  <div className="flex w-full items-center justify-between">
                    <span
                      className={cn(
                        'flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs tabular-nums',
                        isToday
                          ? 'bg-[color:var(--accent)] font-semibold text-[color:var(--on-accent)]'
                          : isCurrentMonth
                            ? 'font-medium text-[color:var(--text)]'
                            : 'text-[color:var(--muted)] opacity-40'
                      )}
                    >
                      {format(date, 'd')}
                    </span>
                    {dayEvents.length > 0 && (
                      <div className="flex items-center gap-0.5 sm:hidden">
                        {dayEvents.slice(0, 3).map((event) => (
                          <span key={event.id} className={cn('h-1.5 w-1.5 rounded-full', colorClasses[event.color])} />
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-1 hidden w-full space-y-0.5 overflow-hidden sm:block">
                    {dayEvents.slice(0, 2).map((event) => (
                      <div
                        key={event.id}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          openDetails(event);
                        }}
                        className="flex w-full cursor-pointer items-center gap-1.5 truncate rounded-[5px] px-1 py-0.5 text-[11px] text-[color:var(--text)] transition-colors duration-100 hover:bg-[color:color-mix(in_srgb,var(--text)_8%,transparent)]"
                      >
                        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', colorClasses[event.color])} />
                        <span className="shrink-0 tabular-nums text-[color:var(--muted)]">{format(parseISO(event.startTime), 'HH:mm')}</span>
                        <span className="truncate font-medium">{event.title}</span>
                      </div>
                    ))}
                    {dayEvents.length > 2 && <div className="pl-1 text-[11px] text-[color:var(--muted)]">+{dayEvents.length - 2} more</div>}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-w-0 w-full shrink-0 overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-low)] xl:sticky xl:top-3">
          <h2 className="flex items-center gap-2 border-b border-[color:var(--border)] px-4 py-3 text-sm font-semibold text-[color:var(--text)]">
            <CalendarIcon className="h-4 w-4 text-[color:var(--muted)]" />
            Upcoming
          </h2>
          <div className="p-1.5">
            {upcoming.length > 0 ? (
              upcoming.map((event) => (
                <button
                  key={event.id}
                  type="button"
                  onClick={() => openDetails(event)}
                  className="flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left transition-colors duration-150 hover:bg-[color:color-mix(in_srgb,var(--text)_5%,transparent)]"
                >
                  <span className={cn('h-2 w-2 shrink-0 rounded-full', colorClasses[event.color])} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-[color:var(--text)]">{event.title}</div>
                    <div className="mt-0.5 flex items-center gap-1 text-xs tabular-nums text-[color:var(--muted)]">
                      <Clock className="h-3 w-3" />
                      {format(parseISO(event.startTime), 'EEE, MMM d')} · {format(parseISO(event.startTime), 'HH:mm')}
                    </div>
                  </div>
                </button>
              ))
            ) : (
              <div className="px-3 py-6 text-center text-[13px] text-[color:var(--muted)]">No upcoming events.</div>
            )}
          </div>
        </div>

      </div>

      {/* 3. Portal Modal: Day schedule detail */}
      <Modal
        isOpen={modal.type === 'day'}
        onClose={closeModal}
        title={modalDate ? `Events on ${format(modalDate, 'MMM d, yyyy')}` : 'Day Events'}
        subtitle="Day view"
        maxWidthClassName="max-w-md"
      >
        <div className="space-y-3">
          {modalDate && (eventsByDay[format(modalDate, 'yyyy-MM-dd')] || []).length > 0 ? (
            eventsByDay[format(modalDate, 'yyyy-MM-dd')].map((event) => (
              <div
                key={event.id}
                onClick={() => openDetails(event)}
                className="group flex w-full cursor-pointer items-center gap-3 rounded-[10px] border border-[color:var(--border)] bg-[color:var(--surface-low)] px-3.5 py-2.5 text-left transition-colors duration-150 hover:bg-[color:color-mix(in_srgb,var(--surface-low)_85%,var(--text))]"
              >
                <span className={cn('h-2 w-2 shrink-0 rounded-full', colorClasses[event.color])} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-[color:var(--text)]">{event.title}</div>
                  <div className="mt-0.5 text-xs tabular-nums text-[color:var(--muted)]">
                    {format(parseISO(event.startTime), 'HH:mm')} - {format(parseISO(event.endTime), 'HH:mm')}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-[color:var(--muted)] transition-transform duration-150 ease-out group-hover:translate-x-0.5" />
              </div>
            ))
          ) : (
            <div className="rounded-[10px] border border-dashed border-[color:var(--border)] py-8 text-center text-[13px] text-[color:var(--muted)]">
              Nothing scheduled on this day.
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <Button variant="secondary" onClick={closeModal} className="flex-1">
              Close
            </Button>
            <Button
              variant="primary"
              onClick={() => modalDate && openCreate(modalDate)}
              className="flex-1"
            >
              Add event
            </Button>
          </div>
        </div>
      </Modal>

      {/* 4. Portal Modal: Event details popup */}
      <Modal
        isOpen={modal.type === 'details'}
        onClose={closeModal}
        title={modalEvent ? modalEvent.title : 'Event details'}
        subtitle="Event info"
        maxWidthClassName="max-w-md"
      >
        {modalEvent && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <span className={cn('h-2.5 w-2.5 rounded-full shrink-0', colorClasses[modalEvent.color])} />
              <div className="text-sm font-medium tabular-nums text-[color:var(--text)]">
                {format(parseISO(modalEvent.startTime), 'MMM d, yyyy')} · {format(parseISO(modalEvent.startTime), 'HH:mm')} - {format(parseISO(modalEvent.endTime), 'HH:mm')}
              </div>
            </div>

            {modalEvent.description && (
              <div className="whitespace-pre-wrap break-words rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-low)] p-3.5 text-sm leading-relaxed text-[color:var(--muted)]">
                {modalEvent.description}
              </div>
            )}

            <div className="rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-low)] p-3.5 text-sm text-[color:var(--muted)]">
              <p className="eyebrow">Reminder</p>
              <p className="mt-1 text-[color:var(--text)]">
                {modalEvent.reminderMinutes === null || modalEvent.reminderMinutes === undefined
                  ? 'No reminder set.'
                  : modalEvent.reminderMinutes === 0
                    ? 'Notify at the event start.'
                    : `${modalEvent.reminderMinutes >= 60 ? `${Math.round(modalEvent.reminderMinutes / 60)} hour${modalEvent.reminderMinutes >= 120 ? 's' : ''}` : `${modalEvent.reminderMinutes} minute${modalEvent.reminderMinutes > 1 ? 's' : ''}`} before the event.`}
              </p>
            </div>

            <div className="flex gap-2 pt-2">
              <Button
                variant="primary"
                onClick={() => modalEvent && openEdit(modalEvent)}
                leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                className="flex-1"
              >
                Edit Event
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  if (!modalEvent || !confirm(`Delete "${modalEvent.title}"?`)) return;
                  onRemoveEvent(modalEvent.id);
                  closeModal();
                }}
                leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                className="flex-1"
              >
                Delete
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* 5. Portal Modal: Create/Edit Event Form */}
      <Modal
        isOpen={modal.type === 'form'}
        onClose={closeModal}
        title={modalEvent ? 'Edit schedule event' : 'Add new event'}
        subtitle={modalDate ? format(modalDate, 'MMM d, yyyy') : 'New event'}
        maxWidthClassName="max-w-sm"
      >
        {modalDate && (
          <EventForm
            date={modalDate}
            initial={modalEvent || undefined}
            onCancel={closeModal}
            onSave={(title, startTime, endTime, color, description, eventId, reminderMinutes) => {
              if (eventId) {
                onUpdateEvent(eventId, { title, startTime, endTime, color, description, reminderMinutes });
              } else {
                onAddEvent(title, startTime, endTime, color, description, reminderMinutes);
              }
              closeModal();
            }}
          />
        )}
      </Modal>

    </div>
  );
}

function EventForm({
  date,
  onCancel,
  onSave,
  initial,
}: {
  date: Date;
  onCancel: () => void;
  onSave: (title: string, start: string, end: string, color: Event['color'], description?: string, id?: string, reminderMinutes?: number | null) => void;
  initial?: Event;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [day, setDay] = useState(format(date, 'yyyy-MM-dd'));
  const [formError, setFormError] = useState<string | null>(null);
  // New events today start at the next full hour (not 09:00 when it is already evening).
  const defaultStartHour = isSameDay(date, new Date()) ? Math.min(new Date().getHours() + 1, 22) : 9;
  const [startTime, setStartTime] = useState(toInputTime(initial?.startTime) || `${String(defaultStartHour).padStart(2, '0')}:00`);
  const [endTime, setEndTime] = useState(toInputTime(initial?.endTime) || `${String(defaultStartHour + 1).padStart(2, '0')}:00`);
  const [color, setColor] = useState<Event['color']>(initial?.color ?? 'blue');
  const [description, setDescription] = useState(initial?.description ?? '');
  const initialReminderMinutes = initial?.reminderMinutes === undefined ? 15 : initial.reminderMinutes;
  const [reminderPreset, setReminderPreset] = useState(reminderPresetId(initialReminderMinutes));
  const [customReminderMinutes, setCustomReminderMinutes] = useState(
    initial?.reminderMinutes !== undefined && initial?.reminderMinutes !== null && ![0, 5, 15, 30, 60, 1440].includes(initial.reminderMinutes)
      ? String(initial.reminderMinutes)
      : '15'
  );

  const save = () => {
    if (!title.trim()) {
      setFormError('Give the event a title.');
      return;
    }
    if (!day || !startTime || !endTime) {
      setFormError('Choose a date, start time and end time.');
      return;
    }
    const start = buildDateTime(day, startTime);
    const end = buildDateTime(day, endTime);
    if (new Date(end) <= new Date(start)) {
      setFormError('The end time must be after the start time.');
      return;
    }
    const reminderMinutes = reminderPreset === 'none'
      ? null
      : reminderPreset === 'custom'
        ? Math.max(0, Number.parseInt(customReminderMinutes, 10) || 0)
        : REMINDER_PRESETS.find((preset) => preset.id === reminderPreset && preset.minutes !== 'custom')?.minutes ?? 15;
    onSave(title.trim(), start, end, color, description.trim() || undefined, initial?.id, reminderMinutes as number | null);
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      noValidate
    >
      <div>
        <label className="block text-[13px] font-medium text-[color:var(--muted)] mb-1.5">Title</label>
        <Input 
          value={title} 
          onChange={(e) => setTitle(e.target.value)} 
          placeholder="e.g. AI Lecture Review" 
          maxLength={500}
          autoFocus
        />
      </div>

      <div>
        <label className="block text-[13px] font-medium text-[color:var(--muted)] mb-1.5">Date</label>
        <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-[13px] font-medium text-[color:var(--muted)] mb-1.5">Start</label>
          <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
        </div>
        <div>
          <label className="block text-[13px] font-medium text-[color:var(--muted)] mb-1.5">End</label>
          <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
        </div>
      </div>

      <div>
        <label className="block text-[13px] font-medium text-[color:var(--muted)] mb-1.5">Color</label>
        <div className="flex flex-wrap gap-2.5 p-1.5">
          {(['blue', 'amber', 'purple', 'emerald', 'rose'] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setColor(item)}
              className={cn(
                'pressable h-7 w-7 shrink-0 rounded-full ring-1 ring-inset ring-white/15 transition-[box-shadow,transform] duration-150',
                item === 'blue' ? 'bg-indigo-500' :
                item === 'amber' ? 'bg-amber-500' :
                item === 'purple' ? 'bg-purple-500' :
                item === 'emerald' ? 'bg-emerald-500' :
                'bg-rose-500',
                color === item && 'shadow-[0_0_0_2px_var(--surface-med),0_0_0_4px_color-mix(in_srgb,var(--text)_70%,transparent)]'
              )}
              aria-label={`Set tag color ${item}`}
              aria-pressed={color === item}
            />
          ))}
        </div>
      </div>

      <div>
        <label className="block text-[13px] font-medium text-[color:var(--muted)] mb-1.5">Reminder</label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
          <Select value={reminderPreset} onChange={(e) => setReminderPreset(e.target.value)}>
            {REMINDER_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </Select>
          {reminderPreset === 'custom' && (
            <Input
              type="number"
              min="0"
              value={customReminderMinutes}
              onChange={(e) => setCustomReminderMinutes(e.target.value)}
              placeholder="Minutes"
              className="sm:max-w-[10rem]"
            />
          )}
        </div>
        <p className="mt-1.5 text-xs text-[color:var(--muted)]">
          You'll get a notification this long before the event starts.
        </p>
      </div>

      <div>
        <label className="block text-[13px] font-medium text-[color:var(--muted)] mb-1.5">Notes</label>
        <Textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          placeholder="Optional"
        />
      </div>

      {formError && (
        <p role="alert" className="rounded-[10px] border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-[13px] text-[color:var(--danger-text)]">
          {formError}
        </p>
      )}

      <div className="flex gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={onCancel} className="flex-1">
          Cancel
        </Button>
        <Button type="submit" variant="primary" className="flex-1">
          {initial ? 'Save changes' : 'Save event'}
        </Button>
      </div>
    </form>
  );
}
