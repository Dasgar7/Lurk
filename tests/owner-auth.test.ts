import { describe, it, expect, vi } from 'vitest';
import type { Request, Response } from 'express';
import {
  isOwnerRequest,
  requireOwner,
  signAuthSession,
  verifyAuthSession,
  getUser,
  signUid,
} from '../server/auth';
import { config } from '../server/config';

describe('Owner Authorization & requireOwner Middleware', () => {
  it('accepts a signed anonymous bearer token for native clients', () => {
    const uid = 'native-test-user';
    const req = {
      headers: { authorization: `Bearer ${signUid(uid)}` },
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as Request;
    expect(getUser(req).id).toBe(uid);
    expect(getUser(req).kind).toBe('anon');
  });

  it('accepts a signed authenticated bearer token for native clients', () => {
    const token = signAuthSession({ uid: 'native-auth-user', exp: Date.now() + 60_000 });
    const req = {
      headers: { authorization: `Bearer auth.${token}` },
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as Request;
    expect(getUser(req).id).toBe('native-auth-user');
    expect(getUser(req).kind).toBe('user');
  });

  it('authenticates valid owner token using timing-safe comparison', () => {
    config.ownerToken = 'test-secret-token-12345';

    const req = {
      headers: {
        'x-lurk-owner': 'test-secret-token-12345',
      },
    } as unknown as Request;

    expect(isOwnerRequest(req)).toBe(true);
  });

  it('rejects incorrect owner token', () => {
    config.ownerToken = 'test-secret-token-12345';

    const req = {
      headers: {
        'x-lurk-owner': 'wrong-token-attempt',
      },
    } as unknown as Request;

    expect(isOwnerRequest(req)).toBe(false);
  });

  it('rejects missing x-lurk-owner header', () => {
    config.ownerToken = 'test-secret-token-12345';

    const req = {
      headers: {},
    } as unknown as Request;

    expect(isOwnerRequest(req)).toBe(false);
  });

  it('rejects requests when LURK_OWNER_TOKEN is unset or placeholder', () => {
    config.ownerToken = '';
    const req1 = {
      headers: { 'x-lurk-owner': 'anything' },
    } as unknown as Request;
    expect(isOwnerRequest(req1)).toBe(false);

    config.ownerToken = 'YOUR_OWNER_TOKEN';
    const req2 = {
      headers: { 'x-lurk-owner': 'YOUR_OWNER_TOKEN' },
    } as unknown as Request;
    expect(isOwnerRequest(req2)).toBe(false);
  });

  it('requireOwner calls next() for authenticated owners', () => {
    config.ownerToken = 'test-secret-token-12345';
    const req = {
      headers: { 'x-lurk-owner': 'test-secret-token-12345' },
    } as unknown as Request;
    const res = {} as Response;
    const next = vi.fn();

    requireOwner(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('requireOwner returns 403 Forbidden for non-owners', () => {
    config.ownerToken = 'test-secret-token-12345';
    const req = {
      headers: { 'x-lurk-owner': 'invalid' },
    } as unknown as Request;

    let responseStatus = 0;
    let responseBody: any = null;

    const res = {
      status: (code: number) => {
        responseStatus = code;
        return {
          json: (body: any) => {
            responseBody = body;
          },
        };
      },
    } as unknown as Response;

    const next = vi.fn();

    requireOwner(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(responseStatus).toBe(403);
    expect(responseBody.error).toContain('Forbidden');
  });
});

describe('Auth Session Signing & Verification', () => {
  it('signs and verifies a valid auth session payload', () => {
    const token = signAuthSession(
      {
        uid: 'firebase-uid-123',
        email: 'dev@example.com',
        displayName: 'Dev User',
        providerId: 'google.com',
        exp: Date.now() + 60_000,
      },
      'unit-test-secret'
    );

    const verified = verifyAuthSession(token, 'unit-test-secret');
    expect(verified).not.toBeNull();
    expect(verified?.uid).toBe('firebase-uid-123');
    expect(verified?.email).toBe('dev@example.com');
    expect(verified?.providerId).toBe('google.com');
  });

  it('rejects tampered auth session tokens', () => {
    const token = signAuthSession(
      {
        uid: 'firebase-uid-123',
        providerId: 'github.com',
        exp: Date.now() + 60_000,
      },
      'unit-test-secret'
    );

    const [payload, sig] = token.split('.');
    const tampered = `${payload.slice(0, -1)}X.${sig}`;
    expect(verifyAuthSession(tampered, 'unit-test-secret')).toBeNull();
    expect(verifyAuthSession(token, 'wrong-secret')).toBeNull();
  });

  it('rejects expired auth session tokens', () => {
    const token = signAuthSession(
      {
        uid: 'firebase-uid-123',
        providerId: 'google.com',
        exp: Date.now() - 1000,
      },
      'unit-test-secret'
    );

    expect(verifyAuthSession(token, 'unit-test-secret')).toBeNull();
  });

  it('prefers valid lurk_auth session cookie over anonymous fallback in getUser()', () => {
    const token = signAuthSession({
      uid: 'uid-google-999',
      displayName: 'Alice',
      email: 'alice@example.com',
      providerId: 'google.com',
      exp: Date.now() + 60_000,
    });

    const req = {
      headers: {
        cookie: `lurk_auth=${encodeURIComponent(token)}`,
      },
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as Request;

    const user = getUser(req);
    expect(user.kind).toBe('user');
    expect(user.id).toBe('uid-google-999');
    expect(user.displayName).toBe('Alice');
    expect(user.providerId).toBe('google.com');
  });
});
