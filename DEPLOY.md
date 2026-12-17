# Deploying Lurk

Lurk has two parts:

1. **Web app** (`dist/`) — static Vite build, deployed on Vercel (`lurk-7.vercel.app`, `k-vibe.vercel.app`). `vercel.json` rewrites `/api/*` to the backend service.
2. **Backend** (`server.ts` → `dist-server/server.js`) — Node.js container with Playwright Chromium. It needs a long-running Linux/Docker host because the real browser and per-user persistent sessions use disk and processes. Vercel serverless functions are not suitable.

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
| `GNX_SMITH_URL` | No | Defaults to `https://smith-63p0.onrender.com`. |
| `GNX_SMITH_MODEL` | No | Defaults to `smith`. |
| `LURK_DATA_DIR` | No | Store for projects and private browser profiles. Use a persistent disk in production so projects and sign-ins survive restarts. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` | No | Optional system Chromium path. |

No AI provider keys and no payment keys are required or read.

If Render deploys from a Blueprint or service settings, use **Docker** and health check `/api/health`. The container runs as the non-root `node` user; mount a persistent disk at `/app/.lurk_data` if you want data to survive redeploys.

## Frontend on Vercel

`vercel.json` sends `/api/*` to `https://lurk-backend-od55.onrender.com/api/*` and serves the SPA for all other routes. Build command `npm run build:client`, output `dist`.

For sign-in (Google/GitHub), add every frontend domain (`lurk-7.vercel.app`, `k-vibe.vercel.app`, custom domains) to Firebase Authentication → Settings → Authorized domains. The public Firebase web config is already in `firebase-applet-config.json`.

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
