import React, { useMemo } from 'react';
import { Task, Event } from '../types';
import { Calendar, CheckSquare, Circle, Clock } from 'lucide-react';
import { TaskList } from './TaskList';
import { format, isAfter, isToday, parseISO, startOfDay } from 'date-fns';

// Import UI primitives
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { SectionHeader } from './ui/SectionHeader';

interface PersonalDashboardProps {
  tasks: Task[];
  events: Event[];
  onToggleTask: (taskId: string) => void;
  onAddTask: (title: string, dueDate?: string) => void;
  onEditTask?: (taskId: string, updates: Partial<Task>) => void;
  onRemoveTask?: (taskId: string) => void;
}

export function PersonalDashboard({
  tasks,
  events,
  onToggleTask,
  onAddTask,
  onEditTask,
  onRemoveTask
}: PersonalDashboardProps) {

  // This page is about personal tasks: those not tied to a module.
  const personalTasks = useMemo(() => tasks.filter((task) => !task.moduleId), [tasks]);
  const completedCount = personalTasks.filter((task) => task.done).length;
  const openCount = personalTasks.length - completedCount;

  const upcomingEvents = useMemo(() => {
    const now = Date.now();
    return events
      .filter((event) => {
        const start = new Date(event.startTime).getTime();
        const end = new Date(event.endTime || event.startTime).getTime();
        return !Number.isNaN(start) && !Number.isNaN(end) && end >= now;
      })
      .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
  }, [events]);

  const upcomingTasks = useMemo(
    () => personalTasks
      .filter((task) => task.dueDate && !task.done)
      .filter((task) => {
        try {
          const dueDate = parseISO(task.dueDate as string);
          return isToday(dueDate) || isAfter(dueDate, startOfDay(new Date()));
        } catch {
          return false;
        }
      })
      .sort((a, b) => {
        try {
          return parseISO(a.dueDate as string).getTime() - parseISO(b.dueDate as string).getTime();
        } catch {
          return 0;
        }
      })
      .slice(0, 6),
    [personalTasks]
  );

  return (
    <div className="text-[color:var(--text)]">
      
      {/* 1. Header */}
      <SectionHeader
        title="Personal"
        subtitle="Your tasks and agenda in one simple view."
        category="Personal Space"
      />

      {/* 2. Responsive wrap cards grid */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Open tasks', value: openCount, icon: CheckSquare },
          { label: 'Completed tasks', value: completedCount, icon: CheckSquare },
          { label: 'Upcoming events', value: upcomingEvents.length, icon: Calendar },
        ].map((stat, index) => (
          <Card key={`${stat.label}-${index}`} spotlight={true} className="card-pad bg-[color:var(--surface-low)]">
            <div className="flex items-center justify-between">
              <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--muted)] font-semibold">{stat.label}</p>
              <stat.icon className="h-5 w-5 text-[color:var(--accent)]" />
            </div>
            <p className="mt-3 text-3xl font-bold font-heading text-[color:var(--text)] sm:text-4xl">{stat.value}</p>
          </Card>
        ))}
      </div>

      {/* 3. Splitted Page Columns */}
      <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
        
        {/* Left Column: Personal Checklist */}
        <Card spotlight={false} className="card-pad bg-[color:var(--surface-low)] flex-1 min-w-0 xl:flex-[1.3] xl:basis-0">
          <TaskList
            tasks={personalTasks}
            onToggleTask={onToggleTask}
            onAddTask={(title, dueDate) => onAddTask(title, dueDate)}
            onEditTask={onEditTask}
            onRemoveTask={onRemoveTask}
            title="Personal Todo List"
          />
        </Card>

        {/* Right Column: Upcoming Agenda */}
        <div className="space-y-4 min-w-0 flex-1 xl:flex-[0.9] xl:basis-0">
          <div className="flex items-center gap-2 text-base font-bold font-heading text-[color:var(--text)] pl-1">
            <Calendar className="h-4.5 w-4.5 text-[color:var(--accent)]" /> 
            Focus Agenda
          </div>
          <Card spotlight={false} className="card-pad bg-[color:var(--surface-low)]">
            {upcomingTasks.length > 0 || upcomingEvents.length > 0 ? (
              <div className="space-y-5">
                {upcomingTasks.length > 0 && (
                  <div>
                    <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--muted)]">Tasks due soon</p>
                    <div className="space-y-2">
                      {upcomingTasks.map((task) => (
                        <button
                          key={task.id}
                          onClick={() => onToggleTask(task.id)}
                          title="Mark as done"
                          aria-label={`Mark "${task.title}" as done`}
                          className="group w-full flex items-center gap-3 rounded-xl bg-[color:var(--surface-med)] border border-[color:var(--border)] px-4 py-3 text-left transition-all duration-150 ease hover:border-[color:var(--border-focus)]/30"
                        >
                          <span className="relative h-4 w-4 shrink-0 text-[color:var(--muted)] group-hover:text-[color:var(--accent)]">
                            <Circle className="absolute inset-0 h-4 w-4 transition-opacity group-hover:opacity-0" />
                            <CheckSquare className="absolute inset-0 h-4 w-4 opacity-0 transition-opacity group-hover:opacity-100" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-[color:var(--text)]" title={task.title}>
                              {task.title}
                            </p>
                            <p className="mt-0.5 text-xs text-[color:var(--muted)]">
                              {isToday(parseISO(task.dueDate as string)) ? 'Due today' : `Due ${format(parseISO(task.dueDate as string), 'EEE, MMM d')}`}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {upcomingEvents.length > 0 && (
                  <div>
                    <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--muted)]">Upcoming events</p>
                    <div className="space-y-2">
                      {upcomingEvents.slice(0, 5).map((event) => (
                        <div
                          key={event.id}
                          className="flex items-center gap-3 rounded-xl bg-[color:var(--surface-med)] border border-[color:var(--border)] px-4 py-3"
                        >
                          <Clock className="h-4 w-4 shrink-0 text-[color:var(--accent)]" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-[color:var(--text)]" title={event.title}>{event.title}</p>
                            <p className="mt-0.5 text-xs text-[color:var(--muted)]">
                              {format(new Date(event.startTime), 'EEE, MMM d · h:mm a')}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-8 text-center text-sm text-[color:var(--muted)]">
                Nothing coming up. Tasks with a due date and calendar events will show here.
              </div>
            )}
          </Card>
        </div>

      </div>
    </div>
  );
}
