import React, { useMemo } from 'react';
import { Task, Event } from '../types';
import { Calendar, CheckSquare, Circle, Clock } from 'lucide-react';
import { TaskList } from './TaskList';
import { format, isAfter, isToday, parseISO, startOfDay } from 'date-fns';

// Import UI primitives
import { Card } from './ui/Card';
import { StatCard } from './ui/StatCard';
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
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: 'Open tasks', value: openCount, icon: CheckSquare },
          { label: 'Completed tasks', value: completedCount, icon: CheckSquare },
          { label: 'Upcoming events', value: upcomingEvents.length, icon: Calendar },
        ].map((stat, index) => (
          <StatCard key={`${stat.label}-${index}`} label={stat.label} value={stat.value} icon={stat.icon} />
        ))}
      </div>

      {/* 3. Splitted Page Columns */}
      <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
        
        {/* Left Column: Personal Checklist */}
        <Card className="card-pad bg-[color:var(--surface-low)] flex-1 min-w-0 xl:flex-[1.3] xl:basis-0">
          <TaskList
            tasks={personalTasks}
            onToggleTask={onToggleTask}
            onAddTask={(title, dueDate) => onAddTask(title, dueDate)}
            onEditTask={onEditTask}
            onRemoveTask={onRemoveTask}
            title="To-do"
          />
        </Card>

        {/* Right Column: Upcoming Agenda */}
        <div className="min-w-0 flex-1 xl:flex-[0.9] xl:basis-0">
          <Card className="card-pad bg-[color:var(--surface-low)]">
            <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-[color:var(--text)]">
              <Calendar className="h-4 w-4 text-[color:var(--muted)]" />
              Agenda
            </h2>
            {upcomingTasks.length > 0 || upcomingEvents.length > 0 ? (
              <div className="space-y-5">
                {upcomingTasks.length > 0 && (
                  <div>
                    <p className="eyebrow mb-1.5">Due soon</p>
                    <div className="-mx-2">
                      {upcomingTasks.map((task) => (
                        <button
                          key={task.id}
                          onClick={() => onToggleTask(task.id)}
                          title="Mark as done"
                          aria-label={`Mark "${task.title}" as done`}
                          className="group flex w-full items-center gap-3 rounded-[10px] px-2 py-2 text-left transition-colors duration-150 hover:bg-[color:color-mix(in_srgb,var(--text)_5%,transparent)]"
                        >
                          <span className="relative h-4 w-4 shrink-0 text-[color:var(--muted)] group-hover:text-[color:var(--accent)]">
                            <Circle className="absolute inset-0 h-4 w-4 transition-opacity group-hover:opacity-0" />
                            <CheckSquare className="absolute inset-0 h-4 w-4 opacity-0 transition-opacity group-hover:opacity-100" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-[color:var(--text)]" title={task.title}>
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
                    <p className="eyebrow mb-1.5">Events</p>
                    <div className="-mx-2">
                      {upcomingEvents.slice(0, 5).map((event) => (
                        <div
                          key={event.id}
                          className="flex items-center gap-3 rounded-[10px] px-2 py-2"
                        >
                          <Clock className="h-4 w-4 shrink-0 text-[color:var(--muted)]" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-[color:var(--text)]" title={event.title}>{event.title}</p>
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
              <div className="py-6 text-center text-[13px] text-[color:var(--muted)]">
                Nothing coming up. Tasks with a due date and calendar events show here.
              </div>
            )}
          </Card>
        </div>

      </div>
    </div>
  );
}
