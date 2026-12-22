import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { config } from './config';
import { readGenexSession } from './genexAuth';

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

export function getUser(req: Request, res?: Response): LurkUser {
  if ((req as any)._lurkUser) return (req as any)._lurkUser;
  const ip = getEffectiveIp(req);

  // A Genex account session always wins over the guest cookie.
  const genex = readGenexSession(req);
  if (genex) {
    const authedUser: LurkUser = {
      id: genex.user.id,
      ip,
      kind: 'user',
      email: genex.user.email || undefined,
      displayName: genex.user.name,
      photoURL: genex.user.picture || undefined,
      providerId: genex.user.provider,
    };
    (req as any)._lurkUser = authedUser;
    return authedUser;
  }

  const cookies = parseCookieHeader(req.headers.cookie);
  const authorization = req.headers.authorization;
  const bearer = typeof authorization === 'string' && /^Bearer\s+/i.test(authorization)
    ? authorization.replace(/^Bearer\s+/i, '').trim()
    : '';
  let uid: string | null = null;
  let isNewUid = false;
  if (bearer) uid = verifyUid(bearer);
  if (!uid && cookies['lurk_uid']) uid = verifyUid(cookies['lurk_uid']);
  if (!uid) {
    uid = crypto.randomUUID();
    isNewUid = true;
    if (res) attachLurkUidCookie(req, res, uid);
  }
  const user: LurkUser = { id: uid, ip, kind: 'anon', isNewUid };
  (req as any)._lurkUser = user;
  return user;
}
