import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ENV_KEYS = [
  'GENEX_AUTH_SECRET',
  'GENEX_SUPABASE_SERVICE_ROLE_KEY',
  'GENEX_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_KEY',
  'SUPABASE_URL',
  'GENEX_ALLOW_LOCAL_USERS',
  'GENEX_GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'FACEBOOK_APP_ID',
  'FACEBOOK_APP_SECRET',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_BOT_USERNAME',
  'WORTER_CLIENT_ID',
  'WORTER_CLIENT_SECRET',
  'WORTER_AUTH_URL',
  'WORTER_TOKEN_URL',
  'WORTER_USERINFO_URL',
  'LURK_DATA_DIR',
  'GENEX_OAUTH_CALLBACK_URL',
  'PUBLIC_APP_ORIGIN',
  'APP_URL',
  'GOOGLE_REDIRECT_URI',
  'GENEX_AUTH_BASE_URL',
  'RENDER_EXTERNAL_URL',
];

let tempDir = '';

beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'genex-auth-test-'));
  process.env.LURK_DATA_DIR = tempDir;
  process.env.GENEX_AUTH_SECRET = 'test-genex-secret';
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function telegramHash(token: string, data: Record<string, string>): string {
  const check = Object.keys(data)
    .sort()
    .map((key) => `${key}=${data[key]}`)
    .join('\n');
  const secret = crypto.createHash('sha256').update(token).digest();
  return crypto.createHmac('sha256', secret).update(check).digest('hex');
}

describe('Genex sessions', () => {
  it('signs a session and rejects a changed token', async () => {
    const { signGenexSession, verifyGenexSession } = await import('../server/genexAuth');
    const user = {
      id: 'user-1',
      email: 'a@example.com',
      name: 'Ada',
      picture: null,
      provider: 'google' as const,
      providers: ['google' as const],
      createdAt: 1,
    };
    const { token } = signGenexSession(user);
    const claims = verifyGenexSession(token);
    expect(claims?.sub).toBe('user-1');
    expect(claims?.iss).toBe('genex-auth');
    const parts = token.split('.');
    const changed = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -1)}x`;
    expect(verifyGenexSession(changed)).toBeNull();
  });

  it('rejects an expired session', async () => {
    const { signGenexSession, verifyGenexSession } = await import('../server/genexAuth');
    const user = {
      id: 'user-2',
      email: null,
      name: 'Old',
      picture: null,
      provider: 'telegram' as const,
      providers: ['telegram' as const],
      createdAt: 1,
    };
    const { token } = signGenexSession(user);
    expect(verifyGenexSession(token, Date.now() + 31 * 24 * 60 * 60 * 1000)).toBeNull();
  });

  it('keeps return paths on the same site', async () => {
    const { safeReturnTo } = await import('../server/genexAuth');
    expect(safeReturnTo('/workspace')).toBe('/workspace');
    expect(safeReturnTo('//evil.example')).toBe('/');
    expect(safeReturnTo('https://evil.example')).toBe('/');
    expect(safeReturnTo('\\\\evil')).toBe('/');
    expect(safeReturnTo('')).toBe('/');
  });
});

describe('Genex providers', () => {
  it('keeps providers off until their keys exist', async () => {
    const { providerInfo } = await import('../server/genexAuth');
    const providers = providerInfo();
    expect(providers.map((provider) => provider.id)).toEqual(['google', 'github', 'facebook', 'telegram', 'worter']);
    expect(providers.every((provider) => !provider.enabled)).toBe(true);
    expect(providers.find((provider) => provider.id === 'worter')?.reason).toMatch(/Worter/);
  });

  it('marks configured providers as ready', async () => {
    process.env.GENEX_GOOGLE_CLIENT_ID = 'google-client';
    process.env.GITHUB_CLIENT_ID = 'github-client';
    process.env.GITHUB_CLIENT_SECRET = 'github-secret';
    process.env.FACEBOOK_APP_ID = 'facebook-id';
    process.env.FACEBOOK_APP_SECRET = 'facebook-secret';
    process.env.TELEGRAM_BOT_TOKEN = '123:token';
    process.env.TELEGRAM_BOT_USERNAME = 'ZenVerifyBot';
    process.env.TELEGRAM_LOGIN_DOMAIN = 'lurk-vibe.vercel.app';
    const { providerInfo } = await import('../server/genexAuth');
    const providers = providerInfo();
    expect(providers.find((provider) => provider.id === 'google')?.enabled).toBe(true);
    expect(providers.find((provider) => provider.id === 'google')?.kind).toBe('google-id-token');
    expect(providers.find((provider) => provider.id === 'github')?.enabled).toBe(true);
    expect(providers.find((provider) => provider.id === 'facebook')?.enabled).toBe(true);
    expect(providers.find((provider) => provider.id === 'telegram')?.enabled).toBe(true);
    expect(providers.find((provider) => provider.id === 'worter')?.enabled).toBe(false);
  });
});

function fakeReq(headers: Record<string, string>): { headers: Record<string, string>; protocol: string; secure: boolean } {
  return { headers, protocol: 'https', secure: true };
}

describe('Google OAuth callback URL', () => {
  it('uses the Vercel callback when the request comes through lurk-vibe.vercel.app', async () => {
    const { googleOAuthRedirectUri } = await import('../server/genexAuth');
    expect(
      googleOAuthRedirectUri(
        fakeReq({
          host: 'lurk-backend-od55.onrender.com',
          'x-forwarded-host': 'lurk-vibe.vercel.app',
        }) as any
      )
    ).toBe('https://lurk-vibe.vercel.app/api/genex/auth/google/callback');
  });

  it('uses PUBLIC_APP_ORIGIN, APP_URL, or GENEX_OAUTH_CALLBACK_URL for the Vercel callback', async () => {
    process.env.PUBLIC_APP_ORIGIN = 'https://lurk-vibe.vercel.app';
    let auth = await import('../server/genexAuth');
    expect(
      auth.googleOAuthRedirectUri(
        fakeReq({
          host: 'lurk-backend-od55.onrender.com',
          'x-forwarded-host': 'lurk-vibe.vercel.app',
        }) as any
      )
    ).toBe('https://lurk-vibe.vercel.app/api/genex/auth/google/callback');

    vi.resetModules();
    delete process.env.PUBLIC_APP_ORIGIN;
    process.env.APP_URL = 'https://lurk-vibe.vercel.app';
    auth = await import('../server/genexAuth');
    expect(auth.googleOAuthRedirectUri(fakeReq({ host: 'example.internal' }) as any)).toBe(
      'https://lurk-vibe.vercel.app/api/genex/auth/google/callback'
    );

    vi.resetModules();
    process.env.GENEX_OAUTH_CALLBACK_URL = 'https://lurk-vibe.vercel.app/api/genex/auth/google/callback';
    auth = await import('../server/genexAuth');
    expect(
      auth.googleOAuthRedirectUri(
        fakeReq({
          host: 'lurk-backend-od55.onrender.com',
          'x-forwarded-host': 'lurk-vibe.vercel.app',
        }) as any
      )
    ).toBe('https://lurk-vibe.vercel.app/api/genex/auth/google/callback');
  });

  it('keeps the Render callback when the backend is hit directly', async () => {
    process.env.GENEX_AUTH_BASE_URL = 'https://lurk-backend-od55.onrender.com';
    process.env.APP_URL = 'https://lurk-vibe.vercel.app';
    const { googleOAuthRedirectUri } = await import('../server/genexAuth');
    expect(googleOAuthRedirectUri(fakeReq({ host: 'lurk-backend-od55.onrender.com' }) as any)).toBe(
      'https://lurk-backend-od55.onrender.com/api/genex/auth/google/callback'
    );
  });

  it('keeps a local callback on localhost', async () => {
    const { googleOAuthRedirectUri } = await import('../server/genexAuth');
    expect(googleOAuthRedirectUri(fakeReq({ host: 'localhost:3000' }) as any)).toBe(
      'https://localhost:3000/api/genex/auth/google/callback'
    );
  });
});

describe('Google profile fields', () => {
  it('prefers Google name, then given_name, and keeps the Google picture', async () => {
    const { googleProfileName } = await import('../server/genexAuth');
    expect(googleProfileName({ name: 'Dasgar', given_name: 'Das' })).toBe('Dasgar');
    expect(googleProfileName({ given_name: 'Dasgar' })).toBe('Dasgar');
    expect(googleProfileName({ name: '  ', given_name: '' })).toBeNull();
  });

  it('reads given_name and picture from a Google ID token', async () => {
    process.env.GENEX_GOOGLE_CLIENT_ID = 'google-client';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            aud: 'google-client',
            sub: 'google-sub',
            email: 'dasgar@example.com',
            email_verified: 'true',
            given_name: 'Dasgar',
            picture: 'https://lh3.googleusercontent.com/a/photo',
          }),
          { status: 200 }
        )
      )
    );
    const { verifyGoogleIdToken } = await import('../server/genexAuth');
    const identity = await verifyGoogleIdToken('header.payload.sig');
    expect(identity.name).toBe('Dasgar');
    expect(identity.picture).toBe('https://lh3.googleusercontent.com/a/photo');
  });
});

describe('Telegram login widget', () => {
  it('accepts a signed payload and rejects a changed name', async () => {
    const token = '123456:test-token';
    process.env.TELEGRAM_BOT_TOKEN = token;
    const { verifyTelegramPayload } = await import('../server/genexAuth');
    const data: Record<string, string> = {
      id: '42',
      first_name: 'Ada',
      last_name: 'Lovelace',
      username: 'ada',
      auth_date: String(Math.floor(Date.now() / 1000)),
    };
    const payload = { ...data, hash: telegramHash(token, data) };
    const identity = verifyTelegramPayload(payload);
    expect(identity.subject).toBe('42');
    expect(identity.name).toBe('Ada Lovelace');
    expect(() => verifyTelegramPayload({ ...payload, first_name: 'Eve' })).toThrow(/signature/);
  });

  it('rejects an old Telegram sign-in', async () => {
    const token = '123456:test-token';
    process.env.TELEGRAM_BOT_TOKEN = token;
    const { verifyTelegramPayload } = await import('../server/genexAuth');
    const data: Record<string, string> = {
      id: '42',
      first_name: 'Ada',
      auth_date: String(Math.floor(Date.now() / 1000) - 60 * 60 * 48),
    };
    const payload = { ...data, hash: telegramHash(token, data) };
    expect(() => verifyTelegramPayload(payload)).toThrow(/old/);
  });
});

describe('Genex accounts', () => {
  it('keeps one local user when another provider uses the same email', async () => {
    process.env.GENEX_ALLOW_LOCAL_USERS = '1';
    const { resolveGenexUser } = await import('../server/genexAuth');
    const google = await resolveGenexUser({
      provider: 'google',
      subject: 'google-1',
      email: 'Ada@Example.com',
      name: 'Ada',
      picture: null,
    });
    const github = await resolveGenexUser({
      provider: 'github',
      subject: 'github-9',
      email: 'ada@example.com',
      name: 'Ada L',
      picture: null,
    });
    expect(github.id).toBe(google.id);
    expect(github.providers.sort()).toEqual(['github', 'google']);
  });

  it('updates a GitHub-created local account to the Google name and photo', async () => {
    process.env.GENEX_ALLOW_LOCAL_USERS = '1';
    const { resolveGenexUser } = await import('../server/genexAuth');
    const github = await resolveGenexUser({
      provider: 'github',
      subject: 'github-dasgar',
      email: 'dasgar@example.com',
      name: 'Dasgar7',
      picture: 'https://avatars.githubusercontent.com/u/1?v=4',
    });
    const google = await resolveGenexUser({
      provider: 'google',
      subject: 'google-dasgar',
      email: 'dasgar@example.com',
      name: 'Dasgar',
      picture: 'https://lh3.googleusercontent.com/a/photo',
    });
    expect(google.id).toBe(github.id);
    expect(google.name).toBe('Dasgar');
    expect(google.picture).toBe('https://lh3.googleusercontent.com/a/photo');
    expect(google.providers.sort()).toEqual(['github', 'google']);
    expect(google.name).not.toMatch(/\d/);
  });

  it('updates a GitHub-created Supabase account to the Google name and photo', async () => {
    process.env.GENEX_SUPABASE_SERVICE_ROLE_KEY = 'service-role';
    process.env.GENEX_SUPABASE_URL = 'https://example.supabase.co';
    const githubUser = {
      id: 'user-github',
      email: 'dasgar@example.com',
      user_metadata: {
        full_name: 'Dasgar7',
        name: 'Dasgar7',
        avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4',
        genex_identities: { 'github:99': '99' },
        genex_providers: ['github'],
      },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const href = String(input);
        if (href.includes('/auth/v1/admin/users?')) {
          return new Response(JSON.stringify({ users: [githubUser] }), { status: 200 });
        }
        if (href.includes('/auth/v1/admin/users/user-github') && init?.method === 'PUT') {
          const body = JSON.parse(String(init.body || '{}')) as { user_metadata?: Record<string, unknown> };
          expect(body.user_metadata?.full_name).toBe('Dasgar');
          expect(body.user_metadata?.avatar_url).toBe('https://lh3.googleusercontent.com/a/photo');
          return new Response(JSON.stringify({ ...githubUser, user_metadata: body.user_metadata }), { status: 200 });
        }
        return new Response('not found', { status: 404 });
      })
    );
    const { resolveGenexUser } = await import('../server/genexAuth');
    const user = await resolveGenexUser({
      provider: 'google',
      subject: 'google-dasgar',
      email: 'dasgar@example.com',
      name: 'Dasgar',
      picture: 'https://lh3.googleusercontent.com/a/photo',
    });
    expect(user.id).toBe('user-github');
    expect(user.name).toBe('Dasgar');
    expect(user.picture).toBe('https://lh3.googleusercontent.com/a/photo');
    expect(user.providers.sort()).toEqual(['github', 'google']);
  });

  it('refuses to create accounts when Supabase is missing in production mode', async () => {
    process.env.GENEX_ALLOW_LOCAL_USERS = '0';
    const { resolveGenexUser } = await import('../server/genexAuth');
    await expect(
      resolveGenexUser({ provider: 'telegram', subject: '1', email: null, name: 'A', picture: null })
    ).rejects.toThrow(/not connected/);
  });
});
