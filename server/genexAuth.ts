import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import { config } from './config';

/**
 * Genex Auth
 * One account system for every Genex app. Users live in the shared Genex
 * Supabase project when a service role key is configured. Sessions are signed
 * tokens that any Genex app can check with GET /api/genex/auth/session.
 */

export type GenexProviderId = 'google' | 'github' | 'facebook' | 'telegram' | 'worter';

export interface GenexIdentity {
  provider: GenexProviderId;
  subject: string;
  email?: string | null;
  name?: string | null;
  picture?: string | null;
}

export interface GenexUser {
  id: string;
  email: string | null;
  name: string;
  picture: string | null;
  provider: GenexProviderId;
  providers: GenexProviderId[];
  createdAt: number;
}

interface StoredUser extends GenexUser {
  identities: Record<string, string>;
}

interface LocalStore {
  users: Record<string, StoredUser>;
}

export interface GenexSessionClaims {
  sub: string;
  email?: string | null;
  name: string;
  picture?: string | null;
  provider: GenexProviderId;
  providers: GenexProviderId[];
  iss: 'genex-auth';
  iat: number;
  exp: number;
}

export interface ProviderInfo {
  id: GenexProviderId;
  label: string;
  kind: 'redirect' | 'google-id-token' | 'telegram-widget' | 'oidc';
  enabled: boolean;
  reason?: string;
  clientId?: string;
  botUsername?: string;
}

export class GenexAuthError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

const SESSION_COOKIE = 'genex_session';
const STATE_COOKIE = 'genex_oauth_state';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const STATE_TTL_SECONDS = 10 * 60;
const PROVIDERS: GenexProviderId[] = ['google', 'github', 'facebook', 'telegram', 'worter'];

function env(name: string): string {
  return (process.env[name] || '').trim();
}

function sessionSecret(): string {
  const value = env('GENEX_AUTH_SECRET') || config.cookieSecret;
  if (!value) throw new GenexAuthError(503, 'auth_not_configured', 'Genex auth needs a signing secret.');
  return value;
}

function b64url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function fromB64url(input: string): Buffer {
  return Buffer.from(input, 'base64url');
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function hmac(value: string): string {
  return crypto.createHmac('sha256', sessionSecret()).update(value).digest('base64url');
}

function signSessionToken(user: GenexUser, ttlSeconds: number, now = Date.now()): { token: string; expiresAt: string } {
  const issued = Math.floor(now / 1000);
  const claims: GenexSessionClaims = {
    sub: user.id,
    email: user.email,
    name: user.name,
    picture: user.picture,
    provider: user.provider,
    providers: user.providers,
    iss: 'genex-auth',
    iat: issued,
    exp: issued + ttlSeconds,
  };
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify(claims));
  const body = `${header}.${payload}`;
  return { token: `${body}.${hmac(body)}`, expiresAt: new Date(claims.exp * 1000).toISOString() };
}

export function signGenexSession(user: GenexUser, now = Date.now()): { token: string; expiresAt: string } {
  return signSessionToken(user, SESSION_TTL_SECONDS, now);
}

function signGenexExchange(user: GenexUser): string {
  return signSessionToken(user, 5 * 60).token;
}

export function verifyGenexSession(token: string, now = Date.now()): GenexSessionClaims | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  if (!header || !payload || !signature) return null;
  try {
    if (!safeEqual(signature, hmac(`${header}.${payload}`))) return null;
    const decoded = JSON.parse(fromB64url(payload).toString('utf8')) as GenexSessionClaims;
    if (!decoded || typeof decoded.sub !== 'string' || !decoded.sub) return null;
    if (decoded.iss !== 'genex-auth') return null;
    if (typeof decoded.exp !== 'number' || decoded.exp * 1000 <= now) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function userFromClaims(claims: GenexSessionClaims): GenexUser {
  return {
    id: claims.sub,
    email: claims.email || null,
    name: claims.name || claims.email || 'Genex user',
    picture: claims.picture || null,
    provider: claims.provider,
    providers: claims.providers || [claims.provider],
    createdAt: 0,
  };
}

function cookieSecurity(req: Request): string {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  return secure ? 'SameSite=None; Secure' : 'SameSite=Lax';
}

function appendCookie(res: Response, cookie: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) res.setHeader('Set-Cookie', cookie);
  else if (Array.isArray(existing)) res.setHeader('Set-Cookie', [...existing, cookie]);
  else res.setHeader('Set-Cookie', [String(existing), cookie]);
}

function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of (req.headers.cookie || '').split(';')) {
    const index = pair.indexOf('=');
    if (index === -1) continue;
    const key = pair.slice(0, index).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(pair.slice(index + 1).trim());
    } catch {
      out[key] = pair.slice(index + 1).trim();
    }
  }
  return out;
}

export function attachGenexSessionCookie(req: Request, res: Response, token: string): void {
  const cookie = `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; ${cookieSecurity(req)}; Max-Age=${SESSION_TTL_SECONDS}`;
  appendCookie(res, cookie);
}

export function clearGenexSessionCookie(req: Request, res: Response): void {
  appendCookie(res, `${SESSION_COOKIE}=; Path=/; HttpOnly; ${cookieSecurity(req)}; Max-Age=0`);
}

export function readGenexToken(req: Request): string {
  const header = req.headers.authorization || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (bearer) return bearer;
  return parseCookies(req)[SESSION_COOKIE] || '';
}

export function readGenexSession(req: Request): { claims: GenexSessionClaims; user: GenexUser } | null {
  const token = readGenexToken(req);
  if (!token) return null;
  const claims = verifyGenexSession(token);
  if (!claims) return null;
  return { claims, user: userFromClaims(claims) };
}

function statePayload(input: { provider: GenexProviderId; returnTo: string; nonce: string; exp: number }): string {
  const body = b64url(JSON.stringify(input));
  return `${body}.${hmac(`state:${body}`)}`;
}

function readState(value: string): { provider: GenexProviderId; returnTo: string; nonce: string; exp: number } | null {
  const [body, signature] = value.split('.');
  if (!body || !signature) return null;
  try {
    if (!safeEqual(signature, hmac(`state:${body}`))) return null;
    const parsed = JSON.parse(fromB64url(body).toString('utf8')) as {
      provider: GenexProviderId;
      returnTo: string;
      nonce: string;
      exp: number;
    };
    if (!PROVIDERS.includes(parsed.provider) || !parsed.nonce) return null;
    if (parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function safeReturnTo(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text.startsWith('/') || text.startsWith('//') || text.includes('\\')) return '/';
  return text.slice(0, 500);
}

export const GENEX_PUBLIC_APP_ORIGIN = 'https://lurk-vibe.vercel.app';
export const GENEX_RENDER_BACKEND_ORIGIN = 'https://lurk-backend-od55.onrender.com';
export const GOOGLE_OAUTH_CALLBACK_PATH = '/api/genex/auth/google/callback';
const GENEX_PUBLIC_APP_HOST = 'lurk-vibe.vercel.app';
const GENEX_RENDER_BACKEND_HOST = 'lurk-backend-od55.onrender.com';

function firstHeader(value: unknown): string {
  return String(value || '')
    .split(',')[0]
    .trim();
}

function hostnameOf(value: string): string {
  const text = value.trim().toLowerCase();
  if (!text) return '';
  try {
    if (/^https?:\/\//.test(text)) return new URL(text).hostname;
  } catch {
    return '';
  }
  return text.replace(/\/+$/, '').split('/')[0].split(':')[0];
}

function requestHost(req: Request): string {
  return firstHeader(req.headers.host).toLowerCase();
}

function forwardedHost(req: Request): string {
  return firstHeader(req.headers['x-forwarded-host']).toLowerCase();
}

function cameThroughPublicApp(req: Request): boolean {
  const forwarded = hostnameOf(forwardedHost(req));
  const host = hostnameOf(requestHost(req));
  if (forwarded === GENEX_PUBLIC_APP_HOST || host === GENEX_PUBLIC_APP_HOST) return true;
  if (firstHeader(req.headers['x-vercel-id']) || firstHeader(req.headers['x-vercel-forwarded-for'])) return true;
  return false;
}

function hitDirectlyOnRender(req: Request): boolean {
  const host = hostnameOf(requestHost(req));
  const forwarded = hostnameOf(forwardedHost(req));
  if (host !== GENEX_RENDER_BACKEND_HOST) return false;
  if (cameThroughPublicApp(req)) return false;
  return !forwarded || forwarded === GENEX_RENDER_BACKEND_HOST;
}

function configuredPublicOrigin(): string {
  return (env('PUBLIC_APP_ORIGIN') || env('APP_URL') || config.appUrl || '').replace(/\/+$/, '');
}

function frontendBase(req: Request): string {
  if (cameThroughPublicApp(req) || hostnameOf(configuredPublicOrigin()) === GENEX_PUBLIC_APP_HOST) {
    return GENEX_PUBLIC_APP_ORIGIN;
  }
  if (config.appUrl) return config.appUrl;
  const origin = req.headers.origin;
  if (typeof origin === 'string' && /^https?:\/\//.test(origin)) return origin.replace(/\/+$/, '');
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  return `${proto}://${req.headers.host || 'localhost:3000'}`;
}

function backendBase(req: Request): string {
  const configured = env('GENEX_AUTH_BASE_URL') || env('RENDER_EXTERNAL_URL');
  if (configured) return configured.replace(/\/+$/, '');
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  return `${proto}://${req.headers.host || 'localhost:3000'}`;
}

/** Google OAuth callback used both to start sign-in and to exchange the code. */
export function googleOAuthRedirectUri(req: Request): string {
  if (hitDirectlyOnRender(req)) {
    return `${GENEX_RENDER_BACKEND_ORIGIN}${GOOGLE_OAUTH_CALLBACK_PATH}`;
  }
  const explicit = env('GENEX_OAUTH_CALLBACK_URL');
  if (explicit) return explicit.replace(/\/+$/, '');
  const publicOrigin = configuredPublicOrigin();
  if (
    cameThroughPublicApp(req) ||
    hostnameOf(publicOrigin) === GENEX_PUBLIC_APP_HOST ||
    hostnameOf(forwardedHost(req)) === GENEX_PUBLIC_APP_HOST
  ) {
    return `${GENEX_PUBLIC_APP_ORIGIN}${GOOGLE_OAUTH_CALLBACK_PATH}`;
  }
  const googleConfigured = env('GOOGLE_REDIRECT_URI');
  if (googleConfigured) return googleConfigured;
  const host = hostnameOf(requestHost(req) || forwardedHost(req));
  if (!host || host === 'localhost' || host === '127.0.0.1') {
    return `${backendBase(req)}${GOOGLE_OAUTH_CALLBACK_PATH}`;
  }
  return `${GENEX_PUBLIC_APP_ORIGIN}${GOOGLE_OAUTH_CALLBACK_PATH}`;
}

function redirectUri(req: Request, provider: GenexProviderId): string {
  if (provider === 'google') return googleOAuthRedirectUri(req);
  if (provider === 'github' && env('GITHUB_REDIRECT_URI')) return env('GITHUB_REDIRECT_URI');
  const map: Record<string, string> = {
    facebook: 'FACEBOOK_REDIRECT_URI',
    worter: 'WORTER_REDIRECT_URI',
  };
  const configured = map[provider] ? env(map[provider]) : '';
  if (configured) return configured;
  return `${backendBase(req)}/api/genex/auth/${provider}/callback`;
}

function googleIdClientId(): string {
  return env('GENEX_GOOGLE_CLIENT_ID') || env('GOOGLE_CLIENT_ID');
}

export function providerInfo(): ProviderInfo[] {
  const accountsReady = Boolean(supabaseConfig()) || localUsersAllowed();
  const accountReason = 'Genex accounts are not connected yet.';
  const googleSecret = env('GOOGLE_CLIENT_SECRET');
  const googleRedirectId = env('GOOGLE_CLIENT_ID');
  const idClient = env('GENEX_GOOGLE_CLIENT_ID');
  const googleReady = Boolean(idClient || (googleRedirectId && googleSecret));
  const githubReady = Boolean(env('GITHUB_CLIENT_ID') && env('GITHUB_CLIENT_SECRET'));
  const facebookReady = Boolean(env('FACEBOOK_APP_ID') && env('FACEBOOK_APP_SECRET'));
  const telegramReady = Boolean(
    env('TELEGRAM_BOT_TOKEN') &&
      (env('TELEGRAM_BOT_USERNAME') || 'ZenVerifyBot') &&
      env('TELEGRAM_LOGIN_DOMAIN')
  );
  const worterReady = Boolean(
    env('WORTER_CLIENT_ID') &&
      env('WORTER_CLIENT_SECRET') &&
      env('WORTER_AUTH_URL') &&
      env('WORTER_TOKEN_URL') &&
      env('WORTER_USERINFO_URL')
  );
  return [
    {
      id: 'google',
      label: 'Google',
      kind: idClient && !googleSecret ? 'google-id-token' : 'redirect',
      enabled: accountsReady && googleReady,
      ...(idClient ? { clientId: googleIdClientId() } : {}),
      ...(accountsReady && googleReady ? {} : { reason: !accountsReady ? accountReason : 'Google sign-in is not switched on yet.' }),
    },
    {
      id: 'github',
      label: 'GitHub',
      kind: 'redirect',
      enabled: accountsReady && githubReady,
      ...(accountsReady && githubReady ? {} : { reason: !accountsReady ? accountReason : 'GitHub sign-in is not switched on yet.' }),
    },
    {
      id: 'facebook',
      label: 'Facebook',
      kind: 'redirect',
      enabled: accountsReady && facebookReady,
      ...(accountsReady && facebookReady ? {} : { reason: !accountsReady ? accountReason : 'Facebook sign-in is not switched on yet.' }),
    },
    {
      id: 'telegram',
      label: 'Telegram',
      kind: 'telegram-widget',
      enabled: accountsReady && telegramReady,
      botUsername: env('TELEGRAM_BOT_USERNAME') || 'ZenVerifyBot',
      ...(accountsReady && telegramReady
        ? {}
        : { reason: !accountsReady ? accountReason : 'Telegram needs the Lurk domain in BotFather.' }),
    },
    {
      id: 'worter',
      label: 'Worter',
      kind: 'oidc',
      enabled: accountsReady && worterReady,
      reason: accountsReady && worterReady ? undefined : !accountsReady ? accountReason : 'Worter sign-in opens when Dasgar adds the app details.',
    },
  ];
}

function providerById(id: string): ProviderInfo | undefined {
  return providerInfo().find((provider) => provider.id === id);
}

async function fetchJson(url: string, init: RequestInit, timeoutMs = 15_000): Promise<Record<string, any>> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const json = (await response.json().catch(() => null)) as Record<string, any> | null;
  if (!response.ok || !json) throw new Error(`Provider returned HTTP ${response.status}.`);
  return json;
}

function formBody(fields: Record<string, string>): string {
  return new URLSearchParams(fields).toString();
}

function trimmedString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Prefer Google's full display name, then given_name. Never invent a handle. */
export function googleProfileName(who: Record<string, unknown>): string | null {
  return trimmedString(who.name) || trimmedString(who.given_name);
}

function nextDisplayName(identity: GenexIdentity, existing?: string | null): string {
  return trimmedString(identity.name) || trimmedString(existing) || trimmedString(identity.email) || 'Genex user';
}

function nextPicture(identity: GenexIdentity, existing?: string | null): string | null {
  return trimmedString(identity.picture) || trimmedString(existing) || null;
}

async function exchangeGoogle(req: Request, code: string): Promise<GenexIdentity> {
  const clientId = env('GOOGLE_CLIENT_ID');
  const clientSecret = env('GOOGLE_CLIENT_SECRET');
  if (!clientId || !clientSecret) throw new GenexAuthError(503, 'google_not_configured', 'Google sign-in is not configured.');
  const token = await fetchJson('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: formBody({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri(req, 'google'),
      grant_type: 'authorization_code',
    }),
  });
  if (typeof token.access_token !== 'string') throw new Error('Google did not return an access token.');
  const who = await fetchJson('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${token.access_token}`, Accept: 'application/json' },
  });
  if (!who.sub) throw new Error('Google did not return a subject.');
  return {
    provider: 'google',
    subject: String(who.sub),
    email: typeof who.email === 'string' ? who.email.toLowerCase() : null,
    name: googleProfileName(who),
    picture: trimmedString(who.picture),
  };
}

export async function verifyGoogleIdToken(idToken: string): Promise<GenexIdentity> {
  const clientId = googleIdClientId();
  if (!clientId) throw new GenexAuthError(503, 'google_not_configured', 'Google sign-in is not configured.');
  if (!idToken || idToken.length > 8192) throw new GenexAuthError(400, 'invalid_token', 'The Google token is missing.');
  const who = await fetchJson(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`, {
    headers: { Accept: 'application/json' },
  });
  if (who.aud !== clientId) throw new GenexAuthError(401, 'invalid_token', 'The Google token belongs to another app.');
  if (!who.sub) throw new GenexAuthError(401, 'invalid_token', 'Google did not return an account.');
  if (who.email && who.email_verified !== 'true' && who.email_verified !== true) {
    throw new GenexAuthError(401, 'email_not_verified', 'Verify your Google email first.');
  }
  return {
    provider: 'google',
    subject: String(who.sub),
    email: typeof who.email === 'string' ? who.email.toLowerCase() : null,
    name: googleProfileName(who),
    picture: trimmedString(who.picture),
  };
}

async function exchangeGithub(req: Request, code: string): Promise<GenexIdentity> {
  const clientId = env('GITHUB_CLIENT_ID');
  const clientSecret = env('GITHUB_CLIENT_SECRET');
  if (!clientId || !clientSecret) throw new GenexAuthError(503, 'github_not_configured', 'GitHub sign-in is not configured.');
  const token = await fetchJson('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri(req, 'github'),
    }),
  });
  if (typeof token.access_token !== 'string') throw new Error('GitHub did not return an access token.');
  const who = await fetchJson('https://api.github.com/user', {
    headers: { Authorization: `Bearer ${token.access_token}`, Accept: 'application/vnd.github+json' },
  });
  let email = typeof who.email === 'string' ? who.email.toLowerCase() : null;
  if (!email) {
    try {
      const emails = await fetch('https://api.github.com/user/emails', {
        headers: { Authorization: `Bearer ${token.access_token}`, Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (emails.ok) {
        const rows = (await emails.json()) as Array<{ email?: string; primary?: boolean; verified?: boolean }>;
        const primary = rows.find((row) => row.primary && row.verified) || rows.find((row) => row.verified);
        if (primary?.email) email = primary.email.toLowerCase();
      }
    } catch {
      // The account can still sign in without an email.
    }
  }
  return {
    provider: 'github',
    subject: String(who.id),
    email,
    name: typeof who.name === 'string' ? who.name : typeof who.login === 'string' ? who.login : null,
    picture: typeof who.avatar_url === 'string' ? who.avatar_url : null,
  };
}

async function exchangeFacebook(req: Request, code: string): Promise<GenexIdentity> {
  const appId = env('FACEBOOK_APP_ID');
  const appSecret = env('FACEBOOK_APP_SECRET');
  if (!appId || !appSecret) throw new GenexAuthError(503, 'facebook_not_configured', 'Facebook sign-in is not configured.');
  const tokenUrl = new URL('https://graph.facebook.com/v21.0/oauth/access_token');
  tokenUrl.searchParams.set('client_id', appId);
  tokenUrl.searchParams.set('client_secret', appSecret);
  tokenUrl.searchParams.set('redirect_uri', redirectUri(req, 'facebook'));
  tokenUrl.searchParams.set('code', code);
  const token = await fetchJson(tokenUrl.toString(), { headers: { Accept: 'application/json' } });
  if (typeof token.access_token !== 'string') throw new Error('Facebook did not return an access token.');
  const who = await fetchJson(
    `https://graph.facebook.com/v21.0/me?fields=id,name,email,picture.type(large)&access_token=${encodeURIComponent(token.access_token)}`,
    { headers: { Accept: 'application/json' } }
  );
  return {
    provider: 'facebook',
    subject: String(who.id),
    email: typeof who.email === 'string' ? who.email.toLowerCase() : null,
    name: typeof who.name === 'string' ? who.name : null,
    picture: typeof who.picture?.data?.url === 'string' ? who.picture.data.url : null,
  };
}

async function exchangeWorter(req: Request, code: string): Promise<GenexIdentity> {
  const clientId = env('WORTER_CLIENT_ID');
  const clientSecret = env('WORTER_CLIENT_SECRET');
  const tokenUrl = env('WORTER_TOKEN_URL');
  const userInfoUrl = env('WORTER_USERINFO_URL');
  if (!clientId || !clientSecret || !tokenUrl || !userInfoUrl) {
    throw new GenexAuthError(503, 'worter_not_configured', 'Worter sign-in is not configured.');
  }
  const token = await fetchJson(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: formBody({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri(req, 'worter'),
      grant_type: 'authorization_code',
    }),
  });
  if (typeof token.access_token !== 'string') throw new Error('Worter did not return an access token.');
  const who = await fetchJson(userInfoUrl, {
    headers: { Authorization: `Bearer ${token.access_token}`, Accept: 'application/json' },
  });
  const subject = who.sub || who.id;
  if (!subject) throw new Error('Worter did not return an account id.');
  return {
    provider: 'worter',
    subject: String(subject),
    email: typeof who.email === 'string' ? who.email.toLowerCase() : null,
    name: typeof who.name === 'string' ? who.name : typeof who.preferred_username === 'string' ? who.preferred_username : null,
    picture: typeof who.picture === 'string' ? who.picture : null,
  };
}

function authorizeUrl(req: Request, provider: GenexProviderId, state: string): string {
  if (provider === 'google') {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', env('GOOGLE_CLIENT_ID'));
    url.searchParams.set('redirect_uri', redirectUri(req, 'google'));
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', state);
    url.searchParams.set('prompt', 'select_account');
    return url.toString();
  }
  if (provider === 'github') {
    const url = new URL('https://github.com/login/oauth/authorize');
    url.searchParams.set('client_id', env('GITHUB_CLIENT_ID'));
    url.searchParams.set('redirect_uri', redirectUri(req, 'github'));
    url.searchParams.set('scope', 'read:user user:email');
    url.searchParams.set('state', state);
    return url.toString();
  }
  if (provider === 'facebook') {
    const url = new URL('https://www.facebook.com/v21.0/dialog/oauth');
    url.searchParams.set('client_id', env('FACEBOOK_APP_ID'));
    url.searchParams.set('redirect_uri', redirectUri(req, 'facebook'));
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'email,public_profile');
    url.searchParams.set('state', state);
    return url.toString();
  }
  if (provider === 'worter') {
    const url = new URL(env('WORTER_AUTH_URL'));
    url.searchParams.set('client_id', env('WORTER_CLIENT_ID'));
    url.searchParams.set('redirect_uri', redirectUri(req, 'worter'));
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', env('WORTER_SCOPES') || 'openid email profile');
    url.searchParams.set('state', state);
    return url.toString();
  }
  throw new GenexAuthError(400, 'invalid_provider', 'This provider does not use a redirect.');
}

/** Telegram Login Widget check. The bot token never leaves the server. */
export function verifyTelegramPayload(body: Record<string, unknown>, now = Date.now()): GenexIdentity {
  const botToken = env('TELEGRAM_BOT_TOKEN');
  if (!botToken) throw new GenexAuthError(503, 'telegram_not_configured', 'Telegram sign-in is not configured.');
  const hash = typeof body.hash === 'string' ? body.hash : '';
  if (!hash) throw new GenexAuthError(401, 'invalid_token', 'Telegram did not return a signature.');
  const pairs: string[] = [];
  for (const key of Object.keys(body).sort()) {
    if (key === 'hash') continue;
    const value = body[key];
    if (value === undefined || value === null) continue;
    pairs.push(`${key}=${String(value)}`);
  }
  const secret = crypto.createHash('sha256').update(botToken).digest();
  const expected = crypto.createHmac('sha256', secret).update(pairs.join('\n')).digest('hex');
  if (!safeEqual(hash.toLowerCase(), expected)) throw new GenexAuthError(401, 'invalid_token', 'Telegram signature check failed.');
  const authDate = Number(body.auth_date);
  if (!Number.isFinite(authDate) || authDate * 1000 < now - 24 * 60 * 60 * 1000) {
    throw new GenexAuthError(401, 'expired_token', 'This Telegram sign-in is too old. Try again.');
  }
  const id = typeof body.id === 'number' || typeof body.id === 'string' ? String(body.id) : '';
  if (!id) throw new GenexAuthError(401, 'invalid_token', 'Telegram did not return an account id.');
  const name = [body.first_name, body.last_name].filter((part) => typeof part === 'string' && part).join(' ');
  return {
    provider: 'telegram',
    subject: id,
    email: null,
    name: name || (typeof body.username === 'string' ? body.username : 'Telegram user'),
    picture: typeof body.photo_url === 'string' ? body.photo_url : null,
  };
}

function localStorePath(): string {
  return path.join(config.dataDir, 'genex_users.json');
}

function readLocalStore(): LocalStore {
  try {
    const raw = fs.readFileSync(localStorePath(), 'utf8');
    const parsed = JSON.parse(raw) as LocalStore;
    return parsed && typeof parsed.users === 'object' ? parsed : { users: {} };
  } catch {
    return { users: {} };
  }
}

function writeLocalStore(store: LocalStore): void {
  fs.mkdirSync(path.dirname(localStorePath()), { recursive: true });
  const temp = `${localStorePath()}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(store, null, 2));
  fs.renameSync(temp, localStorePath());
}

function localUsersAllowed(): boolean {
  const value = env('GENEX_ALLOW_LOCAL_USERS');
  if (value === '1' || value.toLowerCase() === 'true') return true;
  if (value === '0' || value.toLowerCase() === 'false') return false;
  return !config.isProd;
}

function localUserFor(identity: GenexIdentity): GenexUser {
  const store = readLocalStore();
  const identityKey = `${identity.provider}:${identity.subject}`;
  const email = identity.email?.toLowerCase() || null;
  let existing = Object.values(store.users).find((user) => user.identities[identityKey]);
  if (!existing && email) existing = Object.values(store.users).find((user) => (user.email || '').toLowerCase() === email);
  if (existing) {
    existing.identities[identityKey] = identity.subject;
    existing.email = existing.email || email;
    existing.name = nextDisplayName(identity, existing.name);
    existing.picture = nextPicture(identity, existing.picture);
    existing.providers = Array.from(new Set([...existing.providers, identity.provider]));
    existing.provider = identity.provider;
    writeLocalStore(store);
    return existing;
  }
  const id = `genex_${crypto.randomBytes(12).toString('hex')}`;
  const user: StoredUser = {
    id,
    email,
    name: nextDisplayName(identity),
    picture: nextPicture(identity),
    provider: identity.provider,
    providers: [identity.provider],
    createdAt: Date.now(),
    identities: { [identityKey]: identity.subject },
  };
  store.users[id] = user;
  writeLocalStore(store);
  return user;
}

function supabaseConfig(): { url: string; key: string } | null {
  const key = env('GENEX_SUPABASE_SERVICE_ROLE_KEY') || env('SUPABASE_SERVICE_ROLE_KEY') || env('SUPABASE_KEY');
  if (!key) return null;
  const url = (env('GENEX_SUPABASE_URL') || env('SUPABASE_URL') || 'https://kzagfmyxdqadtbhqetvf.supabase.co').replace(/\/+$/, '');
  return { url, key };
}

function supabaseHeaders(configValue: { key: string }): Record<string, string> {
  return {
    apikey: configValue.key,
    Authorization: `Bearer ${configValue.key}`,
    'Content-Type': 'application/json',
  };
}

interface SupabaseUser {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, any>;
}

function metadataFor(identity: GenexIdentity, existing?: SupabaseUser): Record<string, any> {
  const old = existing?.user_metadata || {};
  const identities = { ...(old.genex_identities || {}), [`${identity.provider}:${identity.subject}`]: identity.subject };
  const providers = Array.from(new Set([...(Array.isArray(old.genex_providers) ? old.genex_providers : []), identity.provider]));
  const displayName = nextDisplayName(identity, old.full_name || old.name);
  return {
    ...old,
    full_name: displayName,
    name: displayName,
    avatar_url: nextPicture(identity, old.avatar_url),
    genex_identities: identities,
    genex_providers: providers,
    genex_primary_provider: identity.provider,
  };
}

async function supabaseUserFor(identity: GenexIdentity): Promise<GenexUser> {
  const configValue = supabaseConfig();
  if (!configValue) throw new GenexAuthError(503, 'accounts_not_connected', 'Genex accounts are not connected yet.');
  const identityKey = `${identity.provider}:${identity.subject}`;
  const email = identity.email?.toLowerCase() || `telegram_${identity.subject}@telegram.genex.dev`;
  const headers = supabaseHeaders(configValue);

  let existing: SupabaseUser | null = null;
  for (let page = 1; page <= 10 && !existing; page += 1) {
    const response = await fetch(`${configValue.url}/auth/v1/admin/users?page=${page}&per_page=200`, {
      headers,
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new GenexAuthError(502, 'accounts_unavailable', 'The Genex account service did not answer.');
    const data = (await response.json().catch(() => null)) as { users?: SupabaseUser[] } | SupabaseUser[] | null;
    const users = Array.isArray(data) ? data : data?.users || [];
    existing =
      users.find((user) => Boolean(user.user_metadata?.genex_identities?.[identityKey])) ||
      users.find((user) => (user.email || '').toLowerCase() === email) ||
      null;
    if (users.length < 200) break;
  }

  if (existing) {
    const response = await fetch(`${configValue.url}/auth/v1/admin/users/${encodeURIComponent(existing.id)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ user_metadata: metadataFor(identity, existing), email_confirm: true }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new GenexAuthError(502, 'accounts_unavailable', 'Could not update the Genex account.');
    const updated = (await response.json().catch(() => existing)) as SupabaseUser;
    const providers = updated.user_metadata?.genex_providers || [identity.provider];
    return {
      id: updated.id || existing.id,
      email: identity.email || null,
      name: nextDisplayName(identity, updated.user_metadata?.full_name || existing.user_metadata?.full_name),
      picture: nextPicture(identity, updated.user_metadata?.avatar_url || existing.user_metadata?.avatar_url),
      provider: identity.provider,
      providers,
      createdAt: 0,
    };
  }

  const create = await fetch(`${configValue.url}/auth/v1/admin/users`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      email,
      email_confirm: true,
      user_metadata: metadataFor(identity),
      app_metadata: { provider: identity.provider, providers: [identity.provider] },
    }),
    signal: AbortSignal.timeout(12_000),
  });
  const created = (await create.json().catch(() => null)) as SupabaseUser | null;
  if (!create.ok || !created?.id) {
    throw new GenexAuthError(502, 'accounts_unavailable', 'Could not create the Genex account.');
  }
  return {
    id: created.id,
    email: identity.email || null,
    name: nextDisplayName(identity),
    picture: nextPicture(identity),
    provider: identity.provider,
    providers: [identity.provider],
    createdAt: Date.now(),
  };
}

export async function resolveGenexUser(identity: GenexIdentity): Promise<GenexUser> {
  if (supabaseConfig()) return supabaseUserFor(identity);
  if (localUsersAllowed()) return localUserFor(identity);
  throw new GenexAuthError(
    503,
    'accounts_not_connected',
    'Genex accounts are not connected yet. Add the shared Supabase service role key.'
  );
}

function issueSession(req: Request, res: Response, user: GenexUser): { token: string; expiresAt: string } {
  const session = signGenexSession(user);
  attachGenexSessionCookie(req, res, session.token);
  return session;
}

function setSession(req: Request, res: Response, user: GenexUser, status = 200): void {
  const { token, expiresAt } = issueSession(req, res, user);
  res.status(status).json({
    token,
    tokenType: 'Bearer',
    expiresAt,
    user: {
      uid: user.id,
      email: user.email,
      displayName: user.name,
      photoURL: user.picture,
      providerId: user.provider,
      providerIds: user.providers,
    },
  });
}

function authErrorMessage(error: unknown): string {
  if (error instanceof GenexAuthError) return error.message;
  return 'Sign-in did not finish. Please try again.';
}

function redirectWithError(req: Request, res: Response, message: string): void {
  const target = new URL(frontendBase(req));
  target.searchParams.set('genex_error', message);
  res.redirect(303, target.toString());
}

function redirectWithSuccess(req: Request, res: Response, returnTo: string, exchangeToken: string): void {
  const target = new URL(returnTo || '/', frontendBase(req));
  target.searchParams.set('genex_token', exchangeToken);
  res.redirect(303, target.toString());
}

export function registerGenexAuthRoutes(app: Express): void {
  const allowedOrigins = new Set(
    [config.appUrl, ...config.corsOrigins, ...env('GENEX_APP_ORIGINS').split(',')]
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );
  app.use('/api/genex/auth', (req: Request, res: Response, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/+$/, '') : '';
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/genex/auth/providers', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ providers: providerInfo() });
  });

  app.get('/api/genex/auth/me', (req: Request, res: Response) => {
    const session = readGenexSession(req);
    res.setHeader('Cache-Control', 'no-store');
    if (!session) {
      res.json({ user: null });
      return;
    }
    const user = session.user;
    res.json({
      user: {
        uid: user.id,
        email: user.email,
        displayName: user.name,
        photoURL: user.picture,
        providerId: user.provider,
        providerIds: user.providers,
      },
      expiresAt: new Date(session.claims.exp * 1000).toISOString(),
    });
  });

  /** Any Genex app can check a token here. Send Authorization: Bearer <token>. */
  app.get('/api/genex/auth/session', (req: Request, res: Response) => {
    const session = readGenexSession(req);
    res.setHeader('Cache-Control', 'no-store');
    if (!session) {
      res.status(401).json({ error: { code: 'invalid_session', message: 'Sign in again.' } });
      return;
    }
    res.json({
      user: {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
        picture: session.user.picture,
        providers: session.user.providers,
      },
      expiresAt: new Date(session.claims.exp * 1000).toISOString(),
    });
  });

  app.post('/api/genex/auth/logout', (req: Request, res: Response) => {
    clearGenexSessionCookie(req, res);
    res.json({ ok: true });
  });

  /** Turns the short token from an OAuth callback into a cookie on this origin. */
  app.post('/api/genex/auth/exchange', (req: Request, res: Response) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const claims = verifyGenexSession(token);
    if (!claims) {
      res.status(401).json({ error: { code: 'invalid_token', message: 'This sign-in link expired. Please try again.' } });
      return;
    }
    setSession(req, res, userFromClaims(claims));
  });

  app.post('/api/genex/auth/google/id-token', async (req: Request, res: Response) => {
    try {
      const idToken = typeof req.body?.credential === 'string' ? req.body.credential : req.body?.idToken;
      if (typeof idToken !== 'string' || !idToken.trim()) {
        throw new GenexAuthError(400, 'invalid_token', 'Google did not return a token.');
      }
      const identity = await verifyGoogleIdToken(idToken.trim());
      const user = await resolveGenexUser(identity);
      setSession(req, res, user);
    } catch (error) {
      res.status(error instanceof GenexAuthError ? error.status : 500).json({
        error: { code: error instanceof GenexAuthError ? error.code : 'auth_failed', message: authErrorMessage(error) },
      });
    }
  });

  app.post('/api/genex/auth/telegram', async (req: Request, res: Response) => {
    try {
      const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const identity = verifyTelegramPayload(body);
      const user = await resolveGenexUser(identity);
      setSession(req, res, user);
    } catch (error) {
      res.status(error instanceof GenexAuthError ? error.status : 500).json({
        error: { code: error instanceof GenexAuthError ? error.code : 'auth_failed', message: authErrorMessage(error) },
      });
    }
  });

  app.get('/api/genex/auth/:provider/start', (req: Request, res: Response) => {
    const provider = req.params.provider as GenexProviderId;
    const info = providerById(provider);
    const frontend = new URL(frontendBase(req));
    if (!info || !PROVIDERS.includes(provider) || provider === 'telegram') {
      frontend.searchParams.set('genex_error', 'This sign-in method is not available.');
      res.redirect(303, frontend.toString());
      return;
    }
    if (!info.enabled) {
      frontend.searchParams.set('genex_error', info.reason || 'This sign-in method is not switched on yet.');
      res.redirect(303, frontend.toString());
      return;
    }
    try {
      const state = statePayload({
        provider,
        returnTo: safeReturnTo(req.query.returnTo),
        nonce: crypto.randomBytes(16).toString('hex'),
        exp: Date.now() + STATE_TTL_SECONDS * 1000,
      });
      appendCookie(
        res,
        `${STATE_COOKIE}=${encodeURIComponent(state)}; Path=/api/genex/auth; HttpOnly; ${cookieSecurity(req)}; Max-Age=${STATE_TTL_SECONDS}`
      );
      res.redirect(303, authorizeUrl(req, provider, state));
    } catch (error) {
      redirectWithError(req, res, authErrorMessage(error));
    }
  });

  const callback = async (req: Request, res: Response, providerOverride?: GenexProviderId) => {
    const provider = providerOverride || (req.params as Record<string, string>).provider as GenexProviderId;
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const savedState = parseCookies(req)[STATE_COOKIE] || '';
    const decoded = readState(state);
    if (!decoded || decoded.provider !== provider || !code || (savedState && savedState !== state)) {
      redirectWithError(req, res, 'The sign-in link expired or did not match. Please try again.');
      return;
    }
    try {
      const identity =
        provider === 'google'
          ? await exchangeGoogle(req, code)
          : provider === 'github'
            ? await exchangeGithub(req, code)
            : provider === 'facebook'
              ? await exchangeFacebook(req, code)
              : provider === 'worter'
                ? await exchangeWorter(req, code)
                : null;
      if (!identity) throw new GenexAuthError(400, 'invalid_provider', 'This provider is not available.');
      const user = await resolveGenexUser(identity);
      redirectWithSuccess(req, res, decoded.returnTo, signGenexExchange(user));
    } catch (error) {
      redirectWithError(req, res, authErrorMessage(error));
    }
  };

  app.get('/api/genex/auth/:provider/callback', (req, res, next) => {
    void callback(req, res).catch(next);
  });
  // The existing GitHub OAuth app already points here.
  app.get('/api/connectors/github/callback', (req, res, next) => {
    void callback(req, res, 'github').catch(next);
  });
}

export function getGenexAuthStatus(): { connected: boolean; localFallback: boolean; providers: ProviderInfo[] } {
  return {
    connected: Boolean(supabaseConfig()),
    localFallback: !supabaseConfig() && localUsersAllowed(),
    providers: providerInfo(),
  };
}
