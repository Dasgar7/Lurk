import React, { useEffect } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const GoogleLogo: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
    <path fill="#FFC107" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.9 6.1-15Z" />
    <path fill="#4CAF50" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z" />
    <path fill="#1976D2" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.3H5.8a20 20 0 0 0 0 17.8l6.8-5.3Z" />
    <path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8A19.4 19.4 0 0 0 24 4 20 20 0 0 0 5.8 15.1l6.8 5.3C14.2 15.6 18.7 12 24 12Z" />
  </svg>
);

export const GitHubLogo: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
    <path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.56.1.76-.24.76-.54v-2.08c-3.1.67-3.75-1.32-3.75-1.32-.5-1.28-1.24-1.62-1.24-1.62-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15.99 1.7 2.59 1.21 3.22.93.1-.72.39-1.21.7-1.49-2.47-.28-5.07-1.24-5.07-5.5 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.05 1.15a10.6 10.6 0 0 1 5.55 0c2.11-1.45 3.05-1.15 3.05-1.15.61 1.54.23 2.68.11 2.96.72.78 1.15 1.78 1.15 3 0 4.27-2.6 5.21-5.08 5.49.4.35.75 1.02.75 2.06v3.06c0 .3.2.65.77.54A11.1 11.1 0 0 0 12 .9Z" />
  </svg>
);

export const AuthModal: React.FC = () => {
  const { isAuthModalOpen, closeAuthModal, signInWithGoogle, signInWithGithub, authActionLoading, error } = useAuth();

  useEffect(() => {
    if (!isAuthModalOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAuthModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isAuthModalOpen, closeAuthModal]);

  if (!isAuthModalOpen) return null;

  return (
    <div className="modal-layer" role="dialog" aria-modal="true" aria-labelledby="lurk-auth-title" onMouseDown={(e) => { if (e.target === e.currentTarget) closeAuthModal(); }}>
      <section className="modal-card auth-card">
        <div className="modal-head">
          <div className="row gap-3">
            <img src="/lurk-icon.svg?v=3" alt="" width="34" height="34" className="brand-logo" />
            <div>
              <h2 id="lurk-auth-title">Sign in to Lurk</h2>
              <p className="muted small">Free for everyone. Your browser sessions stay private to your account.</p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={closeAuthModal} aria-label="Close sign in">
            <X size={18} />
          </button>
        </div>

        {error && (
          <div role="alert" className="notice notice-error">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <div className="auth-buttons">
          <button type="button" className="btn btn-oauth" disabled={authActionLoading !== null} onClick={() => void signInWithGoogle()}>
            {authActionLoading === 'google' ? <Loader2 size={18} className="spin" /> : <GoogleLogo className="w-5 h-5" />}
            <span>Continue with Google</span>
          </button>
          <button type="button" className="btn btn-oauth" disabled={authActionLoading !== null} onClick={() => void signInWithGithub()}>
            {authActionLoading === 'github' ? <Loader2 size={18} className="spin" /> : <GitHubLogo className="w-5 h-5" />}
            <span>Continue with GitHub</span>
          </button>
        </div>

        <p className="muted tiny auth-note">
          Sign in lets Lurk save your projects and keep your real-browser logins separate from every other user. You can also build as a guest right away.
        </p>
      </section>
    </div>
  );
};
