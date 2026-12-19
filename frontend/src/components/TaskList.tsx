import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Task } from '../types';
import { Check, CheckSquare, ChevronDown, ChevronLeft, ChevronRight, Plus, CalendarIcon, Edit3, Trash2 } from 'lucide-react';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { cn } from '../lib/utils';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isPast,
  isSameDay,
  isSameMonth,
  isToday,
  isTomorrow,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns';

interface TaskListProps {
  tasks: Task[];
  onToggleTask: (taskId: string) => void;
  onAddTask: (title: string, dueDate?: string) => void;
  onEditTask?: (taskId: string, updates: Partial<Task>) => void;
  onRemoveTask?: (taskId: string) => void;
  showAddControls?: boolean;
  showTaskGroups?: boolean;
  title?: string;
  icon?: React.ElementType;
}

export function TaskList({ tasks, onToggleTask, onAddTask, onEditTask, onRemoveTask, showAddControls = true, showTaskGroups = true, title = "Tasks", icon: Icon = CheckSquare }: TaskListProps) {
  const [isAddingTask, setIsAddingTask] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDueDate, setNewTaskDueDate] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [editingDueDate, setEditingDueDate] = useState('');
  const [isDateOpen, setIsDateOpen] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(startOfMonth(new Date()));
  const dateRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (dateRef.current && !dateRef.current.contains(target)) {
        setIsDateOpen(false);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  useEffect(() => {
    if (isDateOpen) {
      const baseDate = newTaskDueDate ? parseISO(newTaskDueDate) : new Date();
      setCalendarMonth(startOfMonth(baseDate));
    }
  }, [isDateOpen, newTaskDueDate]);

  const calendarDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(calendarMonth), { weekStartsOn: 0 });
    const end = endOfWeek(endOfMonth(calendarMonth), { weekStartsOn: 0 });
    return eachDayOfInterval({ start, end });
  }, [calendarMonth]);

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    onAddTask(newTaskTitle.trim(), newTaskDueDate || undefined);
    setNewTaskTitle('');
    setNewTaskDueDate('');
    setIsAddingTask(false);
  };

  const groupTasks = () => {
    const today: Task[] = [];
    const tomorrow: Task[] = [];
    const upcoming: Task[] = [];
    const noDate: Task[] = [];
    const completed: Task[] = [];

    tasks.forEach(task => {
      const date = task.dueDate ? parseISO(task.dueDate) : null;
      if (task.done) {
        completed.push(task);
      } else if (!date || Number.isNaN(date.getTime())) {
        noDate.push(task);
      } else if (isToday(date) || isPast(date)) {
        today.push(task);
      } else if (isTomorrow(date)) {
        tomorrow.push(task);
      } else {
        upcoming.push(task);
      }
    });

    const byDueDate = (a: Task, b: Task) => (a.dueDate || '').localeCompare(b.dueDate || '');
    today.sort(byDueDate);
    upcoming.sort(byDueDate);
    completed.sort((a, b) => byDueDate(b, a));

    return { today, tomorrow, upcoming, noDate, completed };
  };

  const { today, tomorrow, upcoming, noDate, completed } = groupTasks();

  const isOverdue = (task: Task) => {
    if (task.done || !task.dueDate) return false;
    const date = parseISO(task.dueDate);
    return !Number.isNaN(date.getTime()) && isPast(date) && !isToday(date);
  };

  const saveEdit = async (task: Task) => {
    if (!editingTitle.trim()) return;
    // An empty string (not undefined) so clearing the date reaches the server.
    await onEditTask?.(task.id, { title: editingTitle.trim(), dueDate: editingDueDate || '' });
    setEditingId(null);
  };

  const editKeyHandler = (task: Task) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void saveEdit(task);
    } else if (e.key === 'Escape') {
      setEditingId(null);
    }
  };

  const renderGroup = (label: string, groupTasks: Task[]) => {
    if (groupTasks.length === 0) return null;
    return (
      <div className="mb-4 last:mb-0">
        <h3 className="eyebrow mb-1 px-2">
          {label} <span className="ml-1 normal-case tracking-normal tabular-nums opacity-70">{groupTasks.length}</span>
        </h3>
        <div className="-mx-1">
          {groupTasks.map((task) => (
            <div
              key={task.id}
              className={cn(
                'group flex w-full items-start gap-3 rounded-[10px] px-3 py-2 text-left transition-colors duration-150 hover:bg-[color:color-mix(in_srgb,var(--text)_4%,transparent)] sm:items-center',
                editingId === task.id && 'bg-[color:color-mix(in_srgb,var(--text)_4%,transparent)]'
              )}
            >
              <span className="relative mt-0.5 flex h-[18px] w-[18px] shrink-0 sm:mt-0">
                <input
                  type="checkbox"
                  checked={task.done}
                  onChange={() => onToggleTask(task.id)}
                  aria-label={task.done ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
                  className="peer h-[18px] w-[18px] cursor-pointer appearance-none rounded-[5px] border-[1.5px] border-[color:color-mix(in_srgb,var(--muted)_55%,transparent)] bg-transparent transition-colors duration-150 checked:border-[color:var(--accent)] checked:bg-[color:var(--accent)] hover:border-[color:var(--accent)]"
                />
                <Check
                  className="pointer-events-none absolute inset-0 m-auto h-3 w-3 text-[color:var(--on-accent)] opacity-0 transition-opacity duration-150 peer-checked:opacity-100"
                  strokeWidth={3}
                  aria-hidden
                />
              </span>
              <div className="min-w-0 flex-1">
                {editingId === task.id ? (
                  <div className="space-y-2">
                    <Input autoFocus aria-label="Task title" value={editingTitle} onChange={(e) => setEditingTitle(e.target.value)} onKeyDown={editKeyHandler(task)} className="h-9" />
                    <Input type="date" aria-label="Due date" value={editingDueDate ? editingDueDate.slice(0, 10) : ''} onChange={(e) => setEditingDueDate(e.target.value)} onKeyDown={editKeyHandler(task)} className="h-9 w-auto min-w-[150px]" />
                  </div>
                ) : (
                  <p
                    title={task.title}
                    className={cn(
                      'truncate text-sm transition-colors duration-150',
                      task.done ? 'text-[color:var(--muted)] line-through decoration-[color:var(--muted)]/60' : 'text-[color:var(--text)]'
                    )}
                  >
                    {task.title}
                  </p>
                )}
              </div>
              {task.dueDate && editingId !== task.id && (
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 text-xs tabular-nums',
                    isOverdue(task) ? 'font-medium text-[color:var(--danger-text)]' : 'text-[color:var(--muted)]'
                  )}
                >
                  <CalendarIcon className="h-3.5 w-3.5" />
                  {Number.isNaN(parseISO(task.dueDate).getTime()) ? task.dueDate : format(parseISO(task.dueDate), 'MMM d')}
                  {isOverdue(task) && <span>· Overdue</span>}
                </span>
              )}
              <div className="ml-auto flex shrink-0 gap-0.5 self-start sm:self-center">
                {editingId === task.id ? (
                  <>
                    <Button size="sm" onClick={() => void saveEdit(task)}>Save</Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>Cancel</Button>
                  </>
                ) : (
                  <>
                    <button
                      aria-label={`Edit "${task.title}"`}
                      title="Edit"
                      onClick={() => { setEditingId(task.id); setEditingTitle(task.title); setEditingDueDate(task.dueDate || ''); }}
                      className="icon-btn h-7 w-7 rounded-md text-[color:var(--muted)] hover:bg-[color:color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[color:var(--text)] focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      aria-label={`Delete "${task.title}"`}
                      title="Delete"
                      onClick={() => onRemoveTask?.(task.id)}
                      className="icon-btn h-7 w-7 rounded-md text-[color:var(--muted)] hover:bg-rose-500/10 hover:text-[color:var(--danger-text)] focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const selectedDueDate = newTaskDueDate ? parseISO(newTaskDueDate) : null;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-[color:var(--text)]">
          <Icon className="h-4 w-4 text-[color:var(--muted)]" /> {title}
        </h2>
        {showAddControls && !isAddingTask && (
          <Button size="sm" variant="secondary" onClick={() => setIsAddingTask(true)} leftIcon={<Plus className="h-3.5 w-3.5" />}>
            Add task
          </Button>
        )}
      </div>

      <div>
        {showTaskGroups && renderGroup('Today & overdue', today)}
        {showTaskGroups && renderGroup('Tomorrow', tomorrow)}
        {showTaskGroups && renderGroup('Upcoming', upcoming)}
        {showTaskGroups && renderGroup('No date', noDate)}
        {showTaskGroups && renderGroup('Completed', completed)}

        {showAddControls && isAddingTask ? (
          <form ref={dateRef} onSubmit={handleAddTask} className="mt-2 rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-med)] p-3">
            <Input
              autoFocus
              aria-label="New task title"
              maxLength={500}
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="What needs to be done?"
              className="mb-3"
            />
            {isDateOpen && (
              <div className="mb-3 w-full max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-high)] p-2.5 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.5)] sm:w-64">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-label="Previous month"
                    onClick={() => setCalendarMonth((month) => subMonths(month, 1))}
                    className="icon-btn h-7 w-7 rounded-md text-[color:var(--muted)] hover:bg-[color:color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[color:var(--text)]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <div className="text-[13px] font-medium text-[color:var(--text)]">{format(calendarMonth, 'MMMM yyyy')}</div>
                  <button
                    type="button"
                    aria-label="Next month"
                    onClick={() => setCalendarMonth((month) => addMonths(month, 1))}
                    className="icon-btn h-7 w-7 rounded-md text-[color:var(--muted)] hover:bg-[color:color-mix(in_srgb,var(--text)_8%,transparent)] hover:text-[color:var(--text)]"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-7 gap-0.5 text-center text-[11px] font-medium text-[color:var(--muted)]">
                  {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => (
                    <div key={day} className="py-1">{day}</div>
                  ))}
                </div>

                <div className="mt-1 grid grid-cols-7 gap-0.5">
                  {calendarDays.map((day) => {
                    const isCurrentMonth = isSameMonth(day, calendarMonth);
                    const isSelected = selectedDueDate ? isSameDay(day, selectedDueDate) : false;
                    const isTodayDate = isToday(day);
                    return (
                      <button
                        key={day.toISOString()}
                        type="button"
                        onClick={() => {
                          setNewTaskDueDate(format(day, 'yyyy-MM-dd'));
                          setIsDateOpen(false);
                        }}
                        className={cn(
                          'flex h-8 items-center justify-center rounded-md text-xs tabular-nums transition-colors duration-100',
                          isCurrentMonth ? 'text-[color:var(--text)]' : 'text-[color:var(--muted)] opacity-50',
                          isSelected
                            ? 'bg-[color:var(--accent)] font-medium text-[color:var(--on-accent)]'
                            : 'hover:bg-[color:color-mix(in_srgb,var(--text)_8%,transparent)]',
                          isTodayDate && !isSelected && 'font-semibold text-[color:var(--accent)]'
                        )}
                      >
                        {format(day, 'd')}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 border-t border-[color:var(--border)] pt-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setNewTaskDueDate('');
                      setIsDateOpen(false);
                    }}
                  >
                    Clear
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setNewTaskDueDate(format(new Date(), 'yyyy-MM-dd'));
                      setCalendarMonth(startOfMonth(new Date()));
                      setIsDateOpen(false);
                    }}
                  >
                    Today
                  </Button>
                </div>
              </div>
            )}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => setIsDateOpen((open) => !open)}
                aria-expanded={isDateOpen}
                className="inline-flex h-8 items-center gap-2 self-start rounded-lg border border-[color:var(--border)] bg-[color:var(--surface-low)] px-2.5 text-[13px] text-[color:var(--muted)] transition-colors duration-150 hover:text-[color:var(--text)]"
              >
                <CalendarIcon className="h-3.5 w-3.5" />
                {selectedDueDate ? format(selectedDueDate, 'MMM d, yyyy') : 'No due date'}
                <ChevronDown className={cn('h-3.5 w-3.5 transition-transform duration-150', isDateOpen && 'rotate-180')} />
              </button>
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => setIsAddingTask(false)}>
                  Cancel
                </Button>
                <Button size="sm" type="submit">
                  Save task
                </Button>
              </div>
            </div>
          </form>
        ) : tasks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[color:var(--border)] px-4 py-8 text-center">
            <p className="text-sm font-medium text-[color:var(--text)]">No tasks yet</p>
            <p className="mt-0.5 text-[13px] text-[color:var(--muted)]">Add one to get started.</p>
            {showAddControls && (
              <Button size="sm" className="mt-3" onClick={() => setIsAddingTask(true)} leftIcon={<Plus className="h-3.5 w-3.5" />}>
                Create first task
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
