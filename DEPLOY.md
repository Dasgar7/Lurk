# Deploying Lurk

Lurk has two parts:

1. **Web app** (`dist/`) is a static Vite build, deployed on Vercel at `lurk-vibe.vercel.app`. `vercel.json` sends `/api/*` to the backend service.
2. **Backend** (`server.ts` → `dist-server/server.js`) - Node.js container with Playwright Chromium. It needs a long-running Linux/Docker host because the real browser and per-user persistent sessions use disk and processes. Vercel serverless functions are not suitable.

## Backend on Render (Docker)

The existing backend service is `https://lurk-backend-od55.onrender.com`. Use the repo `Dockerfile` (it installs Chromium's system libraries, `fontconfig`, and fonts, then runs `npx playwright install chromium`).

Environment variables:

| Variable | Required | Description |
|---|---|---|
| `COOKIE_SECRET` | Yes | Long random secret for signing cookies and preview links. |
| `PORT` | No | Listen port, default `3000` (Render sets it). |
| `NODE_ENV` | No | `production` for the built client + API server. |
| `APP_URL` | No | Public URL of the backend or frontend. |
| `CORS_ORIGINS` | No | Extra comma-separated browser origins allowed by CORS. |
| `GNX_SMITH_URL` | No | Current GNX Smith tunnel address. Defaults to the last known tunnel. |
| `GNX_SMITH_MODEL` | No | Defaults to `smith`. |
| `HF_TOKEN` | Yes | Read token for the private Hugging Face repo `genex-zen/gnx-smith-3b`. Lurk reads `serve/url.json` from it when Smith fails health, updates the Smith address, and retries once before using an external model. |
| `GNX_SMITH_URL_JSON` | No | Optional full URL override for the address file. Defaults to `https://huggingface.co/genex-zen/gnx-smith-3b/resolve/main/serve/url.json`. |
| `LURK_DATA_DIR` | No | Store for projects and private browser profiles. Use a persistent disk in production so projects and sign-ins survive restarts. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` | No | Optional system Chromium path. |
| `GENEX_AUTH_SECRET` | Yes | Shared signing secret for Genex sessions. Falls back to `COOKIE_SECRET`. |
| `GENEX_AUTH_BASE_URL` | No | Public backend URL used in GitHub/Facebook/Worter OAuth callbacks. Default `https://lurk-backend-od55.onrender.com`. |
| `PUBLIC_APP_ORIGIN` | No | Public frontend origin. When this is `https://lurk-vibe.vercel.app`, Google Sign-In uses the Vercel callback. |
| `GENEX_OAUTH_CALLBACK_URL` | No | Optional Google OAuth callback override. Default for the public app is `https://lurk-vibe.vercel.app/api/genex/auth/google/callback`. |
| `GENEX_SUPABASE_URL` | No | Default `https://kzagfmyxdqadtbhqetvf.supabase.co`. |
| `GENEX_SUPABASE_SERVICE_ROLE_KEY` | Yes for shared accounts | Server-only Supabase service role key. Users live in `auth.users`. |
| `GENEX_ALLOW_LOCAL_USERS` | No | Development only. Keep `0` in production. |
| `GENEX_GOOGLE_CLIENT_ID` | Google | Web client id for Google Identity Services. No secret needed in this mode. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Google (redirect) | Alternative Google OAuth mode. Google Sign-In on the public app uses `https://lurk-vibe.vercel.app/api/genex/auth/google/callback`. The Render callback stays available if it is opened directly. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_REDIRECT_URI` | GitHub | The existing Lurk OAuth app can use `/api/connectors/github/callback`. |
| `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`, `FACEBOOK_REDIRECT_URI` | Facebook | Facebook OAuth app on `dasgar.genex`. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_LOGIN_DOMAIN` | Telegram | Existing `ZenVerifyBot`. Add the Lurk domain in BotFather. |
| `WORTER_CLIENT_ID`, `WORTER_CLIENT_SECRET`, `WORTER_AUTH_URL`, `WORTER_TOKEN_URL`, `WORTER_USERINFO_URL` | Worter | OIDC slot. Leave empty until the app exists. |

No AI provider keys and no payment keys are required or read.

If Render deploys from a Blueprint or service settings, use **Docker** and health check `/api/health`. The container runs as the non-root `node` user; mount a persistent disk at `/app/.lurk_data` if you want data to survive redeploys.

## Frontend on Vercel

`vercel.json` sends `/api/*` to `https://lurk-backend-od55.onrender.com/api/*` and serves the SPA for all other routes. Build command `npm run build:client`, output `dist`.

The frontend has no auth keys. All sign-in calls go to `/api/genex/auth/*` on the backend. OAuth apps must allow these callback URLs:

- Google: `https://lurk-vibe.vercel.app/api/genex/auth/google/callback` (Vercel proxies this to Render). Direct fallback: `https://lurk-backend-od55.onrender.com/api/genex/auth/google/callback`
- GitHub: `https://lurk-backend-od55.onrender.com/api/connectors/github/callback`
- Facebook: `https://lurk-backend-od55.onrender.com/api/genex/auth/facebook/callback`
- Google Identity Services: add `https://lurk-vibe.vercel.app` and the backend origin as authorized JavaScript origins.
- Telegram: set the website domain for `@ZenVerifyBot` in BotFather.

Sign-in buttons stay gated, with a short reason, until the matching server variables and the shared Supabase key are set. Check `GET /api/health` for `genexAuthConnected` and `genexProviders`. The dedicated page is `/login` on the frontend origin.

## Local Docker check

```bash
docker build -t lurk-app .
docker run -p 3000:3000 \
  -e COOKIE_SECRET="$(openssl rand -hex 32)" \
  -e NODE_ENV=production \
  -v "$(pwd)/.lurk_data:/app/.lurk_data" \
  lurk-app
```

Then open `http://localhost:3000` and check `GET /api/health`.
