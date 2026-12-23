import type { AuthPageBranding } from './types';

/** Default copy for the shared sign-in screen. Override per app. */
export const DEFAULT_AUTH_BRANDING: AuthPageBranding = {
  appName: 'Genex',
  logoSrc: '/genx-logo.png',
  logoAlt: 'Genex',
  eyebrow: '',
  title: 'Welcome to Genex',
  subtitle: '',
  footnote: '',
  homeHref: '/',
  homeLabel: 'Back',
  signedInTitle: 'Signed in',
  signedInSubtitle: '',
};

export const LURK_AUTH_BRANDING: AuthPageBranding = {
  ...DEFAULT_AUTH_BRANDING,
};

export function resolveAuthBranding(overrides?: Partial<AuthPageBranding>): AuthPageBranding {
  return { ...DEFAULT_AUTH_BRANDING, ...overrides };
}

function safeLogoSrc(value: string | null): string | undefined {
  const text = (value || '').trim();
  if (!text) return undefined;
  if (text.startsWith('/') && !text.startsWith('//')) return text.slice(0, 300);
  if (/^https:\/\//i.test(text)) return text.slice(0, 300);
  return undefined;
}

/** Preview another app's branding with `/login?app=Zen&logo=/zen.svg&embed=1`. */
export function readAuthPreviewFromSearch(search = typeof window === 'undefined' ? '' : window.location.search): {
  branding: Partial<AuthPageBranding>;
  embed: boolean;
} {
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const appName = (params.get('app') || params.get('appName') || '').trim().slice(0, 40);
    const logoSrc = safeLogoSrc(params.get('logo'));
    const title = (params.get('title') || '').trim().slice(0, 60);
    const embed = params.get('embed') === '1' || params.get('embed') === 'true';
    const branding: Partial<AuthPageBranding> = {};
    if (appName) {
      branding.appName = appName;
      branding.logoAlt = appName;
      branding.title = title || `Welcome to ${appName}`;
    } else if (title) {
      branding.title = title;
    }
    if (logoSrc) branding.logoSrc = logoSrc;
    return { branding, embed };
  } catch {
    return { branding: {}, embed: false };
  }
}
