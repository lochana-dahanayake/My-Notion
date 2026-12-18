// If VITE_API_URL isn't set, the empty string makes fetch use root-relative
// paths, e.g. `${API_BASE}/api/chat/global` -> `/api/chat/global`.
export const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

const TOKEN_KEY = 'myNotion.auth.token';
const LAST_USER_KEY = 'myNotion.auth.lastUserId';
export const UNAUTHORIZED_EVENT = 'myNotion:unauthorized';

export function getAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage failures
  }
}

/**
 * fetch() for the backend: prefixes API_BASE and sends the session token.
 * A 401 means the session is gone, so the app is told to show sign-in.
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getAuthToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (response.status === 401 && token) {
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
  }
  return response;
}

// Keys holding one person's data on this device (chats, timetable, read
// notifications, last page). They are wiped on sign-out and when a different
// account signs in, so the next person on a shared computer cannot see them.
// Device preferences (theme, sidebar, chat drawer width, model) are kept.
const USER_SCOPED_STORAGE_KEYS = [
  'my_notion_read_notifications',
  'my_notion_timetable_entries',
  'my_notion_recent_page',
  'my_notion_active_module',
  'my_notion_tab',
  'myNotion.globalChats',
  'myNotion.globalChat.activeId',
];

export function clearUserScopedStorage() {
  for (const key of USER_SCOPED_STORAGE_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore storage failures
    }
  }
}

/**
 * Clears the previous person's local data when a different account signs in.
 * The first sign-in on a device keeps what is there (e.g. a timetable made
 * before accounts existed), since it belongs to whoever used this browser.
 */
export function claimDeviceForUser(userId: string) {
  try {
    const previous = localStorage.getItem(LAST_USER_KEY);
    if (previous && previous !== userId) {
      clearUserScopedStorage();
    }
    if (previous !== userId) {
      localStorage.setItem(LAST_USER_KEY, userId);
    }
  } catch {
    // ignore storage failures
  }
}

export function releaseDevice() {
  clearUserScopedStorage();
  try {
    localStorage.removeItem(LAST_USER_KEY);
  } catch {
    // ignore storage failures
  }
}
