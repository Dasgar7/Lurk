import React from 'react';
import type { GenexProviderId } from './types';

export const GoogleLogo: React.FC<{ className?: string }> = ({ className = 'auth-logo' }) => (
  <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
    <path fill="#FFC107" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.9 6.1-15Z" />
    <path fill="#4CAF50" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z" />
    <path fill="#1976D2" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.3H5.8a20 20 0 0 0 0 17.8l6.8-5.3Z" />
    <path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8A19.4 19.4 0 0 0 24 4 20 20 0 0 0 5.8 15.1l6.8 5.3C14.2 15.6 18.7 12 24 12Z" />
  </svg>
);

export const GitHubLogo: React.FC<{ className?: string }> = ({ className = 'auth-logo' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
    <path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.56.1.76-.24.76-.54v-2.08c-3.1.67-3.75-1.32-3.75-1.32-.5-1.28-1.24-1.62-1.24-1.62-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15.99 1.7 2.59 1.21 3.22.93.1-.72.39-1.21.7-1.49-2.47-.28-5.07-1.24-5.07-5.5 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.05 1.15a10.6 10.6 0 0 1 5.55 0c2.11-1.45 3.05-1.15 3.05-1.15.61 1.54.23 2.68.11 2.96.72.78 1.15 1.78 1.15 3 0 4.27-2.6 5.21-5.08 5.49.4.35.75 1.02.75 2.06v3.06c0 .3.2.65.77.54A11.1 11.1 0 0 0 12 .9Z" />
  </svg>
);

export const FacebookLogo: React.FC<{ className?: string }> = ({ className = 'auth-logo' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="11" fill="#1877F2" />
    <path fill="#fff" d="M13.4 21v-6.7h2.3l.4-2.6h-2.7V9.9c0-.8.2-1.3 1.3-1.3h1.5V6.3c-.3 0-1.2-.1-2.3-.1-2.3 0-3.8 1.4-3.8 3.9v2.2H8v2.6h2.1V21h3.3Z" />
  </svg>
);

export const TelegramLogo: React.FC<{ className?: string }> = ({ className = 'auth-logo' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="11" fill="#229ED9" />
    <path fill="#fff" d="m6.1 11.6 11.2-4.3c.5-.2 1 .1.8.8l-1.9 8.9c-.1.6-.5.8-1 .5l-2.8-2-1.3 1.2c-.1.1-.3.2-.5.2l.2-2.8 5.1-4.6-6.3 4-.1.1-2.4-.8c-.5-.2-.5-.6 0-.8Z" />
  </svg>
);

export const WorterLogo: React.FC<{ className?: string }> = ({ className = 'auth-logo' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="1" y="1" width="22" height="22" rx="7" fill="#2b7a78" />
    <path fill="#fff" d="M5.6 7h2.2l1.5 6 1.7-6h2l1.7 6L16.2 7h2.2l-2.6 10h-2.3l-1.6-5.6L10.3 17H8L5.6 7Z" />
  </svg>
);

const LOGOS: Record<GenexProviderId, React.FC<{ className?: string }>> = {
  google: GoogleLogo,
  github: GitHubLogo,
  facebook: FacebookLogo,
  telegram: TelegramLogo,
  worter: WorterLogo,
};

export const ProviderLogo: React.FC<{ id: GenexProviderId; className?: string }> = ({ id, className }) => {
  const Logo = LOGOS[id];
  return <Logo className={className} />;
};
