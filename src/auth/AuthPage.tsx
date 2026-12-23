import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, Loader2, LogOut, Moon, Sun, UserRound } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { applyTheme, saveThemePreference, type EffectiveTheme } from '../utils/theme';
import { AuthProviderButtons } from './AuthProviderButtons';
import { LURK_AUTH_BRANDING, resolveAuthBranding } from './branding';
import { mergeAuthProviders } from './providers';
import { leaveAuthPage, readReturnToFromSearch } from './routing';
import type { AuthPageBranding, AuthProviderView } from './types';

interface AuthPageProps {
  branding?: Partial<AuthPageBranding>;
  effectiveTheme?: EffectiveTheme;
  onToggleTheme?: () => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({
  branding,
  effectiveTheme,
  onToggleTheme,
}) => {
  const copy = resolveAuthBranding({ ...LURK_AUTH_BRANDING, ...branding });
  const { user, loading, error, clearError, providers, signOut } = useAuth();
  const returnTo = readReturnToFromSearch();
  const methods = useMemo(
    () => mergeAuthProviders(providers, loading && providers.length === 0),
    [providers, loading]
  );
  const gated = methods.filter((provider) => !provider.enabled);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => {
    document.title = `${copy.title} · ${copy.appName}`;
    return () => {
      document.title = 'Lurk - Build apps, sites, tools and games with GNX Smith';
    };
  }, [copy.appName, copy.title]);

  const handleUnavailable = (provider: AuthProviderView) => {
    setStatusNote(provider.reason || `${provider.label} is not available yet.`);
  };

  const toggleTheme = () => {
    if (onToggleTheme) {
      onToggleTheme();
      return;
    }
    const next = (effectiveTheme || (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')) === 'dark' ? 'light' : 'dark';
    saveThemePreference(next);
    applyTheme(next);
  };

  const theme = effectiveTheme || (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

  return (
    <div className="auth-page">
      <div className="auth-page-glow" aria-hidden="true" />
      <header className="auth-page-top">
        <a className="auth-page-back" href={copy.homeHref} onClick={(event) => {
          event.preventDefault();
          leaveAuthPage(copy.homeHref);
        }}>
          <ArrowLeft size={16} />
          <span>{copy.homeLabel}</span>
        </a>
        <button
          type="button"
          className="icon-btn"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          title="Switch theme"
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </header>

      <main className="auth-page-main">
        <section className="auth-page-brand">
          <img src={copy.logoSrc} alt="" width="56" height="56" className="brand-logo auth-page-logo" />
          <p className="auth-page-eyebrow">{copy.eyebrow}</p>
          <h1>{copy.title}</h1>
          <p className="auth-page-lead">{copy.subtitle}</p>
          <ul className="auth-page-methods" aria-label="Available sign-in methods">
            {methods.map((provider) => (
              <li key={provider.id}>
                <span>{provider.label}</span>
                <em>{provider.enabled ? 'Ready' : provider.unconfiguredLabel}</em>
              </li>
            ))}
          </ul>
        </section>

        <section className="auth-page-card" aria-labelledby="auth-page-title">
          <div className="auth-page-card-head">
            <img src={copy.logoSrc} alt="" width="36" height="36" className="brand-logo" />
            <div>
              <h2 id="auth-page-title">{user ? copy.signedInTitle : `Continue to ${copy.appName}`}</h2>
              <p className="muted small">{user ? copy.signedInSubtitle : 'Choose a sign-in method to continue.'}</p>
            </div>
          </div>

          {error && (
            <div role="alert" className="notice notice-error">
              <AlertCircle size={16} />
              <span>{error}</span>
              <button type="button" className="text-btn" onClick={clearError}>Dismiss</button>
            </div>
          )}

          {loading ? (
            <div className="auth-page-loading">
              <Loader2 size={20} className="spin" />
              <span>Checking your session...</span>
            </div>
          ) : user ? (
            <div className="auth-page-signed-in">
              <div className="account-profile">
                <div className="avatar avatar-lg">
                  {user.photoURL ? <img src={user.photoURL} alt="" referrerPolicy="no-referrer" /> : <UserRound size={22} />}
                </div>
                <div className="grow">
                  <div className="strong">{user.displayName || copy.appName}</div>
                  <div className="muted small">{user.email || 'Signed in with Genex'}</div>
                </div>
              </div>
              <button type="button" className="btn btn-primary full" onClick={() => leaveAuthPage(returnTo)}>
                Continue
              </button>
              <button type="button" className="btn btn-danger-outline full" onClick={() => void signOut()}>
                <LogOut size={16} /> Sign out
              </button>
            </div>
          ) : (
            <>
              <AuthProviderButtons telegramSlotId="genex-telegram-page-slot" onUnavailable={handleUnavailable} />
              <p id="auth-page-status" className="muted tiny auth-note" role="status">
                {statusNote
                  || (gated.length
                    ? 'A method turns on when its provider keys are added. Facebook and Worter stay listed until they are ready.'
                    : 'Choose any connected method. One Genex account works across every app.')}
              </p>
            </>
          )}

          <p className="muted tiny auth-note">{copy.footnote}</p>
        </section>
      </main>
    </div>
  );
};

export default AuthPage;
