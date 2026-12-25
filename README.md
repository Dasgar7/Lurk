# Lurk - Build apps, sites, tools and games

Lurk is a free AI builder. Describe what you want, and Lurk plans it, writes a multi-file project, validates the code, tests it in a real Chromium browser, fixes issues it finds, and shows every step live. Builds keep running on the server if you leave the page or switch apps, and Lurk automatically routes each step across available free models.

## What is inside

- **Automatic free-model routing**: Lurk picks a free model for planning, code, styling, chat, and repair. It discovers newly released free models from configured providers and skips missing keys, rate limits, and downtime. The UI never asks you to choose a model.
- **Agent builder**: plans the project, then writes a complete multi-file app, game, or website. Apps include `store.js` and `api.js` for persistence and auth-ready session helpers. Games include `game.js` with a canvas loop, controls, score, sound, and restart. Every build is checked, previewed, and repaired from the exact browser or runtime error when something fails.
- **Live preview**: desktop, tablet, and phone viewports, refresh, copy preview link, console/error drawer, Auto-heal (one automatic repair per build), and **Fix with AI**. The real browser workspace still has address bar, tabs, back/forward/reload, screenshots, console logs, and failed-request inspection.
- **Per-project app backend**: each preview token unlocks `/api/app/:token/db`, `/kv`, and scoped end-user auth. Generated apps use `window.LurkApp`, with a localStorage fallback after export.
- **Private per-user browser profile**: sign in to your own accounts on the visible page (never type passwords into chat). Cookies and local storage are saved per Lurk account, so the signed-in session persists and no other user can see it. "Clear browser data" wipes it.
- **Dictation mic**: typing only, live into the message box. It never sends the message. Tap again to stop, edit, then send yourself. Unsupported or blocked microphones show a clear message.
- **Light and dark themes**: semantic color tokens for every screen, panel, modal, chat bubble, code block, browser chrome, and empty state, at phone and desktop sizes. The purple swirl dark look is preserved.
- **Code blocks and export**: whole code blocks are never clipped and include Copy and Edit buttons. Files can be created, renamed, edited, and deleted (except `index.html`), then downloaded as a ZIP that includes a README with local and Vercel/Netlify deploy steps.
- **History and rollback**: Lurk saves a checkpoint before each AI build, iteration, auto-heal repair, and restore (last 15). Open **History** in the workspace to restore a previous file snapshot. Restoring always saves the current files first.
- **Live data inspector**: the **Data** tab shows this project's collections, key-value entries, and app users. Password hashes stay hidden. You can refresh, delete a row, or reset the store.
- **Split view and sharing**: desktop **Split** shows Code and Live Preview side by side. **Share / Deploy** copies the preview URL, downloads a production ZIP with `vercel.json` and `netlify.toml` when missing, or exports one portable HTML file.
- **Free for everyone**: every feature is open to all users.

## Quick start

```bash
npm install
npx playwright install chromium     # browser engine (or use PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH)
npm run dev                         # http://localhost:3000
```

Production build:

```bash
npm run build
npm start
```

Environment variables are listed in `.env.example`. Free provider keys are optional. Set `COOKIE_SECRET` and `GENEX_AUTH_SECRET` in production.

## Genex Auth

Lurk uses the shared Genex login. The backend exposes `/api/genex/auth/*`, and every Genex app can check a session with `GET /api/genex/auth/session` and `Authorization: Bearer <token>`. Accounts are stored in the shared Genex Supabase project (`kzagfmyxdqadtbhqetvf`, table `auth.users`) when `GENEX_SUPABASE_SERVICE_ROLE_KEY` is set. In development, `GENEX_ALLOW_LOCAL_USERS=1` keeps accounts in `.lurk_data/genex_users.json`.

Sign-in methods: Google, GitHub, Facebook, Telegram (`@ZenVerifyBot`), and a Worter OIDC slot. A method stays off until its server variables are present. Set all Genex secrets in the backend environment, not in the frontend.

## Builds and models

One prompt builds the whole app. Smith plans, writes every file, and keeps writing when a model answer stops at a token limit (`askComplete` in `server/smithBuilder.ts`). Lurk then checks the code, loads every file over HTTP, opens the app in a real browser when Chromium is available, repairs errors, and finishes with a runnable project. A last-resort runnable fallback replaces any file the models still leave broken.

The model selector is gone from the UI. `server/modelRouter.ts` picks a free model for each task (plan, code, style, chat, repair, research). `server/modelDiscovery.ts` fetches the free model lists from OpenRouter, Google AI Studio, Groq, NVIDIA NIM, and OVH every 30 minutes and adds new free models to the router with no code change. `GET /api/models/discovered` refreshes on request. `GET /api/models/router` shows the current pick for each task. Only free models are used.

The full-screen sign-in page lives at `/login` (also `/auth` and `/signin`). It shows the Genex logo, **Welcome to Genex**, and the five provider buttons. Unconfigured methods stay gated and do not start OAuth. Preview another app with `/login?app=Zen&logo=/zen-icon.svg`, or embed it with `/login?embed=1`. Open `/login?returnTo=/your/path` to return to a same-origin page after sign-in. The in-app modal still opens for gated actions such as starting a build.

The public homepage at `/` stays available without signing in. Privacy Policy and Terms of Service are public at `/privacy` and `/terms`. Google Sign-In on the public site uses `https://lurk-vibe.vercel.app/api/genex/auth/google/callback`.

## Checks

```bash
npm run lint     # typecheck
npm test         # unit tests
npm run build    # client + server bundles
```

## Deployment

The frontend is static (`dist/`) and can be served by Vercel, which rewrites `/api/*` to the container backend. The backend needs a Docker/Linux host because it runs Playwright Chromium and stores per-user browser state on disk. See `DEPLOY.md`.
