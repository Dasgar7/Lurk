import type { AuthPageBranding } from './types';

/** Default copy for the shared Genex sign-in screen. Override per app. */
export const DEFAULT_AUTH_BRANDING: AuthPageBranding = {
  appName: 'Genex',
  logoSrc: '/lurk-icon.svg?v=4',
  logoAlt: 'Genex',
  eyebrow: 'One Genex account',
  title: 'Sign in',
  subtitle: 'Use the same account across every Genex app.',
  footnote: 'Your session stays private to this account.',
  homeHref: '/',
  homeLabel: 'Back',
  signedInTitle: 'You are signed in',
  signedInSubtitle: 'Continue to the app, or sign out to use another account.',
};

export const LURK_AUTH_BRANDING: AuthPageBranding = {
  appName: 'Lurk',
  logoSrc: '/lurk-icon.svg?v=4',
  logoAlt: 'Lurk',
  eyebrow: 'Genex account',
  title: 'Sign in to Lurk',
  subtitle: 'One Genex account works in Lurk, Zen and every Genex app.',
  footnote:
    'Sign in lets Lurk save your projects and keep your real-browser logins separate from every other user. Your Lurk browser sessions stay private to your Genex account.',
  homeHref: '/',
  homeLabel: 'Back to Lurk',
  signedInTitle: 'You are signed in to Lurk',
  signedInSubtitle: 'Continue building, or sign out to use another account.',
};

export function resolveAuthBranding(overrides?: Partial<AuthPageBranding>): AuthPageBranding {
  return { ...DEFAULT_AUTH_BRANDING, ...overrides };
}
