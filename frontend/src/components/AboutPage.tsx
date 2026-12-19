import { ArrowUpRight, CheckCircle2, Github, Globe, Sparkles, Target } from 'lucide-react';
import { cn } from '../lib/utils';
import { Card } from './ui/Card';
import { SectionHeader } from './ui/SectionHeader';

const profileLinks = [
  {
    id: 'github',
    title: 'GitHub',
    subtitle: 'Project code.',
    href: 'https://github.com/lochana-dahanayake',
    icon: Github,
    cta: 'Open repo',
  },
  {
    id: 'portfolio',
    title: 'Portfolio',
    subtitle: 'Other work.',
    href: 'https://lochana-dahanayake.me/',
    icon: Globe,
    cta: 'Visit site',
  },
] as const;

const projectTraits = ['Modules, tasks, and schedule in one place.', 'An AI assistant for quick help.', 'Themes that stay out of the way.'] as const;

const nextIdeas = ['Weekly recap cards.', 'Deadline warnings.', 'Keyboard-first launcher.'] as const;

const gettingStartedSteps = [
  'Create your first module in Academic.',
  'Add one task with a due date in Personal or Academic Tasks.',
  'Set one calendar event with a reminder.',
  'Use the global AI chat for quick planning or status checks.',
] as const;

export function AboutPage() {
  return (
    <div className="text-[color:var(--text)]">
      <SectionHeader category="Workspace" title="About" subtitle="What this app does and where to find the code." />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
        <div className="space-y-4">
          <Card className="card-pad bg-[color:var(--surface-low)]">
            <h2 className="text-[17px] font-semibold text-[color:var(--text)]">What this app does</h2>
            <p className="mt-1.5 max-w-[60ch] text-sm leading-relaxed text-[color:var(--muted)]">
              My-Notion keeps modules, tasks, calendar, and AI together. Less switching, more focus.
            </p>

            <div className="mt-5 grid gap-5 border-t border-[color:var(--border)] pt-5 sm:grid-cols-2">
              <div>
                <p className="eyebrow">AI helps with</p>
                <ul className="mt-2 space-y-1.5 text-sm text-[color:var(--text)]">
                  {['Summaries', 'Study plans', 'Quick answers'].map((item) => (
                    <li key={item} className="flex items-center gap-2">
                      <Sparkles className="h-3.5 w-3.5 shrink-0 text-[color:var(--accent)]" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="eyebrow">Why use it</p>
                <ul className="mt-2 space-y-1.5 text-sm text-[color:var(--text)]">
                  {projectTraits.map((trait) => (
                    <li key={trait} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-[3px] h-3.5 w-3.5 shrink-0 text-[color:var(--muted)]" />
                      <span>{trait}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Card>

          <Card className="card-pad bg-[color:var(--surface-low)]">
            <h2 className="text-[15px] font-semibold text-[color:var(--text)]">Getting started</h2>
            <ol className="mt-3 space-y-0.5">
              {gettingStartedSteps.map((step, index) => (
                <li key={step} className="flex items-start gap-3 py-1.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[color:var(--border)] bg-[color:var(--surface-med)] text-[11px] font-medium tabular-nums text-[color:var(--muted)]">
                    {index + 1}
                  </span>
                  <p className="text-sm text-[color:var(--text)]">{step}</p>
                </li>
              ))}
            </ol>
            <p className="mt-3 border-t border-[color:var(--border)] pt-3 text-[13px] text-[color:var(--muted)]">
              Notifications come from tasks, events and timetable reminders. Once you mark one read, it stays read on every device.
            </p>
          </Card>
        </div>

        <div className="space-y-4">
          <div className="overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-low)]">
            {profileLinks.map((item, index) => {
              const Icon = item.icon;
              return (
                <a
                  key={item.id}
                  href={item.href}
                  target="_blank"
                  rel="noreferrer"
                  className={cn(
                    'group flex items-center gap-3 px-4 py-3.5 transition-colors duration-150 hover:bg-[color:color-mix(in_srgb,var(--text)_4%,transparent)]',
                    index > 0 && 'border-t border-[color:var(--border)]'
                  )}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[color:var(--border)] bg-[color:var(--surface-med)] text-[color:var(--text)]">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-[color:var(--text)]">{item.title}</span>
                    <span className="block text-[13px] text-[color:var(--muted)]">{item.subtitle}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[color:var(--muted)] transition-colors group-hover:text-[color:var(--text)]">
                    {item.cta}
                    <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-150 ease-out group-hover:-translate-y-px group-hover:translate-x-px" />
                  </span>
                </a>
              );
            })}
          </div>

          <Card className="card-pad bg-[color:var(--surface-low)]">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-[color:var(--text)]">
              <Target className="h-4 w-4 text-[color:var(--muted)]" />
              Coming next
            </h2>
            <ul className="mt-2.5 space-y-1.5 text-sm text-[color:var(--muted)]">
              {nextIdeas.map((idea) => (
                <li key={idea} className="flex items-center gap-2">
                  <span className="h-1 w-1 shrink-0 rounded-full bg-[color:var(--muted)]" />
                  {idea}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default AboutPage;
