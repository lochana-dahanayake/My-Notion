import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Eye, EyeOff, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AntigravityCanvas } from './AntigravityCanvas';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { cn } from '../lib/utils';

type Mode = 'sign-in' | 'sign-up';

export function AuthPage({ onBack }: { onBack?: () => void }) {
  const { signIn, signUp } = useAuth();
  const [mode, setMode] = useState<Mode>('sign-in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    setError(null);

    if (mode === 'sign-up' && password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'sign-in') await signIn(email, password);
      else await signUp(name, email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="landing-scene relative min-h-[100dvh] w-full overflow-y-auto bg-[color:var(--bg-primary)] text-[color:var(--text)]">
      <AntigravityCanvas variant="landing" moduleCodes={[]} />
      <div className="landing-atmosphere pointer-events-none absolute inset-0 z-[1]" aria-hidden>
        <div className="landing-aurora landing-aurora-a" />
        <div className="landing-aurora landing-aurora-b" />
        <div className="landing-vignette" />
      </div>

      <div className="relative z-10 flex min-h-[100dvh] items-center justify-center px-4 py-10">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-[420px] rounded-3xl border border-[color:var(--border)] bg-[color:var(--surface-med)]/90 p-6 shadow-[0_24px_60px_rgba(0,0,0,0.45)] backdrop-blur-md sm:p-8"
        >
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="mb-4 inline-flex items-center gap-1.5 text-xs text-[color:var(--muted)] transition-colors hover:text-[color:var(--text)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
          )}

          <h1 className="font-heading text-2xl font-bold tracking-tight">
            {mode === 'sign-in' ? 'Welcome back' : 'Create your workspace'}
          </h1>
          <p className="mt-1.5 text-sm text-[color:var(--muted)]">
            {mode === 'sign-in'
              ? 'Sign in to open your modules, tasks and chats.'
              : 'Your modules, files and chats are private to your account.'}
          </p>

          <div role="tablist" className="mt-6 grid grid-cols-2 gap-1 rounded-full border border-[color:var(--border)] bg-[color:var(--surface-low)] p-1">
            {(['sign-in', 'sign-up'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={mode === tab}
                onClick={() => switchMode(tab)}
                className={cn(
                  'rounded-full py-2 text-sm font-medium transition-all duration-150',
                  mode === tab
                    ? 'bg-[color:var(--accent)] text-[color:var(--on-accent)] shadow-sm'
                    : 'text-[color:var(--muted)] hover:text-[color:var(--text)]'
                )}
              >
                {tab === 'sign-in' ? 'Sign in' : 'Sign up'}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-3" noValidate>
            {mode === 'sign-up' && (
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-[color:var(--muted)]">Name</span>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  placeholder="What should the assistant call you?"
                  maxLength={80}
                />
              </label>
            )}
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-[color:var(--muted)]">Email</span>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                inputMode="email"
                placeholder="you@example.com"
                required
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-[color:var(--muted)]">Password</span>
              <div className="relative">
                <Input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
                  placeholder={mode === 'sign-up' ? 'At least 8 characters' : 'Your password'}
                  className="pr-11"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-[color:var(--muted)] hover:text-[color:var(--text)]"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>

            {error && (
              <p role="alert" className="rounded-2xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-300">
                {error}
              </p>
            )}

            <Button type="submit" className="mt-2 w-full" isLoading={isSubmitting} disabled={!email || !password}>
              {mode === 'sign-in' ? 'Sign in' : 'Create account'}
            </Button>
          </form>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-[11px] text-[color:var(--muted)]">
            <Lock className="h-3 w-3" /> Only you can see your workspace.
          </p>
        </motion.div>
      </div>
    </div>
  );
}
