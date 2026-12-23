import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { GenexProviderId, GenexProviderInfo } from '../auth/types';
import { goToAuthPage, isAuthPath, leaveAuthPage, oauthReturnTo, readReturnToFromSearch } from '../auth/routing';

export type { GenexProviderId, GenexProviderInfo };

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  providerId: string;
  providerIds: string[];
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  providers: GenexProviderInfo[];
  authActionLoading: GenexProviderId | null;
  error: string | null;
  clearError: () => void;
  isAuthModalOpen: boolean;
  /** Bumps when the server-side login cookie changes. */
  sessionEpoch: number;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  openAuthPage: (returnTo?: string) => void;
  signInWithProvider: (id: GenexProviderId) => Promise<void>;
  completeTelegram: (payload: Record<string, unknown>) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readAuthUser(value: any): AuthUser | null {
  if (!value || typeof value.uid !== 'string' || !value.uid) return null;
  return {
    uid: value.uid,
    email: typeof value.email === 'string' ? value.email : null,
    displayName: typeof value.displayName === 'string' ? value.displayName : null,
    photoURL: typeof value.photoURL === 'string' ? value.photoURL : null,
    providerId: typeof value.providerId === 'string' ? value.providerId : 'genex',
    providerIds: Array.isArray(value.providerIds) ? value.providerIds.filter((id: unknown) => typeof id === 'string') : [],
  };
}

async function readJson(response: Response): Promise<any> {
  return response.json().catch(() => null);
}

function clearAuthQuery(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('genex_login') && !url.searchParams.has('genex_error') && !url.searchParams.has('genex_token')) return;
    url.searchParams.delete('genex_login');
    url.searchParams.delete('genex_error');
    url.searchParams.delete('genex_token');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // A malformed URL must not stop the app.
  }
}

function loadGoogleScript(): Promise<void> {
  if ((window as any).google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-genex-google]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Google sign-in could not load.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.genexGoogle = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Google sign-in could not load.'));
    document.head.appendChild(script);
  });
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [providers, setProviders] = useState<GenexProviderInfo[]>([]);
  const [authActionLoading, setAuthActionLoading] = useState<GenexProviderId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const googleCallbackRef = useRef<((response: { credential?: string }) => void) | null>(null);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const response = await fetch('/api/genex/auth/me', { credentials: 'include', cache: 'no-store' });
      const data = await readJson(response);
      const next = readAuthUser(data?.user);
      setUser(next);
      return next;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const params = new URLSearchParams(window.location.search);
      const callbackError = params.get('genex_error');
      const loggedIn = params.get('genex_login');
      const exchangeToken = params.get('genex_token');
      try {
        const response = await fetch('/api/genex/auth/providers', { cache: 'no-store' });
        const data = await readJson(response);
        if (active && Array.isArray(data?.providers)) setProviders(data.providers as GenexProviderInfo[]);
      } catch {
        if (active) setProviders([]);
      }
      let exchangeError = '';
      if (exchangeToken) {
        try {
          const response = await fetch('/api/genex/auth/exchange', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ token: exchangeToken }),
          });
          const data = await readJson(response);
          if (!response.ok) exchangeError = data?.error?.message || 'This sign-in link expired. Please try again.';
        } catch {
          exchangeError = 'This sign-in link could not be completed. Please try again.';
        }
      }
      await refreshUser();
      if (!active) return;
      setLoading(false);
      clearAuthQuery();
      if (callbackError || exchangeError) {
        setError(callbackError || exchangeError);
        if (isAuthPath(window.location.pathname)) {
          setIsAuthModalOpen(false);
        } else {
          goToAuthPage(`${window.location.pathname}${window.location.search}`);
        }
      } else if (loggedIn || exchangeToken) {
        setSessionEpoch((n) => n + 1);
        if (isAuthPath(window.location.pathname)) leaveAuthPage(readReturnToFromSearch());
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshUser]);

  const clearError = useCallback(() => setError(null), []);
  const openAuthModal = useCallback(() => {
    setError(null);
    setIsAuthModalOpen(true);
  }, []);
  const closeAuthModal = useCallback(() => {
    setError(null);
    setIsAuthModalOpen(false);
  }, []);
  const openAuthPage = useCallback((returnTo?: string) => {
    setError(null);
    setIsAuthModalOpen(false);
    goToAuthPage(returnTo);
  }, []);

  const finishLogin = useCallback(async (data: any) => {
    const next = readAuthUser(data?.user);
    if (!next) throw new Error('The sign-in did not return an account.');
    setUser(next);
    setSessionEpoch((n) => n + 1);
    setIsAuthModalOpen(false);
    setError(null);
    if (isAuthPath(window.location.pathname)) leaveAuthPage(readReturnToFromSearch());
  }, []);

  const completeGoogleCredential = useCallback(
    async (credential: string) => {
      setAuthActionLoading('google');
      try {
        const response = await fetch('/api/genex/auth/google/id-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ credential }),
        });
        const data = await readJson(response);
        if (!response.ok) throw new Error(data?.error?.message || 'Google sign-in did not finish.');
        await finishLogin(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Google sign-in did not finish.');
      } finally {
        setAuthActionLoading(null);
      }
    },
    [finishLogin]
  );

  const startGoogleIdToken = useCallback(
    async (info: GenexProviderInfo) => {
      if (!info.clientId) {
        setError('Google sign-in is not switched on yet.');
        return;
      }
      setAuthActionLoading('google');
      setError(null);
      try {
        await loadGoogleScript();
        const google = (window as any).google;
        googleCallbackRef.current = (response: { credential?: string }) => {
          if (!response?.credential) {
            setAuthActionLoading(null);
            setError('Google did not return a sign-in token. Try again.');
            return;
          }
          void completeGoogleCredential(response.credential);
        };
        google.accounts.id.initialize({
          client_id: info.clientId,
          callback: (response: { credential?: string }) => googleCallbackRef.current?.(response),
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        google.accounts.id.prompt();
        // The prompt can stay open; do not leave the button spinning forever.
        window.setTimeout(() => setAuthActionLoading((current) => (current === 'google' ? null : current)), 60_000);
      } catch (err) {
        setAuthActionLoading(null);
        setError(err instanceof Error ? err.message : 'Google sign-in could not start.');
      }
    },
    [completeGoogleCredential]
  );

  const signInWithProvider = useCallback(
    async (id: GenexProviderId) => {
      if (authActionLoading) return;
      const info = providers.find((provider) => provider.id === id);
      if (!info) {
        setError('The sign-in options are still loading. Try again in a moment.');
        return;
      }
      if (!info.enabled) {
        setError(info.reason || 'This sign-in method is not switched on yet.');
        return;
      }
      if (info.kind === 'telegram-widget') {
        setError('Use the Telegram button below the other options.');
        return;
      }
      if (info.kind === 'google-id-token') {
        await startGoogleIdToken(info);
        return;
      }
      setAuthActionLoading(id);
      setError(null);
      const returnTo = oauthReturnTo();
      window.location.assign(`/api/genex/auth/${encodeURIComponent(id)}/start?returnTo=${encodeURIComponent(returnTo)}`);
    },
    [authActionLoading, providers, startGoogleIdToken]
  );

  const completeTelegram = useCallback(
    async (payload: Record<string, unknown>) => {
      setAuthActionLoading('telegram');
      setError(null);
      try {
        const response = await fetch('/api/genex/auth/telegram', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(payload),
        });
        const data = await readJson(response);
        if (!response.ok) throw new Error(data?.error?.message || 'Telegram sign-in did not finish.');
        await finishLogin(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Telegram sign-in did not finish.');
      } finally {
        setAuthActionLoading(null);
      }
    },
    [finishLogin]
  );

  const signOut = useCallback(async () => {
    setError(null);
    await fetch('/api/genex/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => undefined);
    setUser(null);
    setSessionEpoch((n) => n + 1);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        providers,
        authActionLoading,
        error,
        clearError,
        isAuthModalOpen,
        sessionEpoch,
        openAuthModal,
        closeAuthModal,
        openAuthPage,
        signInWithProvider,
        completeTelegram,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
