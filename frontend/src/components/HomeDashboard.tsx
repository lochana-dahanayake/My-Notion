import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api';
import {
  BookOpen,
  Calendar,
  ChevronRight,
  CheckSquare,
  FileText,
  History,
  LayoutDashboard,
  Sparkles,
} from 'lucide-react';
import { AppState } from '../types';
import { AI_MODELS } from '../lib/models';
import { RecentPage } from '../lib/recentPage';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { StatCard } from './ui/StatCard';
import { cn } from '../lib/utils';

type PwaInstallState = {
  canInstall: boolean;
  isInstalled: boolean;
  onInstall: () => void | Promise<void>;
};

interface HomeDashboardProps {
  state: AppState;
  recentPage: RecentPage | null;
  onExploreAcademic: () => void;
  onViewPersonal: () => void;
  onAskAi: () => void;
  onOpenRecent?: () => void;
  pwaInstall?: PwaInstallState;
  className?: string;
}

type HealthState = 'checking' | 'ok' | 'degraded' | 'offline';

/** Asks the backend whether it and its database are working. */
function useServiceHealth() {
  const [health, setHealth] = useState<HealthState>('checking');
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const response = await apiFetch('/api/health');
        const data = await response.json().catch(() => null);
        if (!cancelled) setHealth(response.ok && data?.database === 'ok' ? 'ok' : 'degraded');
      } catch {
        if (!cancelled) setHealth('offline');
      }
    };
    void check();
    const timer = window.setInterval(check, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);
  return health;
}

const HEALTH_DISPLAY: Record<HealthState, { label: string; text: string; dot: string }> = {
  checking: { label: 'Checking services…', text: 'text-[color:var(--muted)]', dot: 'bg-[color:var(--muted)]' },
  ok: { label: 'All services online', text: 'text-[color:var(--success-text)]', dot: 'bg-emerald-400 shadow-[0_0_0_3px_rgba(52,211,153,0.15)]' },
  degraded: { label: 'Database unavailable. Changes may not save right now.', text: 'text-[color:var(--warning-text)]', dot: 'bg-amber-300' },
  offline: { label: "Can't reach the server. Check your connection.", text: 'text-[color:var(--danger-text)]', dot: 'bg-rose-400' },
};

export function HomeDashboard({
  state,
  recentPage,
  onExploreAcademic,
  onViewPersonal,
  onAskAi,
  onOpenRecent,
  pwaInstall,
  className,
}: HomeDashboardProps) {
  const documentCount = useMemo(
    () => state.modules.reduce((sum, module) => sum + module.files.length, 0),
    [state.modules]
  );
  const health = useServiceHealth();
  const healthDisplay = HEALTH_DISPLAY[health];
  const isEmptyWorkspace = state.modules.length === 0 && state.tasks.length === 0 && state.events.length === 0;

  const upcomingEventCount = useMemo(() => {
    const now = Date.now();
    const week = now + 7 * 24 * 60 * 60 * 1000;
    return state.events.filter((event) => {
      const start = new Date(event.startTime).getTime();
      return !Number.isNaN(start) && start >= now && start <= week;
    }).length;
  }, [state.events]);

  const stats = [
    {
      label: 'Academic modules',
      value: state.modules.length,
      icon: BookOpen,
    },
    {
      label: 'Documents uploaded',
      value: documentCount,
      icon: FileText,
    },
    {
      label: 'Upcoming events',
      value: upcomingEventCount,
      icon: Calendar,
    },
    {
      label: 'Open tasks',
      value: state.tasks.filter((t) => !t.done).length,
      icon: LayoutDashboard,
    },
  ];

  const quickActions = [
    { label: 'Browse your modules', description: 'Files, study chat and tasks', icon: BookOpen, onClick: onExploreAcademic },
    { label: 'Plan your day', description: 'Personal to-dos and agenda', icon: CheckSquare, onClick: onViewPersonal },
    { label: 'Ask the AI assistant', description: 'Plans, summaries, quick answers', icon: Sparkles, onClick: onAskAi },
  ];

  return (
    <div className={cn('w-full', className)}>
      <div className="mx-auto w-full max-w-[1400px] space-y-5">
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.025em] text-[color:var(--text)] sm:text-[28px]">Home</h1>

        <div className="grid min-h-0 grid-cols-2 gap-3 lg:grid-cols-4">
          {stats.map((stat) => (
            <StatCard key={stat.label} label={stat.label} value={stat.value} icon={stat.icon} />
          ))}
        </div>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <button
            type="button"
            onClick={onOpenRecent}
            disabled={!recentPage || !onOpenRecent}
            className={cn(
              'group flex items-center justify-between gap-4 rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-low)] px-4 py-4 text-left transition-colors duration-150 sm:px-5',
              recentPage && onOpenRecent
                ? 'hover:bg-[color:color-mix(in_srgb,var(--surface-low)_70%,var(--surface-med))]'
                : 'cursor-default'
            )}
          >
            <div className="flex min-w-0 items-center gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[color:var(--surface-med)] text-[color:var(--muted)]">
                <History className="h-[18px] w-[18px]" />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] text-[color:var(--muted)]">Recently visited</p>
                <p className="truncate text-[15px] font-medium text-[color:var(--text)]">{recentPage?.label ?? 'Nothing opened yet'}</p>
                {!recentPage && <p className="mt-0.5 text-[13px] text-[color:var(--muted)]">Open any area and it will show up here.</p>}
              </div>
            </div>
            {recentPage && onOpenRecent && (
              <ChevronRight className="h-4 w-4 shrink-0 text-[color:var(--muted)] transition-transform duration-150 ease-out group-hover:translate-x-0.5" />
            )}
          </button>

          <div className="overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-low)]">
            {quickActions.map((action, index) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.label}
                  type="button"
                  onClick={action.onClick}
                  className={cn(
                    'group flex w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-[color:color-mix(in_srgb,var(--text)_4%,transparent)] sm:px-5',
                    index > 0 && 'border-t border-[color:var(--border)]'
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0 text-[color:var(--accent)]" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-[color:var(--text)]">{action.label}</span>
                    <span className="block truncate text-[13px] text-[color:var(--muted)]">{action.description}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[color:var(--muted)] opacity-60 transition-[transform,opacity] duration-150 ease-out group-hover:translate-x-0.5 group-hover:opacity-100" />
                </button>
              );
            })}
          </div>
        </div>

        {pwaInstall?.canInstall && !pwaInstall.isInstalled && (
          <Card className="px-4 py-4 sm:px-5 bg-[color:var(--surface-low)]">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-[color:var(--text)]">Install My-Notion on your phone</h2>
                <p className="mt-0.5 max-w-2xl text-[13px] text-[color:var(--muted)]">
                  Adds the app to your home screen so it opens like a mobile app.
                </p>
              </div>
              <Button variant="primary" size="sm" onClick={pwaInstall.onInstall}>
                Install app
              </Button>
            </div>
          </Card>
        )}

        <div className="flex flex-col gap-3 rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-low)] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p className={cn('flex items-center gap-2.5 text-sm font-medium', healthDisplay.text)} role="status">
            <span className={cn('h-2 w-2 shrink-0 rounded-full', healthDisplay.dot)} />
            {healthDisplay.label}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {AI_MODELS.map((model) => (
              <span
                key={model.id}
                className="inline-flex items-center gap-1.5 rounded-md border border-[color:var(--border)] bg-[color:var(--surface-med)]/60 px-2 py-1 text-xs text-[color:var(--text)]"
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', health === 'ok' ? 'bg-emerald-400' : 'bg-[color:var(--muted)]')} />
                {model.label}
                <span className="text-[color:var(--muted)]">{model.badge}</span>
              </span>
            ))}
          </div>
        </div>

        {isEmptyWorkspace && (
          <div className="rounded-2xl border border-dashed border-[color:var(--border)] px-4 py-6 sm:px-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-[color:var(--text)]">Your workspace is empty</h2>
                <p className="mt-0.5 max-w-2xl text-[13px] text-[color:var(--muted)]">
                  Add a module, create a task, or ask the AI assistant a question to get going.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" size="sm" onClick={onExploreAcademic}>
                  Start with academics
                </Button>
                <Button variant="secondary" size="sm" onClick={onViewPersonal}>
                  Create a task
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
