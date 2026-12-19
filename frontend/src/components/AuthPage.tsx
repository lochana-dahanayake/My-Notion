import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Lock, MailCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AntigravityCanvas } from './AntigravityCanvas';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { cn } from '../lib/utils';

type Mode = 'sign-in' | 'sign-up' | 'forgot';

const MIN_PASSWORD = 8;

// Same rule as the server: local@domain.tld with a 2+ letter TLD.
const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}$/i;

export function isValidEmail(value: string) {
  const email = value.trim();
  if (email.length > 254 || !EMAIL_RE.test(email)) return false;
  const local = email.split('@')[0];
  return local.length <= 64 && !local.startsWith('.') && !local.endsWith('.') && !local.includes('..');
}

// Frequent misspellings of popular email domains.
const DOMAIN_TYPOS: Record<string, string> = {
  'gmial.com': 'gmail.com',
  'gmai.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gamil.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'yahooo.com': 'yahoo.com',
  'yaho.com': 'yahoo.com',
  'yahoo.co': 'yahoo.com',
  'hotmial.com': 'hotmail.com',
  'hotmai.com': 'hotmail.com',
  'hotmail.co': 'hotmail.com',
  'outlok.com': 'outlook.com',
  'outlook.co': 'outlook.com',
  'iclod.com': 'icloud.com',
};

function suggestEmail(value: string) {
  const [local, domain] = value.trim().toLowerCase().split('@');
  if (!local || !domain) return null;
  const fixed = DOMAIN_TYPOS[domain];
  return fixed ? `${local}@${fixed}` : null;
}

function errorMessage(err: unknown) {
  return err instanceof Error ? err.message : 'Something went wrong.';
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

function AuthShell({ children, onBack }: { children: ReactNode; onBack?: () => void }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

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
          initial={{ opacity: 0, y: 8, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.4, ease: [0.23, 1, 0.32, 1] }}
          className="w-full max-w-[400px] rounded-[20px] border border-[color:var(--border)] bg-[color:var(--surface-med)]/92 p-6 shadow-[0_32px_80px_-20px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.05)] backdrop-blur-xl sm:p-7"
        >
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="-ml-1.5 mb-4 inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-xs text-[color:var(--muted)] transition-colors hover:bg-[color:color-mix(in_srgb,var(--text)_6%,transparent)] hover:text-[color:var(--text)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back
            </button>
          )}
          {children}
          <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-[color:var(--muted)] opacity-80">
            <Lock className="h-3 w-3" /> Only you can see your workspace.
          </p>
        </motion.div>
      </div>
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  children,
  action,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[13px] font-medium text-[color:var(--muted)]">
        <label htmlFor={id}>{label}</label>
        {action}
      </div>
      {children}
      {hint && <div className="mt-1.5 text-xs leading-relaxed">{hint}</div>}
    </div>
  );
}

function PasswordInput({
  id,
  value,
  onChange,
  show,
  onToggleShow,
  autoComplete,
  placeholder,
  invalid,
  describedBy,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  show: boolean;
  onToggleShow: () => void;
  autoComplete: string;
  placeholder: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  return (
    <div className="relative">
      <Input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        placeholder={placeholder}
        className="pr-11"
        error={invalid}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        maxLength={128}
        required
      />
      <button
        type="button"
        onClick={onToggleShow}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-[color:var(--muted)] hover:text-[color:var(--text)]"
        aria-label={show ? 'Hide password' : 'Show password'}
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}

function ErrorAlert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-[10px] border border-rose-500/25 bg-rose-500/10 px-3 py-2.5 text-[13px] leading-relaxed text-[color:var(--danger-text)]">
      {children}
    </p>
  );
}

/** Live checks for a new password and its confirmation. */
function useNewPassword() {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const tooShort = password.length > 0 && password.length < MIN_PASSWORD;
  const mismatch = confirm.length > 0 && confirm !== password;
  const problem =
    password.length < MIN_PASSWORD
      ? `Password must be at least ${MIN_PASSWORD} characters.`
      : password !== confirm
        ? "Passwords don't match."
        : null;
  return { password, setPassword, confirm, setConfirm, show, setShow, tooShort, mismatch, problem };
}

function NewPasswordFields({ state, labels }: { state: ReturnType<typeof useNewPassword>; labels: [string, string] }) {
  const lengthId = useId();
  const matchId = useId();
  const passwordId = useId();
  const confirmId = useId();
  return (
    <>
      <Field
        id={passwordId}
        label={labels[0]}
        hint={
          <span id={lengthId} className={state.tooShort ? 'text-[color:var(--danger-text)]' : 'text-[color:var(--muted)]'}>
            At least {MIN_PASSWORD} characters.
          </span>
        }
      >
        <PasswordInput
          id={passwordId}
          value={state.password}
          onChange={state.setPassword}
          show={state.show}
          onToggleShow={() => state.setShow((v) => !v)}
          autoComplete="new-password"
          placeholder="Create a password"
          invalid={state.tooShort}
          describedBy={lengthId}
        />
      </Field>
      <Field
        id={confirmId}
        label={labels[1]}
        hint={
          state.mismatch ? (
            <span id={matchId} className="text-[color:var(--danger-text)]">
              Passwords don't match.
            </span>
          ) : state.confirm && state.confirm === state.password ? (
            <span id={matchId} className="inline-flex items-center gap-1 text-[color:var(--success-text)]">
              <CheckCircle2 className="h-3 w-3" /> Passwords match.
            </span>
          ) : undefined
        }
      >
        <PasswordInput
          id={confirmId}
          value={state.confirm}
          onChange={state.setConfirm}
          show={state.show}
          onToggleShow={() => state.setShow((v) => !v)}
          autoComplete="new-password"
          placeholder="Type it again"
          invalid={state.mismatch}
          describedBy={state.confirm ? matchId : undefined}
        />
      </Field>
    </>
  );
}

function EmailField({ email, setEmail, touched, onBlur }: { email: string; setEmail: (v: string) => void; touched: boolean; onBlur: () => void }) {
  const hintId = useId();
  const inputId = useId();
  const invalid = touched && email.trim().length > 0 && !isValidEmail(email);
  const suggestion = isValidEmail(email) ? suggestEmail(email) : null;
  return (
    <Field
      id={inputId}
      label="Email"
      hint={
        invalid ? (
          <span id={hintId} className="text-[color:var(--danger-text)]">
            Enter a valid email address, like name@example.com.
          </span>
        ) : suggestion ? (
          <span id={hintId} className="text-[color:var(--warning-text)]">
            Did you mean{' '}
            <button type="button" className="font-semibold underline underline-offset-2" onClick={() => setEmail(suggestion)}>
              {suggestion}
            </button>
            ?
          </span>
        ) : undefined
      }
    >
      <Input
        id={inputId}
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        onBlur={onBlur}
        autoComplete="email"
        inputMode="email"
        placeholder="you@example.com"
        error={invalid}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid || suggestion ? hintId : undefined}
        maxLength={254}
        required
      />
    </Field>
  );
}

// ---------------------------------------------------------------------------
// Sign in / sign up / forgot password
// ---------------------------------------------------------------------------

export function AuthPage({ onBack }: { onBack?: () => void }) {
  const { signIn, signUp, requestPasswordReset } = useAuth();
  const [mode, setMode] = useState<Mode>('sign-in');
  const [email, setEmail] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const newPassword = useNewPassword();
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);
  const signInPasswordId = useId();

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    setEmailTouched(false);
    setResetSentTo(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    setError(null);
    setEmailTouched(true);

    const trimmedEmail = email.trim();
    if (!isValidEmail(trimmedEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (mode === 'sign-up' && newPassword.problem) {
      setError(newPassword.problem);
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'sign-in') {
        await signIn(trimmedEmail, password);
        return; // the app switches to the workspace
      }
      if (mode === 'sign-up') {
        await signUp(trimmedEmail, newPassword.password);
        return;
      }
      await requestPasswordReset(trimmedEmail);
      setResetSentTo(trimmedEmail);
    } catch (err) {
      setError(errorMessage(err));
    }
    setIsSubmitting(false);
  };

  if (mode === 'forgot') {
    return (
      <AuthShell onBack={() => switchMode('sign-in')}>
        <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
        {resetSentTo ? (
          <div className="mt-5 space-y-4">
            <div className="flex gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-3 text-sm leading-relaxed text-[color:var(--success-text)]">
              <MailCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                If an account exists for <span className="font-semibold">{resetSentTo}</span>, we've sent it a link to reset your
                password. The link expires in 1 hour. Check your spam folder if you don't see it.
              </p>
            </div>
            <Button type="button" variant="secondary" className="w-full" onClick={() => switchMode('sign-in')}>
              Back to sign in
            </Button>
            <button
              type="button"
              onClick={() => setResetSentTo(null)}
              className="block w-full text-center text-xs text-[color:var(--muted)] underline-offset-2 hover:text-[color:var(--text)] hover:underline"
            >
              Didn't get it? Send another link
            </button>
          </div>
        ) : (
          <>
            <p className="mt-1.5 text-sm text-[color:var(--muted)]">
              Enter the email you signed up with and we'll send you a link to choose a new password.
            </p>
            <form onSubmit={handleSubmit} className="mt-6 space-y-3" noValidate>
              <EmailField email={email} setEmail={setEmail} touched={emailTouched} onBlur={() => setEmailTouched(true)} />
              {error && <ErrorAlert>{error}</ErrorAlert>}
              <Button type="submit" className="mt-2 w-full" isLoading={isSubmitting} disabled={!email.trim()}>
                Send reset link
              </Button>
            </form>
          </>
        )}
      </AuthShell>
    );
  }

  const signUpReady = isValidEmail(email) && !newPassword.problem;

  return (
    <AuthShell onBack={onBack}>
      <h1 className="text-2xl font-semibold tracking-tight">
        {mode === 'sign-in' ? 'Welcome back' : 'Create your workspace'}
      </h1>
      <p className="mt-1.5 text-sm text-[color:var(--muted)]">
        {mode === 'sign-in'
          ? 'Sign in to open your modules, tasks and chats.'
          : 'Your modules, files and chats are private to your account.'}
      </p>

      <div role="tablist" className="mt-6 grid grid-cols-2 gap-0.5 rounded-[10px] border border-[color:var(--border)] bg-[color:var(--surface-low)] p-[3px]">
        {(['sign-in', 'sign-up'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={mode === tab}
            onClick={() => switchMode(tab)}
            className={cn(
              'h-8 rounded-[7px] text-[13px] font-medium transition-colors duration-150',
              mode === tab
                ? 'border border-[color:var(--border)] bg-[color:var(--surface-high)] text-[color:var(--text)] shadow-[0_1px_2px_rgba(0,0,0,0.2)]'
                : 'text-[color:var(--muted)] hover:text-[color:var(--text)]'
            )}
          >
            {tab === 'sign-in' ? 'Sign in' : 'Sign up'}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="mt-6 space-y-3" noValidate>
        <EmailField email={email} setEmail={setEmail} touched={emailTouched} onBlur={() => setEmailTouched(true)} />

        {mode === 'sign-in' ? (
          <Field
            id={signInPasswordId}
            label="Password"
            action={
              <button
                type="button"
                onClick={() => switchMode('forgot')}
                className="font-medium text-[color:var(--accent)] underline-offset-2 hover:underline"
              >
                Forgot password?
              </button>
            }
          >
            <PasswordInput
              id={signInPasswordId}
              value={password}
              onChange={setPassword}
              show={showPassword}
              onToggleShow={() => setShowPassword((v) => !v)}
              autoComplete="current-password"
              placeholder="Your password"
            />
          </Field>
        ) : (
          <NewPasswordFields state={newPassword} labels={['Password', 'Confirm password']} />
        )}

        {error && <ErrorAlert>{error}</ErrorAlert>}

        <Button
          type="submit"
          className="mt-2 w-full"
          isLoading={isSubmitting}
          disabled={mode === 'sign-in' ? !email.trim() || !password : !signUpReady}
        >
          {mode === 'sign-in' ? 'Sign in' : 'Create account'}
        </Button>
      </form>
    </AuthShell>
  );
}

// ---------------------------------------------------------------------------
// Reset password (opened from the emailed link)
// ---------------------------------------------------------------------------

export function ResetPasswordPage({ token, onCancel, onDone }: { token: string; onCancel: () => void; onDone: () => void }) {
  const { resetPassword } = useAuth();
  const newPassword = useNewPassword();
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    setError(null);
    if (newPassword.problem) {
      setError(newPassword.problem);
      return;
    }
    setIsSubmitting(true);
    try {
      await resetPassword(token, newPassword.password);
      onDone(); // signed in: the app opens the workspace
    } catch (err) {
      setError(errorMessage(err));
      setIsSubmitting(false);
    }
  };

  return (
    <AuthShell onBack={onCancel}>
      <h1 className="text-2xl font-semibold tracking-tight">Choose a new password</h1>
      <p className="mt-1.5 text-sm text-[color:var(--muted)]">
        After you save it, you'll be signed in here and signed out everywhere else.
      </p>
      <form onSubmit={handleSubmit} className="mt-6 space-y-3" noValidate>
        <NewPasswordFields state={newPassword} labels={['New password', 'Confirm new password']} />
        {error && <ErrorAlert>{error}</ErrorAlert>}
        <Button type="submit" className="mt-2 w-full" isLoading={isSubmitting} disabled={Boolean(newPassword.problem)}>
          Save new password
        </Button>
      </form>
    </AuthShell>
  );
}
