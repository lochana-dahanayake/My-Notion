import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  UNAUTHORIZED_EVENT,
  apiFetch,
  claimDeviceForUser,
  getAuthToken,
  releaseDevice,
  setAuthToken,
} from '../lib/api';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

type AuthStatus = 'loading' | 'signed-in' | 'signed-out';

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  resetPassword: (token: string, password: string) => Promise<void>;
  updateName: (name: string) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  signOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function readError(response: Response, fallback: string) {
  try {
    const data = await response.json();
    if (typeof data?.error === 'string') return data.error;
  } catch {
    // not JSON
  }
  return fallback;
}

async function postJson(path: string, body: unknown) {
  try {
    return await apiFetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(() => (getAuthToken() ? 'loading' : 'signed-out'));
  const [user, setUser] = useState<AuthUser | null>(null);

  const finishSignIn = useCallback((token: string, nextUser: AuthUser) => {
    claimDeviceForUser(nextUser.id);
    setAuthToken(token);
    setUser(nextUser);
    setStatus('signed-in');
  }, []);

  const signOut = useCallback(() => {
    setAuthToken(null);
    releaseDevice();
    setUser(null);
    setStatus('signed-out');
  }, []);

  // Restore the session on load.
  useEffect(() => {
    if (!getAuthToken()) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await apiFetch('/api/auth/me');
        if (cancelled) return;
        if (response.ok) {
          const data = await response.json();
          claimDeviceForUser(data.user.id);
          setUser(data.user);
          setStatus('signed-in');
        } else if (response.status === 401) {
          signOut();
        } else {
          // Server/DB hiccup: keep the token, but let the person retry signing in.
          setStatus('signed-out');
        }
      } catch {
        if (!cancelled) setStatus('signed-out');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [signOut]);

  // Any 401 from the API (expired token, deleted account) signs out.
  useEffect(() => {
    const onUnauthorized = () => signOut();
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [signOut]);

  const postAuth = useCallback(
    async (path: string, body: unknown, fallbackError: string) => {
      const response = await postJson(path, body);
      if (!response.ok) throw new Error(await readError(response, fallbackError));
      const data = await response.json();
      finishSignIn(data.token, data.user);
    },
    [finishSignIn]
  );

  const signIn = useCallback(
    (email: string, password: string) => postAuth('/api/auth/login', { email, password }, 'Could not sign in.'),
    [postAuth]
  );
  const signUp = useCallback(
    (email: string, password: string) =>
      postAuth('/api/auth/signup', { email, password }, 'Could not create the account.'),
    [postAuth]
  );
  const requestPasswordReset = useCallback(async (email: string) => {
    const response = await postJson('/api/auth/forgot-password', { email });
    if (!response.ok) throw new Error(await readError(response, 'Could not send the reset email.'));
  }, []);
  const resetPassword = useCallback(
    (token: string, password: string) =>
      postAuth('/api/auth/reset-password', { token, password }, 'Could not reset the password.'),
    [postAuth]
  );

  const updateName = useCallback(async (name: string) => {
    let response: Response;
    try {
      response = await apiFetch('/api/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
    } catch {
      throw new Error('Could not reach the server. Check your connection and try again.');
    }
    if (!response.ok) throw new Error(await readError(response, 'Could not update your name.'));
    const data = await response.json();
    setUser(data.user);
  }, []);

  const changePassword = useCallback(
    (currentPassword: string, newPassword: string) =>
      postAuth('/api/auth/change-password', { currentPassword, newPassword }, 'Could not change the password.'),
    [postAuth]
  );

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, signIn, signUp, requestPasswordReset, resetPassword, updateName, changePassword, signOut }),
    [status, user, signIn, signUp, requestPasswordReset, resetPassword, updateName, changePassword, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
