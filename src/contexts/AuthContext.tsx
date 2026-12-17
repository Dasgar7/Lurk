import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider, githubProvider } from '../lib/firebase';

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  providerId: string;
  providerIds: string[];
}

type AuthAction = 'google' | 'github' | null;

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  authActionLoading: AuthAction;
  error: string | null;
  clearError: () => void;
  isAuthModalOpen: boolean;
  /** Bumps when the server-side login cookie may have changed. */
  sessionEpoch: number;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithGithub: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function toAuthUser(fbUser: User): AuthUser {
  const first = fbUser.providerData[0]?.providerId;
  const providerId = first === 'google.com' || first === 'github.com' ? first : 'firebase';
  return {
    uid: fbUser.uid,
    email: fbUser.email || null,
    displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'Builder',
    photoURL: fbUser.photoURL || null,
    providerId,
    providerIds: fbUser.providerData.map((p) => p.providerId),
  };
}

async function syncBackendSession(fbUser: User): Promise<void> {
  try {
    const idToken = await fbUser.getIdToken();
    await fetch('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ idToken }),
    });
  } catch {
    // Non-blocking: the Firebase client session is still active.
  }
}

function friendlyAuthError(error: unknown, label: string): string {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as any).code || '') : '';
  const message = error instanceof Error ? error.message : String(error || '');
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return `${label} sign-in was closed before it finished. Tap the button to try again.`;
    case 'auth/popup-blocked':
    case 'auth/operation-not-supported-in-this-environment':
      return 'Your browser blocked the sign-in window. Allow pop-ups for Lurk and try again.';
    case 'auth/unauthorized-domain':
      return 'Sign-in is not yet allowed for this web address. Add it in Firebase Authentication settings.';
    case 'auth/network-request-failed':
      return 'Network problem while signing in. Check your connection and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'This email already uses another sign-in method. Try the other button.';
    default:
      return message || `${label} sign-in did not finish. Please try again.`;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authActionLoading, setAuthActionLoading] = useState<AuthAction>(null);
  const [error, setError] = useState<string | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [sessionEpoch, setSessionEpoch] = useState(0);

  useEffect(() => {
    let active = true;
    void getRedirectResult(auth).catch(() => undefined);
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (!active) return;
      if (fbUser) {
        setUser(toAuthUser(fbUser));
        setLoading(false);
        void syncBackendSession(fbUser).finally(() => setSessionEpoch((n) => n + 1));
      } else {
        setUser(null);
        setLoading(false);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const clearError = useCallback(() => setError(null), []);
  const openAuthModal = useCallback(() => {
    setError(null);
    setIsAuthModalOpen(true);
  }, []);
  const closeAuthModal = useCallback(() => {
    setError(null);
    setIsAuthModalOpen(false);
  }, []);

  const runSignIn = useCallback(async (provider: typeof googleProvider | typeof githubProvider, label: 'Google' | 'GitHub', action: Exclude<AuthAction, null>) => {
    if (authActionLoading) return;
    setError(null);
    setAuthActionLoading(action);
    try {
      let cred;
      try {
        cred = await signInWithPopup(auth, provider);
      } catch (err: any) {
        const code = String(err?.code || '');
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
          await signInWithRedirect(auth, provider);
          return;
        }
        throw err;
      }
      setUser(toAuthUser(cred.user));
      await syncBackendSession(cred.user);
      setSessionEpoch((n) => n + 1);
      setIsAuthModalOpen(false);
    } catch (err) {
      setError(friendlyAuthError(err, label));
    } finally {
      setAuthActionLoading(null);
    }
  }, [authActionLoading]);

  const signInWithGoogle = useCallback(() => runSignIn(googleProvider, 'Google', 'google'), [runSignIn]);
  const signInWithGithub = useCallback(() => runSignIn(githubProvider, 'GitHub', 'github'), [runSignIn]);

  const signOut = useCallback(async () => {
    setError(null);
    try {
      await firebaseSignOut(auth);
    } catch {
      // ignore
    }
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => undefined);
    setUser(null);
    setSessionEpoch((n) => n + 1);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        authActionLoading,
        error,
        clearError,
        isAuthModalOpen,
        sessionEpoch,
        openAuthModal,
        closeAuthModal,
        signInWithGoogle,
        signInWithGithub,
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
