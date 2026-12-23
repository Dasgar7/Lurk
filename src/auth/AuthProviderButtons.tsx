import React, { useEffect, useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { mergeAuthProviders, providerActionLabel } from './providers';
import { ProviderLogo, TelegramLogo } from './ProviderLogos';
import type { AuthProviderView, GenexProviderId } from './types';

interface AuthProviderButtonsProps {
  telegramSlotId: string;
  onUnavailable?: (provider: AuthProviderView) => void;
}

export const AuthProviderButtons: React.FC<AuthProviderButtonsProps> = ({ telegramSlotId, onUnavailable }) => {
  const { providers, signInWithProvider, completeTelegram, authActionLoading, loading } = useAuth();
  const methods = useMemo(
    () => mergeAuthProviders(providers, loading && providers.length === 0),
    [providers, loading]
  );
  const telegram = methods.find((provider) => provider.id === 'telegram');
  const telegramEnabled = Boolean(telegram?.enabled);
  const telegramBot = telegram?.botUsername || 'ZenVerifyBot';

  useEffect(() => {
    if (!telegramEnabled) return;
    const container = document.getElementById(telegramSlotId);
    if (!container) return;
    container.innerHTML = '';
    (window as any).onGenexTelegramAuth = (payload: Record<string, unknown>) => {
      void completeTelegram(payload);
    };
    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-widget.js?22';
    script.async = true;
    script.setAttribute('data-telegram-login', telegramBot);
    script.setAttribute('data-size', 'large');
    script.setAttribute('data-onauth', 'onGenexTelegramAuth(user)');
    script.setAttribute('data-request-access', 'write');
    script.setAttribute('data-userpic', 'false');
    container.appendChild(script);
    return () => {
      delete (window as any).onGenexTelegramAuth;
      container.innerHTML = '';
    };
  }, [telegramEnabled, telegramBot, completeTelegram, telegramSlotId]);

  const handleSelect = (provider: AuthProviderView) => {
    if (authActionLoading) return;
    if (!provider.enabled) {
      onUnavailable?.(provider);
      return;
    }
    if (provider.id === 'telegram') return;
    void signInWithProvider(provider.id as GenexProviderId);
  };

  return (
    <div className="auth-buttons">
      {methods.map((provider) => {
        if (provider.id === 'telegram') {
          return (
            <div key={provider.id} className="telegram-auth-row">
              {provider.enabled ? (
                <>
                  <div className="section-label">Continue with Telegram</div>
                  <div id={telegramSlotId} className="telegram-slot" />
                  <p className="muted tiny">The Telegram window comes from @{provider.botUsername || 'ZenVerifyBot'}.</p>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-oauth is-disabled"
                  title={provider.reason}
                  onClick={() => handleSelect(provider)}
                >
                  <TelegramLogo />
                  <span>Continue with Telegram</span>
                  <em className="provider-tag">{providerActionLabel(provider) || 'Needs setup'}</em>
                </button>
              )}
            </div>
          );
        }

        const busy = authActionLoading === provider.id;
        const gated = !provider.enabled;
        return (
          <button
            key={provider.id}
            type="button"
            className={`btn btn-oauth${gated ? ' is-disabled' : ''}`}
            disabled={authActionLoading !== null && !gated}
            title={provider.reason}
            onClick={() => handleSelect(provider)}
          >
            {busy ? <Loader2 size={18} className="spin" /> : <ProviderLogo id={provider.id} />}
            <span>Continue with {provider.label}</span>
            {gated && <em className="provider-tag">{providerActionLabel(provider)}</em>}
          </button>
        );
      })}
      {loading && providers.length === 0 && (
        <div className="thinking-line">
          <span className="pulse-dot" /> Loading sign-in options...
        </div>
      )}
    </div>
  );
};
