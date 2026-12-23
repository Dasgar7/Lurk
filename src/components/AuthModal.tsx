import React, { useEffect } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AuthProviderButtons } from '../auth/AuthProviderButtons';
import { goToAuthPage } from '../auth/routing';
import { GoogleLogo, GitHubLogo } from '../auth/ProviderLogos';

export { GoogleLogo, GitHubLogo };

export const AuthModal: React.FC = () => {
  const {
    isAuthModalOpen,
    closeAuthModal,
    authActionLoading,
    error,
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
            <h2 id="lurk-auth-title">Sign in</h2>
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

        <AuthProviderButtons telegramSlotId="genex-telegram-slot" compact />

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
