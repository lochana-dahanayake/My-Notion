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
  signUp: (name: string, email: string, password: string) => Promise<void>;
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
      let response: Response;
      try {
        response = await apiFetch(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      } catch {
        throw new Error('Could not reach the server. Check your connection and try again.');
      }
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
    (name: string, email: string, password: string) =>
      postAuth('/api/auth/signup', { name, email, password }, 'Could not create the account.'),
    [postAuth]
  );

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, signIn, signUp, signOut }),
    [status, user, signIn, signUp, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
