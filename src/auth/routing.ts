export const AUTH_PAGE_PATHS = ['/login', '/auth', '/signin'] as const;
export const LEGAL_PAGE_PATHS = ['/privacy', '/terms'] as const;
export const DEFAULT_AUTH_PATH = '/login';
export const AUTH_NAVIGATE_EVENT = 'lurk:navigate';

export function normalizePath(path: string): string {
  if (!path) return '/';
  const trimmed = path.split('?')[0].split('#')[0] || '/';
  if (trimmed.length > 1 && trimmed.endsWith('/')) return trimmed.slice(0, -1);
  return trimmed || '/';
}

export function isAuthPath(path: string): boolean {
  const normalized = normalizePath(path);
  return (AUTH_PAGE_PATHS as readonly string[]).includes(normalized);
}

export function isLegalPath(path: string): boolean {
  const normalized = normalizePath(path);
  return (LEGAL_PAGE_PATHS as readonly string[]).includes(normalized);
}

export function legalPageKind(path: string): 'privacy' | 'terms' | null {
  const normalized = normalizePath(path);
  if (normalized === '/privacy') return 'privacy';
  if (normalized === '/terms') return 'terms';
  return null;
}

/** Keep post-login redirects on this origin and off the auth page itself. */
export function safeClientReturnTo(value: unknown, fallback = '/'): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text.startsWith('/') || text.startsWith('//') || text.includes('\\')) return fallback;
  const pathOnly = normalizePath(text);
  if (isAuthPath(pathOnly)) return fallback;
  return text.slice(0, 500);
}

export function readReturnToFromSearch(search = typeof window === 'undefined' ? '' : window.location.search): string {
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    return safeClientReturnTo(params.get('returnTo'), '/');
  } catch {
    return '/';
  }
}

export function currentAppPath(): string {
  if (typeof window === 'undefined') return '/';
  return `${window.location.pathname}${window.location.search}`;
}

export function authPageHref(returnTo?: string): string {
  const safe = safeClientReturnTo(returnTo || (typeof window === 'undefined' ? '/' : currentAppPath()), '/');
  if (!safe || safe === '/') return DEFAULT_AUTH_PATH;
  return `${DEFAULT_AUTH_PATH}?returnTo=${encodeURIComponent(safe)}`;
}

export function navigateTo(path: string): void {
  if (typeof window === 'undefined') return;
  window.history.pushState({}, '', path);
  window.dispatchEvent(new Event(AUTH_NAVIGATE_EVENT));
}

export function goToAuthPage(returnTo?: string): void {
  navigateTo(authPageHref(returnTo));
}

export function leaveAuthPage(returnTo?: string): void {
  navigateTo(safeClientReturnTo(returnTo, '/'));
}

export function oauthReturnTo(): string {
  if (typeof window === 'undefined') return '/';
  if (isAuthPath(window.location.pathname)) return readReturnToFromSearch();
  return safeClientReturnTo(`${window.location.pathname}${window.location.search}`, '/');
}
