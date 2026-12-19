import { useState, type FormEvent } from 'react';
import { Check, KeyRound, LogOut, Pencil } from 'lucide-react';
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
        kind === 'error' ? 'border-rose-500/25 bg-rose-500/10 text-[color:var(--danger-text)]' : 'border-emerald-500/25 bg-emerald-500/10 text-[color:var(--success-text)]'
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
    <Card className="card-pad bg-[color:var(--surface-low)]">
      <p className="eyebrow mb-3">Account</p>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[color:color-mix(in_srgb,var(--accent)_22%,var(--surface-high))] text-base font-semibold text-[color:var(--text)] ring-1 ring-inset ring-white/10" aria-hidden>
            {(user.name.trim()[0] || user.email[0] || '?').toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
          {isEditingName ? (
            <form onSubmit={saveName} className="mt-2 max-w-sm space-y-2">
              <label htmlFor="settings-name" className="block text-[13px] font-medium text-[color:var(--muted)]">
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
            <div className="flex items-center gap-1.5">
              <h2 className="truncate text-[17px] font-semibold text-[color:var(--text)]">{user.name}</h2>
              <button
                type="button"
                onClick={() => {
                  setName(user.name);
                  setIsEditingName(true);
                }}
                className="icon-btn h-7 w-7 rounded-md text-[color:var(--muted)] hover:bg-[color:var(--surface-med)] hover:text-[color:var(--text)]"
                aria-label="Edit your name"
                title="Edit your name"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <p className="truncate text-[13px] text-[color:var(--muted)]">{user.email}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 self-start sm:self-center">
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
        <form onSubmit={savePassword} className="mt-5 max-w-sm space-y-3.5 border-t border-[color:var(--border)] pt-5" noValidate>
          <div>
            <div className="mb-1.5 flex items-baseline justify-between gap-3">
              <label htmlFor="settings-current-password" className="block text-[13px] font-medium text-[color:var(--muted)]">Current password</label>
              <button
                type="button"
                onClick={sendResetLink}
                disabled={isSendingReset}
                className="text-[13px] font-medium text-[color:var(--accent)] underline-offset-2 hover:underline disabled:opacity-60"
              >
                {isSendingReset ? 'Sending…' : 'Forgot your password?'}
              </button>
            </div>
            <Input id="settings-current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} maxLength={128} />
          </div>
          {resetNotice && <Notice kind={resetNotice.kind}>{resetNotice.text}</Notice>}
          <div>
            <label htmlFor="settings-new-password" className="mb-1.5 block text-[13px] font-medium text-[color:var(--muted)]">New password <span className="font-normal opacity-70">· at least 8 characters</span></label>
            <Input id="settings-new-password" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} maxLength={128} />
          </div>
          <div>
            <label htmlFor="settings-confirm-password" className="mb-1.5 block text-[13px] font-medium text-[color:var(--muted)]">Confirm new password</label>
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
          <div className="flex gap-2 pt-1">
            <Button type="submit" isLoading={isSavingPassword} disabled={!currentPassword || !newPassword || !confirmPassword}>
              Save new password
            </Button>
            <Button
              type="button"
              variant="ghost"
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
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'pressable group relative w-full overflow-hidden rounded-xl border p-3 text-left transition-[border-color,box-shadow,background-color] duration-150 sm:p-3.5',
        'bg-[color:var(--surface-med)]/50',
        isActive
          ? 'border-[color:var(--accent)] shadow-[0_0_0_1px_var(--accent)]'
          : 'border-[color:var(--border)] hover:border-[color:color-mix(in_srgb,var(--text)_20%,transparent)]'
      )}
      aria-pressed={isActive}
      aria-label={`Apply ${theme.name} theme`}
    >
      <div className="relative space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-[color:var(--text)]">{theme.name}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-[color:var(--muted)]">{theme.description}</p>
          </div>
          {isActive && (
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[color:var(--accent)] text-[color:var(--on-accent)]">
              <Check className="h-3 w-3" strokeWidth={3} />
            </span>
          )}
        </div>

        <div className="flex overflow-hidden rounded-lg ring-1 ring-inset ring-white/10">
          {[c1, c2, c3, c4].map((color, i) => (
            <span
              key={i}
              className="h-7 flex-1"
              style={{ background: color }}
            />
          ))}
        </div>

      </div>
    </button>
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

      <div className="space-y-4">
        <AccountCard user={user} onSignOut={onSignOut} />

        <Card className="card-pad bg-[color:var(--surface-low)]">
          <div className="mb-4">
            <p className="eyebrow">Appearance</p>
            <p className="mt-1 text-[13px] text-[color:var(--muted)]">Themes change colors only and apply instantly.</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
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
      </div>
    </div>
  );
}
