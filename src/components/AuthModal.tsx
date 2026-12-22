import React, { useEffect } from 'react';
import { AlertCircle, Loader2, X } from 'lucide-react';
import { useAuth, type GenexProviderId } from '../contexts/AuthContext';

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

const FacebookLogo: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="11" fill="#1877F2" />
    <path fill="#fff" d="M13.4 21v-6.7h2.3l.4-2.6h-2.7V9.9c0-.8.2-1.3 1.3-1.3h1.5V6.3c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2.2H8v2.6h2.1V21h3.3Z" />
  </svg>
);

const TelegramLogo: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="11" fill="#229ED9" />
    <path fill="#fff" d="m6.1 11.6 11.2-4.3c.5-.2 1 .1.8.8l-1.9 8.9c-.1.6-.5.8-1 .5l-2.8-2-1.3 1.2c-.1.1-.3.2-.5.2l.2-2.8 5.1-4.6-6.3 4-.1.1-2.4-.8c-.5-.2-.5-.6 0-.8Z" />
  </svg>
);

const WorterLogo: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="1" y="1" width="22" height="22" rx="7" fill="#2b7a78" />
    <path fill="#fff" d="M5.6 7h2.2l1.5 6 1.7-6h2l1.7 6L16.2 7h2.2l-2.6 10h-2.3l-1.6-5.6L10.3 17H8L5.6 7Z" />
  </svg>
);

const LOGOS: Partial<Record<GenexProviderId, React.ReactNode>> = {
  google: <GoogleLogo />,
  github: <GitHubLogo />,
  facebook: <FacebookLogo />,
  telegram: <TelegramLogo />,
  worter: <WorterLogo />,
};

export const AuthModal: React.FC = () => {
  const {
    isAuthModalOpen,
    closeAuthModal,
    providers,
    signInWithProvider,
    completeTelegram,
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

  useEffect(() => {
    if (!isAuthModalOpen) return;
    const telegram = providers.find((provider) => provider.id === 'telegram');
    if (!telegram?.enabled) return;
    const container = document.getElementById('genex-telegram-slot');
    if (!container) return;
    container.innerHTML = '';
    (window as any).onGenexTelegramAuth = (payload: Record<string, unknown>) => {
      void completeTelegram(payload);
    };
    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-widget.js?22';
    script.async = true;
    script.setAttribute('data-telegram-login', telegram.botUsername || 'ZenVerifyBot');
    script.setAttribute('data-size', 'large');
    script.setAttribute('data-onauth', 'onGenexTelegramAuth(user)');
    script.setAttribute('data-request-access', 'write');
    script.setAttribute('data-userpic', 'false');
    container.appendChild(script);
    return () => {
      delete (window as any).onGenexTelegramAuth;
      container.innerHTML = '';
    };
  }, [isAuthModalOpen, providers, completeTelegram]);

  if (!isAuthModalOpen) return null;

  const ordered = (['google', 'github', 'facebook', 'telegram', 'worter'] as GenexProviderId[])
    .map((id) => providers.find((provider) => provider.id === id))
    .filter((provider): provider is NonNullable<typeof provider> => Boolean(provider));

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

        <div className="auth-buttons">
          {ordered.map((provider) => {
            if (provider.id === 'telegram') {
              return (
                <div key={provider.id} className="telegram-auth-row">
                  {provider.enabled ? (
                    <>
                      <div className="section-label">Continue with Telegram</div>
                      <div id="genex-telegram-slot" className="telegram-slot" />
                      <p className="muted tiny">The Telegram window comes from @{provider.botUsername || 'ZenVerifyBot'}.</p>
                    </>
                  ) : (
                    <button type="button" className="btn btn-oauth is-disabled" disabled title={provider.reason}>
                      <TelegramLogo />
                      <span>Continue with Telegram</span>
                      <em className="provider-tag">Needs setup</em>
                    </button>
                  )}
                </div>
              );
            }
            const loading = authActionLoading === provider.id;
            const comingSoon = provider.id === 'worter';
            return (
              <button
                key={provider.id}
                type="button"
                className={`btn btn-oauth${provider.enabled ? '' : ' is-disabled'}`}
                disabled={authActionLoading !== null || !provider.enabled}
                title={provider.reason}
                onClick={() => void signInWithProvider(provider.id)}
              >
                {loading ? <Loader2 size={18} className="spin" /> : LOGOS[provider.id]}
                <span>Continue with {provider.label}</span>
                {!provider.enabled && <em className="provider-tag">{comingSoon ? 'Soon' : 'Needs setup'}</em>}
              </button>
            );
          })}
          {!providers.length && (
            <div className="thinking-line">
              <span className="pulse-dot" /> Loading sign-in options...
            </div>
          )}
        </div>

        {ordered.some((provider) => !provider.enabled) && (
          <p className="muted tiny auth-note">
            A method turns on when Dasgar adds its provider key. Worter stays in the list until the app is ready.
          </p>
        )}

        <p className="muted tiny auth-note">
          Sign in lets Lurk save your projects and keep your real-browser logins separate from every other user. Your
          Lurk browser sessions stay private to your Genex account.
        </p>
      </section>
    </div>
  );
};
