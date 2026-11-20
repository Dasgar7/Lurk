import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  linkWithPopup,
  updateProfile as firebaseUpdateProfile,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteField,
  serverTimestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  githubProvider,
  OperationType,
  handleFirestoreError,
} from '../lib/firebase';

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
  authActionLoading: 'google' | 'github' | 'email' | null;
  error: string | null;
  clearError: () => void;
  isAuthModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithGithub: () => Promise<void>;
  sendEmailSignIn: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  linkGoogle: () => Promise<void>;
  linkGithub: () => Promise<void>;
  updateProfile: (displayName: string, photoURL: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function normalizeProviderId(fbUser: User): 'google.com' | 'github.com' | 'firebase' {
  const first = fbUser.providerData[0]?.providerId;
  if (first === 'google.com' || first === 'github.com') {
    return first;
  }
  return 'firebase';
}

function toAuthUser(fbUser: User): AuthUser {
  return {
    uid: fbUser.uid,
    email: fbUser.email || null,
    displayName:
      fbUser.displayName ||
      fbUser.email?.split('@')[0] ||
      'Developer',
    photoURL: fbUser.photoURL || null,
    providerId: normalizeProviderId(fbUser),
    providerIds: fbUser.providerData.map((item) => item.providerId),
  };
}

function formatAuthError(err: unknown, providerLabel: string): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err);

  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return `${providerLabel} sign-in popup was closed before completing.`;
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Please allow popups for this site and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with the same email under a different sign-in provider.';
    case 'auth/operation-not-allowed':
      return `${providerLabel} sign-in is not enabled in Firebase Authentication yet. Enable it in Firebase Console → Authentication → Sign-in method.`;
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Authentication settings.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication.';
    default:
      return msg || `Failed to sign in with ${providerLabel}.`;
  }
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
    // Non-blocking: Firebase client session still active
  }
}

async function syncUserProfileToFirestore(fbUser: User): Promise<void> {
  const providerId = normalizeProviderId(fbUser);
  const rawName =
    fbUser.displayName ||
    fbUser.email?.split('@')[0] ||
    'Developer';
  const displayName = rawName.trim().slice(0, 100) || 'Developer';
  const photoURL =
    fbUser.photoURL && fbUser.photoURL.length <= 512
      ? fbUser.photoURL
      : undefined;
  const email =
    fbUser.email && fbUser.email.length <= 254
      ? fbUser.email
      : undefined;

  const publicRef = doc(db, 'users', fbUser.uid);
  const publicPath = `users/${fbUser.uid}`;

  try {
    const publicSnap = await getDoc(publicRef);
    if (!publicSnap.exists()) {
      await setDoc(publicRef, {
        uid: fbUser.uid,
        displayName,
        ...(photoURL ? { photoURL } : {}),
        providerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(publicRef, {
        displayName,
        ...(photoURL ? { photoURL } : {}),
        providerId,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.toLowerCase().includes('permission')
    ) {
      handleFirestoreError(err, OperationType.WRITE, publicPath);
    }
    console.warn('Firestore public profile sync skipped:', err);
  }

  const privateRef = doc(db, 'users', fbUser.uid, 'private', 'info');
  const privatePath = `users/${fbUser.uid}/private/info`;

  try {
    const privateSnap = await getDoc(privateRef);
    if (!privateSnap.exists()) {
      await setDoc(privateRef, {
        uid: fbUser.uid,
        ...(email ? { email } : {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(privateRef, {
        ...(email ? { email } : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.toLowerCase().includes('permission')
    ) {
      handleFirestoreError(err, OperationType.WRITE, privatePath);
    }
    console.warn('Firestore private profile sync skipped:', err);
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authActionLoading, setAuthActionLoading] = useState<
    'google' | 'github' | 'email' | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        setUser(toAuthUser(fbUser));
        setLoading(false);
        void syncBackendSession(fbUser);
        void syncUserProfileToFirestore(fbUser).catch(() => {});
      } else {
        setUser(null);
        setLoading(false);
      }
    });
    return () => unsubscribe();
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

  const signInWithGoogle = useCallback(async () => {
    if (authActionLoading) return;
    setError(null);
    setAuthActionLoading('google');
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setUser(toAuthUser(cred.user));
      await syncBackendSession(cred.user);
      void syncUserProfileToFirestore(cred.user).catch(() => {});
      setIsAuthModalOpen(false);
    } catch (err) {
      setError(formatAuthError(err, 'Google'));
    } finally {
      setAuthActionLoading(null);
    }
  }, [authActionLoading]);

  const signInWithGithub = useCallback(async () => {
    if (authActionLoading) return;
    setError(null);
    setAuthActionLoading('github');
    try {
      const cred = await signInWithPopup(auth, githubProvider);
      setUser(toAuthUser(cred.user));
      await syncBackendSession(cred.user);
      void syncUserProfileToFirestore(cred.user).catch(() => {});
      setIsAuthModalOpen(false);
    } catch (err) {
      setError(formatAuthError(err, 'GitHub'));
    } finally {
      setAuthActionLoading(null);
    }
  }, [authActionLoading]);

  const sendEmailSignIn = useCallback(async (email: string) => {
    if (authActionLoading) return;
    setError(null);
    setAuthActionLoading('email');
    try {
      const actionCodeSettings = {
        url: window.location.origin,
        handleCodeInApp: true,
      };
      await sendSignInLinkToEmail(auth, email.trim(), actionCodeSettings);
      window.sessionStorage.setItem('lurk-email-for-signin', email.trim());
    } catch (err) {
      setError(formatAuthError(err, 'Email'));
      throw err;
    } finally {
      setAuthActionLoading(null);
    }
  }, [authActionLoading]);

  useEffect(() => {
    if (typeof window === 'undefined' || !isSignInWithEmailLink(auth, window.location.href)) return;
    const email = window.sessionStorage.getItem('lurk-email-for-signin');
    if (!email) {
      setError('Please enter the email address where you received the sign-in link.');
      setIsAuthModalOpen(true);
      return;
    }
    setAuthActionLoading('email');
    void signInWithEmailLink(auth, email, window.location.href)
      .then(async (cred) => {
        window.sessionStorage.removeItem('lurk-email-for-signin');
        setUser(toAuthUser(cred.user));
        await syncBackendSession(cred.user);
        void syncUserProfileToFirestore(cred.user).catch(() => {});
        window.history.replaceState({}, document.title, window.location.pathname);
        setIsAuthModalOpen(false);
      })
      .catch((err) => setError(formatAuthError(err, 'Email')))
      .finally(() => setAuthActionLoading(null));
  }, []);


  const linkProvider = useCallback(async (provider: typeof googleProvider | typeof githubProvider, label: 'Google' | 'GitHub') => {
    const fbUser = auth.currentUser;
    if (!fbUser) throw new Error('Please sign in before linking another provider.');
    if (fbUser.providerData.some((item) => item.providerId === (label === 'Google' ? 'google.com' : 'github.com'))) {
      throw new Error(label + ' is already linked to this account.');
    }
    setError(null);
    setAuthActionLoading(label === 'Google' ? 'google' : 'github');
    try {
      const credential = await linkWithPopup(fbUser, provider);
      setUser(toAuthUser(credential.user));
      await syncUserProfileToFirestore(credential.user);
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as {code?: unknown}).code || '') : '';
      if (code === 'auth/credential-already-in-use' || code === 'auth/email-already-in-use') {
        setError('That ' + label + ' identity belongs to another Lurk account. Sign in to that account or contact support.');
      } else {
        setError(formatAuthError(err, label + ' linking'));
      }
      throw err;
    } finally {
      setAuthActionLoading(null);
    }
  }, []);

  const linkGoogle = useCallback(() => linkProvider(googleProvider, 'Google'), [linkProvider]);
  const linkGithub = useCallback(() => linkProvider(githubProvider, 'GitHub'), [linkProvider]);

  const updateProfile = useCallback(async (displayName: string, photoURL: string) => {
    const fbUser = auth.currentUser;
    if (!fbUser) throw new Error('Please sign in again to edit your profile.');
    const cleanName = displayName.trim().slice(0, 100);
    const cleanPhoto = photoURL.trim();
    if (!cleanName) throw new Error('Display name cannot be empty.');
    if (cleanPhoto && (!/^https:\/\//i.test(cleanPhoto) || cleanPhoto.length > 512)) {
      throw new Error('Avatar must be an HTTPS image URL under 512 characters.');
    }
    await firebaseUpdateProfile(fbUser, { displayName: cleanName, photoURL: cleanPhoto || null });
    const publicRef = doc(db, 'users', fbUser.uid);
    await updateDoc(publicRef, { displayName: cleanName, photoURL: cleanPhoto ? cleanPhoto : deleteField(), updatedAt: serverTimestamp() });
    setUser(toAuthUser(fbUser));
  }, []);

  const signOut = useCallback(async () => {
    setError(null);
    try {
      await firebaseSignOut(auth);
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
      setUser(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to sign out cleanly.'
      );
    }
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
        openAuthModal,
        closeAuthModal,
        signInWithGoogle,
        signInWithGithub,
        sendEmailSignIn,
        signOut,
        linkGoogle,
        linkGithub,
        updateProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
