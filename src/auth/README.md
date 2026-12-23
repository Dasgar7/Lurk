# Reusable auth page

This folder is the shared sign-in screen. Lurk mounts it at `/login`, `/auth`, and `/signin`. The page is full-screen and centered: Genex logo, **Welcome to Genex**, and the five provider buttons. Override `appName`, `logoSrc`, and `title` to reuse it in another app.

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
  }}
/>
```

Or preview another app without code changes:

- `/login?app=Zen&logo=/zen-icon.svg`
- `/login?app=Zen&embed=1` for a chrome-free iframe layout

Lurk defaults live in `LURK_AUTH_BRANDING`. Other apps can start from `DEFAULT_AUTH_BRANDING`. The login routes can be framed by another origin.

## Providers

The catalog in `providers.ts` always lists:

1. Google
2. GitHub
3. Facebook
4. Telegram
5. Worter

`mergeAuthProviders()` combines that catalog with `GET /api/genex/auth/providers`. A method with missing keys stays on the page as a gated button and does not start OAuth.

Provider ids and env keys stay aligned with the backend: `worter`, `WORTER_CLIENT_ID`, `WORTER_AUTH_URL`, and the other `WORTER_*` values.

## Redirects

- Open the page with `/login?returnTo=/your/path`
- After a successful sign-in, the page returns to that same-origin path
- OAuth start uses the same `returnTo` value

## Reach the page in Lurk

- Visit `/login`
- Use **Sign in** on the home screen
- Keep the existing in-app modal for gated actions such as starting a build
