import { useState, type FormEvent } from 'react';
import { Check, KeyRound, LogOut, Pencil } from 'lucide-react';
import { motion } from 'motion/react';
import { useTheme } from '../context/ThemeContext';
import type { ThemeDefinition, ThemeId } from '../lib/themes/types';
import { Card } from './ui/Card';
import { SectionHeader } from './ui/SectionHeader';
import { cn } from '../lib/utils';
import { useAuth, type AuthUser } from '../context/AuthContext';
import { Button } from './ui/Button';
import { Input } from './ui/Input';

function Notice({ kind, children }: { kind: 'error' | 'success'; children: string }) {
  return (
    <p
      role={kind === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-xl border px-3 py-2 text-xs',
        kind === 'error' ? 'border-rose-500/25 bg-rose-500/10 text-rose-300' : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
      )}
    >
      {children}
    </p>
  );
}

function AccountCard({ user, onSignOut }: { user: AuthUser; onSignOut: () => void }) {
  const { updateName, changePassword, requestPasswordReset } = useAuth();
  const [isEditingName, setIsEditingName] = useState(false);
  const [name, setName] = useState(user.name);
  const [nameError, setNameError] = useState<string | null>(null);
  const [isSavingName, setIsSavingName] = useState(false);

  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [resetNotice, setResetNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const sendResetLink = async () => {
    setIsSendingReset(true);
    setResetNotice(null);
    try {
      await requestPasswordReset(user.email);
      setResetNotice({
        kind: 'success',
        text: `We sent a reset link to ${user.email}. It works for one hour; check your spam folder if you don't see it.`,
      });
    } catch (err) {
      setResetNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Could not send the reset email.' });
    }
    setIsSendingReset(false);
  };

  const saveName = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setNameError('Enter a name.');
      return;
    }
    setIsSavingName(true);
    setNameError(null);
    try {
      await updateName(name.trim());
      setIsEditingName(false);
    } catch (err) {
      setNameError(err instanceof Error ? err.message : 'Could not update your name.');
    }
    setIsSavingName(false);
  };

  const savePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSaved(false);
    if (newPassword.length < 8) {
      setPasswordError('The new password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("The new passwords don't match.");
      return;
    }
    setIsSavingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setIsChangingPassword(false);
      setPasswordSaved(true);
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Could not change the password.');
    }
    setIsSavingPassword(false);
  };

  return (
    <Card spotlight={false} className="card-pad border border-[color:var(--border)] bg-[color:var(--surface-low)]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-[color:var(--muted)]">Account</p>
          {isEditingName ? (
            <form onSubmit={saveName} className="mt-2 max-w-sm space-y-2">
              <label htmlFor="settings-name" className="block text-xs font-medium text-[color:var(--muted)]">
                Your name (the AI assistant uses it)
              </label>
              <Input id="settings-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus />
              {nameError && <Notice kind="error">{nameError}</Notice>}
              <div className="flex gap-2">
                <Button type="submit" size="sm" isLoading={isSavingName}>Save</Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setName(user.name);
                    setNameError(null);
                    setIsEditingName(false);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <div className="mt-1 flex items-center gap-2">
              <h2 className="truncate font-heading text-xl font-semibold text-[color:var(--text)]">{user.name}</h2>
              <button
                type="button"
                onClick={() => {
                  setName(user.name);
                  setIsEditingName(true);
                }}
                className="rounded-lg p-1.5 text-[color:var(--muted)] hover:bg-[color:var(--surface-med)] hover:text-[color:var(--text)]"
                aria-label="Edit your name"
                title="Edit your name"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <p className="mt-0.5 truncate text-sm text-[color:var(--muted)]">{user.email}</p>
        </div>
        <div className="flex flex-wrap gap-2 self-start">
          {!isChangingPassword && (
            <Button
              variant="secondary"
              onClick={() => {
                setPasswordSaved(false);
                setIsChangingPassword(true);
              }}
              leftIcon={<KeyRound className="h-4 w-4" />}
            >
              Change password
            </Button>
          )}
          <Button variant="danger" onClick={onSignOut} leftIcon={<LogOut className="h-4 w-4" />}>
            Sign out
          </Button>
        </div>
      </div>

      {passwordSaved && (
        <div className="mt-4 max-w-sm">
          <Notice kind="success">Password changed. You were signed out on your other devices.</Notice>
        </div>
      )}

      {isChangingPassword && (
        <form onSubmit={savePassword} className="mt-5 max-w-sm space-y-3 border-t border-[color:var(--border)] pt-5" noValidate>
          <div>
            <div className="mb-1.5 flex items-baseline justify-between gap-3">
              <label htmlFor="settings-current-password" className="block text-xs font-medium text-[color:var(--muted)]">Current password</label>
              <button
                type="button"
                onClick={sendResetLink}
                disabled={isSendingReset}
                className="text-xs font-medium text-[color:var(--accent)] hover:underline disabled:opacity-60"
              >
                {isSendingReset ? 'Sending…' : 'Forgot your password?'}
              </button>
            </div>
            <Input id="settings-current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} maxLength={128} />
          </div>
          {resetNotice && <Notice kind={resetNotice.kind}>{resetNotice.text}</Notice>}
          <div>
            <label htmlFor="settings-new-password" className="mb-1.5 block text-xs font-medium text-[color:var(--muted)]">New password (at least 8 characters)</label>
            <Input id="settings-new-password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} maxLength={128} />
          </div>
          <div>
            <label htmlFor="settings-confirm-password" className="mb-1.5 block text-xs font-medium text-[color:var(--muted)]">Confirm new password</label>
            <Input
              id="settings-confirm-password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              maxLength={128}
              error={confirmPassword.length > 0 && confirmPassword !== newPassword}
            />
          </div>
          {passwordError && <Notice kind="error">{passwordError}</Notice>}
          <div className="flex gap-2">
            <Button type="submit" isLoading={isSavingPassword} disabled={!currentPassword || !newPassword || !confirmPassword}>
              Save new password
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setIsChangingPassword(false);
                setPasswordError(null);
                setResetNotice(null);
                setCurrentPassword('');
                setNewPassword('');
                setConfirmPassword('');
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

function ThemePreviewCard({
  theme,
  isActive,
  onSelect,
}: {
  theme: ThemeDefinition;
  isActive: boolean;
  onSelect: () => void;
}) {
  const [c1, c2, c3, c4] = theme.preview;

  return (
    <motion.button
      type="button"
      onClick={onSelect}
      whileHover={{ y: -3 }}
      whileTap={{ scale: 0.98 }}
      transition={{ duration: 0.18, ease: [0.32, 0.72, 0, 1] }}
      className={cn(
        'group relative w-full overflow-hidden rounded-2xl border p-3 sm:p-4 text-left transition-all duration-200 ease',
        'bg-[color:var(--surface-low)]/80 backdrop-blur-md',
        isActive
          ? 'border-[color:var(--accent)] shadow-[0_0_0_1px_var(--accent),0_12px_40px_var(--glow)]'
          : 'border-[color:var(--border)] hover:border-[color:var(--border-focus)] hover:shadow-[0_8px_28px_var(--glow)]'
      )}
      aria-pressed={isActive}
      aria-label={`Apply ${theme.name} theme`}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          background: `radial-gradient(circle at 20% 0%, ${c3}33, transparent 55%), radial-gradient(circle at 100% 100%, ${c4}22, transparent 50%)`,
        }}
      />

      <div className="relative z-10 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-heading text-sm font-semibold text-[color:var(--text)]">{theme.name}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-[color:var(--muted)]">{theme.description}</p>
          </div>
          {isActive && (
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[color:var(--accent)] text-[color:var(--on-accent)] shadow-[0_0_16px_var(--glow)]">
              <Check className="h-3.5 w-3.5" strokeWidth={3} />
            </span>
          )}
        </div>

        <div className="flex gap-1.5">
          {[c1, c2, c3, c4].map((color, i) => (
            <span
              key={i}
              className="h-8 flex-1 rounded-lg border border-white/10 shadow-inner"
              style={{ background: color }}
            />
          ))}
        </div>

        <div
          className="h-10 rounded-xl border border-[color:var(--border)] px-3 flex items-center gap-2"
          style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}
        >
          <span className="h-2 w-2 rounded-full" style={{ background: c3, boxShadow: `0 0 8px ${c3}` }} />
          <span className="h-1.5 flex-1 rounded-full bg-white/10" />
          <span className="h-4 w-10 rounded-md" style={{ background: `linear-gradient(90deg, ${c3}, ${c4})` }} />
        </div>
      </div>
    </motion.button>
  );
}

export function SettingsPage({ user, onSignOut }: { user: AuthUser; onSignOut: () => void }) {

  const { themeId, setTheme, themes } = useTheme();

  return (
    <div className="text-[color:var(--text)]">
      <SectionHeader
        category="Workspace"
        title="Settings"
        subtitle="Pick a theme and keep moving."
      />

      <div className="space-y-6">
        <AccountCard user={user} onSignOut={onSignOut} />

        <Card spotlight={false} className="card-pad border border-[color:var(--border)] bg-[color:var(--surface-low)]">
          <div className="mb-5 border-b border-[color:var(--border)] pb-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-[color:var(--muted)]">
              Appearance
            </p>
            <h2 className="mt-1 font-heading text-xl font-semibold text-[color:var(--text)]">Themes</h2>
            <p className="mt-1 text-sm text-[color:var(--muted)]">Theme changes apply instantly.</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {themes.map((theme) => (
              <ThemePreviewCard
                key={theme.id}
                theme={theme}
                isActive={themeId === theme.id}
                onSelect={() => setTheme(theme.id as ThemeId)}
              />
            ))}
          </div>
        </Card>

        <Card spotlight={false} className="card-pad border border-[color:var(--border)] bg-[color:var(--surface-low)]/60">
          <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-[color:var(--muted)]">
            About themes
          </p>
          <p className="mt-2 text-sm leading-relaxed text-[color:var(--muted)]">Themes update color only. Layout and interactions stay the same.</p>
        </Card>
      </div>
    </div>
  );
}
