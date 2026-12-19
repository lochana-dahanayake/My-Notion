import React, { useState } from 'react';
import { Module, Task } from '../types';
import { BookOpen, FileText, MessageSquare, Plus, ChevronDown, Calendar, Pencil, Trash2 } from 'lucide-react';
import { cn } from '../lib/utils';
import { TaskList } from './TaskList';

// Import UI primitives
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { Dropdown } from './ui/Dropdown';
import { Modal } from './ui/Modal';
import { SectionHeader } from './ui/SectionHeader';

const COLOR_SWATCH: Record<Module['color'], string> = {
  blue: 'bg-indigo-400',
  amber: 'bg-amber-400',
  emerald: 'bg-emerald-400',
  purple: 'bg-purple-400',
  rose: 'bg-rose-400',
};

interface AcademicOverviewProps {
  modules: Module[];
  tasks: Task[];
  onOpenModule: (moduleId: string) => void;
  onAddModule: (title: string, code: string, color: Module['color']) => void;
  onToggleTask: (taskId: string) => void;
  onAddTask: (title: string, dueDate?: string, moduleId?: string) => void;
  onEditTask?: (taskId: string, updates: Partial<Task>) => void;
  onRemoveTask?: (taskId: string) => void;
  onEditModule?: (moduleId: string, updates: Partial<Module>) => void;
  onRemoveModule?: (moduleId: string) => void;
}

export function AcademicOverview({
  modules,
  tasks = [],
  onOpenModule,
  onAddModule,
  onToggleTask,
  onAddTask,
  onEditTask,
  onRemoveTask,
  onEditModule,
  onRemoveModule,
}: AcademicOverviewProps) {
  const ACADEMIC_GENERAL_ID = '__academic__';
  const [isAdding, setIsAdding] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newColor, setNewColor] = useState<Module['color']>('blue');
  const [sortOrder, setSortOrder] = useState<'alpha' | 'newest'>('newest');
  // edit module state
  const [editingModuleId, setEditingModuleId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editColor, setEditColor] = useState<Module['color']>('blue');

  const getBadgeColors = (color: Module['color']) => {
    switch (color) {
      case 'amber': return 'module-badge-amber';
      case 'blue': return 'module-badge-blue';
      case 'emerald': return 'module-badge-emerald';
      case 'purple': return 'module-badge-purple';
      case 'rose': return 'module-badge-rose';
      default: return 'bg-[color:var(--surface-low)] text-[color:var(--text)]';
    }
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newCode.trim()) return;
    onAddModule(newTitle.trim(), newCode.trim(), newColor);
    setIsAdding(false);
    setNewTitle('');
    setNewCode('');
    setNewColor('blue');
  };

  const sortedModules = [...modules].sort((a, b) => {
    if (sortOrder === 'alpha') {
      return a.title.localeCompare(b.title);
    }
    return 0;
  });

  if (sortOrder === 'newest') {
    sortedModules.reverse();
  }

  const totalFiles = modules.reduce((sum, module) => sum + module.files.length, 0);
  const totalChats = modules.reduce((sum, module) => sum + Math.floor((module.chatHistory || []).length / 2), 0);
  const academicTasks = tasks.filter((task) => task.moduleId === ACADEMIC_GENERAL_ID);
  const hasModules = sortedModules.length > 0;

  const sortOptions = [
    { id: 'newest', label: 'Recently added' },
    { id: 'alpha', label: 'Alphabetical' }
  ];

  return (
    <div className="text-[color:var(--text)]">
      <SectionHeader
        className="mb-4"
        title="Academic"
        subtitle="Modules first, tasks always within reach."
        category="Academic Space"
        actions={
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:flex-nowrap">
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsAdding(true)}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              New module
            </Button>
            <div className="w-full sm:w-40">
              <Dropdown
                options={sortOptions}
                selectedId={sortOrder}
                onSelect={(id) => setSortOrder(id as any)}
                placeholder="Sort modules"
              />
            </div>
          </div>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(19rem,0.82fr)] xl:items-start">
        <div className="space-y-4 min-w-0">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              { label: 'Modules', value: modules.length, icon: BookOpen },
              { label: 'Files', value: totalFiles, icon: FileText },
              { label: 'Chats', value: totalChats, icon: MessageSquare },
            ].map((stat) => (
              <Card key={stat.label} spotlight={true} className="card-pad bg-[color:var(--surface-low)]">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] uppercase tracking-[0.24em] text-[color:var(--muted)] font-semibold">{stat.label}</p>
                  <stat.icon className="h-4.5 w-4.5 text-[color:var(--accent)]" />
                </div>
                <p className="mt-2 text-2xl font-bold font-heading text-[color:var(--text)] sm:text-[2rem]">{stat.value}</p>
              </Card>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold font-heading text-[color:var(--text)]">Modules</h2>
              <p className="text-sm text-[color:var(--muted)] mt-0.5">Open a module for its files, study chat and tasks.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-3">
            {sortedModules.map((module) => (
              <Card
                key={module.id}
                spotlight={true}
                interactive={true}
                onClick={() => onOpenModule(module.id)}
                role="button"
                tabIndex={0}
                aria-label={`Open ${module.title} (${module.code})`}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onOpenModule(module.id);
                  }
                }}
                className="card-pad text-left bg-[color:var(--surface-low)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)]/50"
              >
                <div className="mb-3 flex items-start justify-between gap-4">
                  <div className={cn('rounded-xl p-2.5', getBadgeColors(module.color))}>
                    <BookOpen className="h-5 w-5" />
                  </div>
                  <div className="ml-auto flex items-center gap-2">
                    <span className="rounded-full border border-[color:var(--border)] bg-[color:var(--surface-med)] px-2.5 py-0.5 text-[10px] uppercase tracking-[0.15em] text-[color:var(--muted)] font-mono">
                      {module.code}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingModuleId(module.id);
                        setEditTitle(module.title);
                        setEditCode(module.code);
                        setEditColor(module.color || 'blue');
                      }}
                      className="p-1 rounded-md text-[color:var(--muted)] hover:text-[color:var(--text)] hover:bg-[color:var(--surface-med)]"
                      aria-label={`Edit ${module.title}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm(`Delete "${module.title}"? Its files, study chats, tasks and timetable slots are deleted too. This cannot be undone.`)) {
                          onRemoveModule && onRemoveModule(module.id);
                        }
                      }}
                      className="p-1 rounded-md text-[color:var(--muted)] hover:text-red-400 hover:bg-[color:var(--surface-med)]"
                      aria-label={`Delete ${module.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <h3 className="text-base font-bold font-heading text-[color:var(--text)] line-clamp-1 group-hover:text-[color:var(--accent)] transition-all duration-150 ease">
                  {module.title}
                </h3>
                <div className="mt-4 pt-3 border-t border-[color:var(--border)] flex items-center justify-between text-[11px] text-[color:var(--muted)]">
                  <span className="inline-flex items-center gap-1.5"><FileText className="h-3.5 w-3.5" /> {module.files.length}</span>
                  <span className="inline-flex items-center gap-1.5"><MessageSquare className="h-3.5 w-3.5" /> {Math.floor((module.chatHistory || []).length / 2)}</span>
                </div>
              </Card>
            ))}
            {sortedModules.length === 0 && (
              <div className="col-span-full rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-med)]/35 px-5 py-12 text-center">
                <p className="text-sm font-semibold text-[color:var(--text)]">No active modules yet.</p>
                <p className="mx-auto mt-1.5 max-w-md text-sm text-[color:var(--muted)]">
                  Create your first module to unlock timetable slots, study files, and AI context.
                </p>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setIsAdding(true)}
                  leftIcon={<Plus className="h-4 w-4" />}
                  className="mt-4"
                >
                  Add first module
                </Button>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4 min-w-0 xl:sticky xl:top-4">
          <Card spotlight={false} className="card-pad bg-[color:var(--surface-low)]">
            <TaskList
              tasks={academicTasks}
              onToggleTask={onToggleTask}
              onAddTask={(title, dueDate) => onAddTask(title, dueDate, ACADEMIC_GENERAL_ID)}
              onEditTask={onEditTask}
              onRemoveTask={onRemoveTask}
              showAddControls={true}
              showTaskGroups={true}
              title="Academic tasks"
            />
          </Card>

          {!hasModules && (
            <Card spotlight={false} className="card-pad bg-[color:var(--surface-low)] border-dashed">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-[color:var(--surface-med)] p-2 text-[color:var(--accent)]">
                  <Calendar className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[color:var(--text)]">Nothing here yet</p>
                  <p className="mt-1 text-sm text-[color:var(--muted)]">
                    Add a module first, then use this view for tasks tied to that course.
                  </p>
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* 4. Add module Modal primitive */}
      <Modal
        isOpen={isAdding}
        onClose={() => setIsAdding(false)}
        title="Add academic space"
        subtitle="Create module"
        maxWidthClassName="max-w-md"
      >
        <form onSubmit={handleAddSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[color:var(--muted)] uppercase tracking-wider">Module Title</label>
            <Input
              required
              autoFocus
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Artificial Intelligence"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[color:var(--muted)] uppercase tracking-wider">Module Code</label>
            <Input
              required
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder="CS-301"
            />
          </div>
          <div>
            <label className="mb-2 block text-xs font-semibold text-[color:var(--muted)] uppercase tracking-wider">Theme Color</label>
            <div className="flex flex-wrap gap-2">
              {(['blue', 'amber', 'emerald', 'purple', 'rose'] as Module['color'][]).map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setNewColor(color)}
                  className={cn(
                    'inline-flex items-center h-9 rounded-full px-4 text-xs font-semibold transition-all duration-150 ease border',
                    newColor === color
                      ? 'bg-[color:var(--accent)] border-[color:var(--accent)] text-[color:var(--on-accent)] shadow-sm'
                      : 'bg-[color:var(--surface-low)] border-[color:var(--border)] text-[color:var(--muted)] hover:text-[color:var(--text)]'
                  )}
                >
                  <span className={cn('mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-middle', COLOR_SWATCH[color])} aria-hidden />
                  {color.charAt(0).toUpperCase() + color.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-2 pt-4">
            <Button type="button" variant="secondary" onClick={() => setIsAdding(false)} className="flex-1">
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="flex-1">
              Create Space
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit module Modal */}
      <Modal
        isOpen={!!editingModuleId}
        onClose={() => setEditingModuleId(null)}
        title="Edit module"
        subtitle="Update module details"
        maxWidthClassName="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!editingModuleId || !editTitle.trim() || !editCode.trim()) return;
            onEditModule && onEditModule(editingModuleId, { title: editTitle.trim(), code: editCode.trim(), color: editColor });
            setEditingModuleId(null);
            setEditTitle('');
            setEditCode('');
            setEditColor('blue');
          }}
          className="space-y-4"
        >
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[color:var(--muted)] uppercase tracking-wider">Module Title</label>
            <Input required autoFocus value={editTitle} onChange={(e) => setEditTitle(e.target.value)} placeholder="Artificial Intelligence" />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[color:var(--muted)] uppercase tracking-wider">Module Code</label>
            <Input required value={editCode} onChange={(e) => setEditCode(e.target.value)} placeholder="CS-301" />
          </div>
          <div>
            <label className="mb-2 block text-xs font-semibold text-[color:var(--muted)] uppercase tracking-wider">Theme Color</label>
            <div className="flex flex-wrap gap-2">
              {(['blue', 'amber', 'emerald', 'purple', 'rose'] as Module['color'][]).map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setEditColor(color)}
                  className={cn(
                    'inline-flex items-center h-9 rounded-full px-4 text-xs font-semibold transition-all duration-150 ease border',
                    editColor === color
                      ? 'bg-[color:var(--accent)] border-[color:var(--accent)] text-[color:var(--on-accent)] shadow-sm'
                      : 'bg-[color:var(--surface-low)] border-[color:var(--border)] text-[color:var(--muted)] hover:text-[color:var(--text)]'
                  )}
                >
                  <span className={cn('mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-middle', COLOR_SWATCH[color])} aria-hidden />
                  {color.charAt(0).toUpperCase() + color.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-2 pt-4">
            <Button type="button" variant="secondary" onClick={() => setEditingModuleId(null)} className="flex-1">
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="flex-1">
              Save changes
            </Button>
          </div>
        </form>
      </Modal>

    </div>
  );
}
