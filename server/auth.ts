import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { config } from './config';

export interface LurkUser {
  id: string;
  ip: string;
  kind: 'anon' | 'user';
  isNewUid?: boolean;
  email?: string;
  displayName?: string;
  photoURL?: string;
  providerId?: string;
}

export interface AuthSessionData {
  uid: string;
  email?: string;
  displayName?: string;
  photoURL?: string;
  providerId?: string;
  exp: number;
}

export function signUid(uid: string, secret = config.cookieSecret): string {
  const hmac = crypto.createHmac('sha256', secret).update(uid).digest('hex');
  return `${uid}.${hmac}`;
}

export function verifyUid(signedVal: string, secret = config.cookieSecret): string | null {
  if (!signedVal || typeof signedVal !== 'string') return null;
  const dotIdx = signedVal.lastIndexOf('.');
  if (dotIdx === -1) return null;
  const uid = signedVal.slice(0, dotIdx);
  const sig = signedVal.slice(dotIdx + 1);
  if (!uid || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(uid).digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  try {
    return crypto.timingSafeEqual(a, b) ? uid : null;
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function getEffectiveIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    const first = forwarded.split(',')[0].trim();
    if (first) return first;
  }
  return (req.ip || req.socket.remoteAddress || '127.0.0.1').replace(/^::ffff:/, '');
}

function appendSetCookieHeader(res: Response, cookieStr: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) res.setHeader('Set-Cookie', cookieStr);
  else if (Array.isArray(existing)) res.setHeader('Set-Cookie', [...existing, cookieStr]);
  else res.setHeader('Set-Cookie', [String(existing), cookieStr]);
}

function cookieSecurity(req: Request): string {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  return isSecure ? 'SameSite=None; Secure' : 'SameSite=Lax';
}

export function attachLurkUidCookie(req: Request, res: Response, uid: string): void {
  const signed = signUid(uid);
  const cookieStr = `lurk_uid=${encodeURIComponent(signed)}; Path=/; HttpOnly; ${cookieSecurity(req)}; Max-Age=31536000`;
  appendSetCookieHeader(res, cookieStr);
}

export function signAuthSession(payload: AuthSessionData, secret = config.cookieSecret): string {
  const dataB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(dataB64).digest('hex');
  return `${dataB64}.${sig}`;
}

export function verifyAuthSession(token: string, secret = config.cookieSecret): AuthSessionData | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.lastIndexOf('.');
  if (dotIdx === -1) return null;
  const dataB64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!dataB64 || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(dataB64).digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  try {
    if (!crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(dataB64, 'base64url').toString('utf8')) as AuthSessionData;
    if (!parsed || typeof parsed.uid !== 'string' || !parsed.uid) return null;
    if (typeof parsed.exp === 'number' && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function attachAuthSessionCookie(
  req: Request,
  res: Response,
  session: Omit<AuthSessionData, 'exp'>,
  ttlMs = 7 * 24 * 60 * 60 * 1000
): void {
  const payload: AuthSessionData = { ...session, exp: Date.now() + ttlMs };
  const token = signAuthSession(payload);
  const cookieStr = `lurk_auth=${encodeURIComponent(token)}; Path=/; HttpOnly; ${cookieSecurity(req)}; Max-Age=${Math.floor(ttlMs / 1000)}`;
  appendSetCookieHeader(res, cookieStr);
}

export function clearAuthSessionCookie(req: Request, res: Response): void {
  const cookieStr = `lurk_auth=; Path=/; HttpOnly; ${cookieSecurity(req)}; Max-Age=0`;
  appendSetCookieHeader(res, cookieStr);
}

export function getUser(req: Request, res?: Response): LurkUser {
  if ((req as any)._lurkUser) return (req as any)._lurkUser;
  const cookies = parseCookieHeader(req.headers.cookie);
  const ip = getEffectiveIp(req);
  const authorization = req.headers.authorization;
  const bearer = typeof authorization === 'string' && /^Bearer\s+/i.test(authorization)
    ? authorization.replace(/^Bearer\s+/i, '').trim()
    : '';
  const rawAuthCookie = cookies['lurk_auth'] || (bearer.startsWith('auth.') ? bearer.slice(5) : '');
  if (rawAuthCookie) {
    const authSession = verifyAuthSession(rawAuthCookie);
    if (authSession) {
      const authedUser: LurkUser = {
        id: authSession.uid,
        ip,
        kind: 'user',
        email: authSession.email,
        displayName: authSession.displayName,
        photoURL: authSession.photoURL,
        providerId: authSession.providerId,
      };
      (req as any)._lurkUser = authedUser;
      return authedUser;
    }
  }

  const rawCookie = cookies['lurk_uid'];
  let uid: string | null = bearer && !bearer.startsWith('auth.') ? verifyUid(bearer) : null;
  let isNewUid = false;
  if (!uid && rawCookie) uid = verifyUid(rawCookie);
  if (!uid) {
    uid = crypto.randomUUID();
    isNewUid = true;
    if (res) attachLurkUidCookie(req, res, uid);
  }
  const user: LurkUser = { id: uid, ip, kind: 'anon', isNewUid };
  (req as any)._lurkUser = user;
  return user;
}
