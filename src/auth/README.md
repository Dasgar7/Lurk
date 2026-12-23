# Reusable Genex auth page

This folder is the shared sign-in screen for Genex apps. Lurk mounts it at `/login`, `/auth`, and `/signin`.

## What to copy into another project

- `src/auth/*` — branding, provider catalog, routing helpers, logos, and the full-screen page
- Auth handlers already live behind `/api/genex/auth/*`
- Theme tokens from `src/index.css` (`--bg`, `--surface`, `--primary`, and the `.btn-oauth` styles)

## Configure branding

Pass a partial `AuthPageBranding` object:

```tsx
<AuthPage
  branding={{
    appName: 'Zen',
    logoSrc: '/zen-icon.svg',
    title: 'Sign in to Zen',
    homeHref: '/',
    homeLabel: 'Back to Zen',
  }}
/>
```

Lurk defaults live in `LURK_AUTH_BRANDING`. Other apps can start from `DEFAULT_AUTH_BRANDING`.

## Providers

The catalog in `providers.ts` always lists:

1. Google
2. GitHub
3. Facebook
4. Telegram
5. Worter

`mergeAuthProviders()` combines that catalog with `GET /api/genex/auth/providers`. A method with missing keys stays on the page, marked **Coming soon** or **Needs setup**, and does not start OAuth.

Provider ids and env keys stay aligned with the backend: `worter`, `WORTER_CLIENT_ID`, `WORTER_AUTH_URL`, and the other `WORTER_*` values.

## Redirects

- Open the page with `/login?returnTo=/your/path`
- After a successful sign-in, the page returns to that same-origin path
- OAuth start uses the same `returnTo` value

## Reach the page in Lurk

- Visit `/login`
- Use **Sign in** on the home screen
- Keep the existing in-app modal for gated actions such as starting a build
