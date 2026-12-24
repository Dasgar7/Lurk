import { describe, expect, it } from 'vitest';
import { LURK_AUTH_BRANDING, readAuthPreviewFromSearch, resolveAuthBranding } from '../src/auth/branding';
import { AUTH_PROVIDER_CATALOG, AUTH_PROVIDER_ORDER, mergeAuthProviders } from '../src/auth/providers';
import {
  authPageHref,
  isAuthPath,
  isLegalPath,
  legalPageKind,
  safeClientReturnTo,
} from '../src/auth/routing';

describe('Auth provider catalog', () => {
  it('lists Google, GitHub, Facebook, Telegram, and Worter in order', () => {
    expect(AUTH_PROVIDER_ORDER).toEqual(['google', 'github', 'facebook', 'telegram', 'worter']);
    expect(AUTH_PROVIDER_CATALOG.map((provider) => provider.label)).toEqual([
      'Google',
      'GitHub',
      'Facebook',
      'Telegram',
      'Worter',
    ]);
    expect(AUTH_PROVIDER_CATALOG.some((provider) => /water/i.test(provider.id) || /water/i.test(provider.label))).toBe(false);
  });

  it('keeps every catalog method visible when the backend list is empty', () => {
    const methods = mergeAuthProviders([]);
    expect(methods.map((provider) => provider.id)).toEqual(AUTH_PROVIDER_ORDER);
    expect(methods.every((provider) => !provider.enabled)).toBe(true);
    expect(methods.find((provider) => provider.id === 'facebook')?.status).toBe('coming-soon');
    expect(methods.find((provider) => provider.id === 'worter')?.status).toBe('coming-soon');
    expect(methods.find((provider) => provider.id === 'worter')?.label).toBe('Worter');
  });

  it('marks configured methods ready and leaves unconfigured ones gated', () => {
    const methods = mergeAuthProviders([
      { id: 'google', label: 'Google', kind: 'google-id-token', enabled: true, clientId: 'abc' },
      { id: 'github', label: 'GitHub', kind: 'redirect', enabled: true },
      { id: 'facebook', label: 'Facebook', kind: 'redirect', enabled: false, reason: 'Facebook sign-in is not switched on yet.' },
      { id: 'telegram', label: 'Telegram', kind: 'telegram-widget', enabled: true, botUsername: 'ZenVerifyBot' },
      { id: 'worter', label: 'Worter', kind: 'oidc', enabled: false, reason: 'Worter sign-in opens when Dasgar adds the app details.' },
    ]);
    expect(methods.find((provider) => provider.id === 'google')?.enabled).toBe(true);
    expect(methods.find((provider) => provider.id === 'github')?.status).toBe('ready');
    expect(methods.find((provider) => provider.id === 'facebook')?.status).toBe('coming-soon');
    expect(methods.find((provider) => provider.id === 'telegram')?.botUsername).toBe('ZenVerifyBot');
    expect(methods.find((provider) => provider.id === 'worter')?.reason).toMatch(/Worter/);
  });
});

describe('Auth page routing', () => {
  it('treats /login, /auth, and /signin as the full-screen auth page', () => {
    expect(isAuthPath('/login')).toBe(true);
    expect(isAuthPath('/auth/')).toBe(true);
    expect(isAuthPath('/signin')).toBe(true);
    expect(isAuthPath('/')).toBe(false);
    expect(isAuthPath('/projects')).toBe(false);
    expect(isAuthPath('/privacy')).toBe(false);
    expect(isAuthPath('/terms')).toBe(false);
  });

  it('treats /privacy and /terms as public legal pages', () => {
    expect(isLegalPath('/privacy')).toBe(true);
    expect(isLegalPath('/terms/')).toBe(true);
    expect(isLegalPath('/')).toBe(false);
    expect(isLegalPath('/login')).toBe(false);
    expect(legalPageKind('/privacy')).toBe('privacy');
    expect(legalPageKind('/terms')).toBe('terms');
    expect(legalPageKind('/')).toBeNull();
  });

  it('keeps return targets on this site and off the auth page', () => {
    expect(safeClientReturnTo('/workspace')).toBe('/workspace');
    expect(safeClientReturnTo('//evil.example')).toBe('/');
    expect(safeClientReturnTo('https://evil.example')).toBe('/');
    expect(safeClientReturnTo('/login')).toBe('/');
    expect(authPageHref('/')).toBe('/login');
    expect(authPageHref('/projects')).toBe('/login?returnTo=%2Fprojects');
  });
});

describe('Auth branding', () => {
  it('uses Lurk defaults and lets another app override the copy', () => {
    expect(LURK_AUTH_BRANDING.appName).toBe('Genex');
    expect(LURK_AUTH_BRANDING.title).toBe('Welcome to Genex');
    expect(LURK_AUTH_BRANDING.logoSrc).toBe('/genx-logo.png');
    expect(LURK_AUTH_BRANDING.subtitle).toBe('');
    expect(resolveAuthBranding({ appName: 'Zen', title: 'Welcome to Zen' })).toMatchObject({
      appName: 'Zen',
      title: 'Welcome to Zen',
      logoSrc: LURK_AUTH_BRANDING.logoSrc,
    });
  });

  it('reads embed preview branding from query params', () => {
    expect(readAuthPreviewFromSearch('?app=Zen&logo=/zen.svg&embed=1')).toEqual({
      branding: { appName: 'Zen', logoAlt: 'Zen', title: 'Welcome to Zen', logoSrc: '/zen.svg' },
      embed: true,
    });
    expect(readAuthPreviewFromSearch('?logo=https://evil.example/x.svg').branding.logoSrc).toBe('https://evil.example/x.svg');
    expect(readAuthPreviewFromSearch('?logo=javascript:alert(1)').branding.logoSrc).toBeUndefined();
  });
});
