import React, { useEffect } from 'react';
import { AlertCircle, Loader2, LogOut, UserRound } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { EffectiveTheme } from '../utils/theme';
import { AuthProviderButtons } from './AuthProviderButtons';
import { LURK_AUTH_BRANDING, readAuthPreviewFromSearch, resolveAuthBranding } from './branding';
import { leaveAuthPage, readReturnToFromSearch } from './routing';
import type { AuthPageBranding } from './types';
import { SiteFooter } from '../components/SiteFooter';

interface AuthPageProps {
  branding?: Partial<AuthPageBranding>;
  effectiveTheme?: EffectiveTheme;
  onToggleTheme?: () => void;
}

export const AuthPage: React.FC<AuthPageProps> = ({ branding }) => {
  const preview = readAuthPreviewFromSearch();
  const copy = resolveAuthBranding({ ...LURK_AUTH_BRANDING, ...preview.branding, ...branding });
  const { user, loading, error, clearError, signOut } = useAuth();
  const returnTo = readReturnToFromSearch();

  useEffect(() => {
    document.title = copy.title;
    return () => {
      document.title = 'Lurk - Build apps, sites, tools and games';
    };
  }, [copy.title]);

  return (
    <div className={`auth-page${preview.embed ? ' auth-page-embed' : ''}`}>
      <main className="auth-page-main">
        <div className="auth-page-brand">
          <img src={copy.logoSrc} alt={copy.logoAlt} width="72" height="72" className="auth-page-logo" />
          <h1 id="auth-page-title">{copy.title}</h1>
        </div>

        {error && (
          <div role="alert" className="notice notice-error">
            <AlertCircle size={16} />
            <span>{error}</span>
            <button type="button" className="text-btn" onClick={clearError}>Dismiss</button>
          </div>
        )}

        {loading ? (
          <div className="auth-page-loading" aria-label="Checking session">
            <Loader2 size={20} className="spin" />
          </div>
        ) : user ? (
          <div className="auth-page-signed-in">
            <div className="account-profile">
              <div className="avatar avatar-lg">
                {user.photoURL ? <img src={user.photoURL} alt="" referrerPolicy="no-referrer" /> : <UserRound size={22} />}
              </div>
              <div className="grow">
                <div className="strong">{user.displayName || copy.appName}</div>
                {user.email ? <div className="muted small">{user.email}</div> : null}
              </div>
            </div>
            <button type="button" className="btn btn-oauth" onClick={() => leaveAuthPage(returnTo)}>
              <span>Continue</span>
            </button>
            <button type="button" className="btn btn-oauth" onClick={() => void signOut()}>
              <LogOut size={18} />
              <span>Sign out</span>
            </button>
          </div>
        ) : (
          <AuthProviderButtons telegramSlotId="genex-telegram-page-slot" compact />
        )}
      </main>
      {!preview.embed && <SiteFooter className="auth-footer" />}
    </div>
  );
};

export default AuthPage;
