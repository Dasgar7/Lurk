# Lurk - Build apps, sites, tools and games with Claude Opus 5.6

Lurk is an AI builder. The default model for building is **Claude Opus 5.6** (`claude-opus-5-6`) on the Anthropic Messages API. **GNX Smith** and the other catalog models stay available in the picker, and the builder still falls back through them if the chosen model does not answer. Describe what you want, and Lurk plans it, writes a multi-file project, validates the code, tests it in a real Chromium browser, fixes issues it finds, and shows every step live.

## What is inside

- **Claude Opus 5.6 by default**: builds and iterates with `claude-opus-5-6` when `ANTHROPIC_API_KEY` is set on the backend. GNX Smith still retries 502/503 wake-ups (about 8 seconds, up to 5 attempts), streams answers, and removes leading refusal phrases. The other catalog models remain selectable.
- **Agent builder**: 19 working archetypes (todo, notes, expense tracker, calculator, pomodoro, habit tracker, quiz, weather, recipe, events, chat, landing page, portfolio, online store, snake, 2048, memory, tic-tac-toe, breakout). Every build produces `index.html`, `styles.css`, `app.js`, and `README.md`, runs code checks, tests in a real browser on desktop and phone widths, and repairs/retests once if needed.
- **Real browser workspace**: address bar, tabs, back/forward/reload, new tab, desktop/tablet/phone viewports, click, type, key presses, screenshots, console logs, and failed-request inspection. The agent drives an isolated test page, so tests never touch your tabs or logins.
- **Private per-user browser profile**: sign in to your own accounts on the visible page (never type passwords into chat). Cookies and local storage are saved per Lurk account, so the signed-in session persists and no other user can see it. "Clear browser data" wipes it.
- **Dictation mic**: typing only, live into the message box. It never sends the message. Tap again to stop, edit, then send yourself. Unsupported or blocked microphones show a clear message.
- **Light and dark themes**: semantic color tokens for every screen, panel, modal, chat bubble, code block, browser chrome, and empty state, at phone and desktop sizes. The purple swirl dark look is preserved.
- **Code blocks and export**: whole code blocks are never clipped and include Copy and Edit buttons. Files can be edited in the Code tab and downloaded as a ZIP.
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

Environment variables are listed in `.env.example`. Set `ANTHROPIC_API_KEY` on the backend so Claude Opus 5.6 can build. Optional catalog keys (`GEMINI_API_KEY`, `GROQ_API_KEY`, `NVIDIA_API_KEY`, `OPENROUTER_API_KEY`) enable the other keyed models. Also set `COOKIE_SECRET` and `GENEX_AUTH_SECRET` in production.

## Genex Auth

Lurk uses the shared Genex login. The backend exposes `/api/genex/auth/*`, and every Genex app can check a session with `GET /api/genex/auth/session` and `Authorization: Bearer <token>`. Accounts are stored in the shared Genex Supabase project (`kzagfmyxdqadtbhqetvf`, table `auth.users`) when `GENEX_SUPABASE_SERVICE_ROLE_KEY` is set. In development, `GENEX_ALLOW_LOCAL_USERS=1` keeps accounts in `.lurk_data/genex_users.json`.

Sign-in methods: Google, GitHub, Facebook, Telegram (`@ZenVerifyBot`), and a Worter OIDC slot. A method stays off until its server variables are present. Set all Genex secrets in the backend environment, not in the frontend.

## Checks

```bash
npm run lint     # typecheck
npm test         # unit tests
npm run build    # client + server bundles
```

## Deployment

The frontend is static (`dist/`) and can be served by Vercel, which rewrites `/api/*` to the container backend. The backend needs a Docker/Linux host because it runs Playwright Chromium and stores per-user browser state on disk. See `DEPLOY.md`.
