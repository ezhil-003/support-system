import { createStore } from '@tanstack/react-store';

const TOKEN_KEY = 'support.token';

interface SessionState {
  token: string | null;
  /** `external`: the token changed in another tab, so the router should react. */
  source: 'self' | 'external';
}

function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage blocked: the session then lasts until reload, which is acceptable.
  }
}

/**
 * The session token lives in a store so React can subscribe to it, and it is
 * mirrored to localStorage. This file is the only place that touches
 * localStorage (docs/06 §5).
 */
export const sessionStore = createStore<
  SessionState,
  {
    setToken: (token: string) => void;
    clearToken: () => void;
    syncFromStorage: () => void;
  }
>({ token: readToken(), source: 'self' }, ({ setState }) => ({
  setToken(token) {
    writeToken(token);
    setState(() => ({ token, source: 'self' }));
  },
  clearToken() {
    writeToken(null);
    setState(() => ({ token: null, source: 'self' }));
  },
  syncFromStorage() {
    setState(() => ({ token: readToken(), source: 'external' }));
  },
}));

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === TOKEN_KEY || event.key === null) {
      sessionStore.actions.syncFromStorage();
    }
  });
}

export const getToken = (): string | null => sessionStore.get().token;
export const setToken = (token: string): void =>
  sessionStore.actions.setToken(token);
export const clearToken = (): void => sessionStore.actions.clearToken();
