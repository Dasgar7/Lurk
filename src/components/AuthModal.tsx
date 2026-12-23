import React, { useEffect } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AuthProviderButtons } from '../auth/AuthProviderButtons';
import { goToAuthPage } from '../auth/routing';
import { mergeAuthProviders } from '../auth/providers';
import { GoogleLogo, GitHubLogo } from '../auth/ProviderLogos';

export { GoogleLogo, GitHubLogo };

export const AuthModal: React.FC = () => {
  const {
    isAuthModalOpen,
    closeAuthModal,
    providers,
    authActionLoading,
    error,
    loading,
  } = useAuth();

  useEffect(() => {
    if (!isAuthModalOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAuthModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isAuthModalOpen, closeAuthModal]);

  if (!isAuthModalOpen) return null;

  const methods = mergeAuthProviders(providers, loading && providers.length === 0);

  return (
    <div
      className="modal-layer"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lurk-auth-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeAuthModal();
      }}
    >
      <section className="modal-card auth-card">
        <div className="modal-head">
          <div className="row gap-3">
            <img src="/lurk-icon.svg?v=4" alt="" width="34" height="34" className="brand-logo" />
            <div>
              <h2 id="lurk-auth-title">Sign in to Lurk</h2>
              <p className="muted small">One Genex account works in Lurk, Zen and every Genex app.</p>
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

        <AuthProviderButtons telegramSlotId="genex-telegram-slot" />

        {methods.some((provider) => !provider.enabled) && (
          <p className="muted tiny auth-note">
            A method turns on when its provider keys are added. Facebook and Worter stay listed until they are ready.
          </p>
        )}

        <p className="muted tiny auth-note">
          Sign in lets Lurk save your projects and keep your real-browser logins separate from every other user. Your
          Lurk browser sessions stay private to your Genex account.
        </p>

        <button
          type="button"
          className="text-btn auth-page-link"
          disabled={authActionLoading !== null}
          onClick={() => {
            closeAuthModal();
            goToAuthPage();
          }}
        >
          Open the full sign-in page
        </button>
      </section>
    </div>
  );
};
