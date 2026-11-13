# Lurk — Autonomous AI Web & Game Builder

Lurk is an AI development workspace and autonomous software agent. It turns natural language prompts into complete, verified, responsive web applications and games with a real browser automation workspace.

---

## Key Capabilities

- **Autonomous Agent**: Understands prompts, drafts plans, writes code files, runs diagnostics, inspects DOM elements, and fixes errors in a verification loop.
- **Real Browser Automation**: Built on Playwright Chromium with real navigation, element inspection, clicking, typing, scrolling, responsive viewport modes (Desktop, Mobile, Tablet), console error capturing, and screenshot generation.
- **Sandboxed Workspace**: Isolated file system per project under `.lurk_workspaces/` with strictly enforced command allowlisting (`npm`, `node`, `npx`, `git`, `ls`, etc.) and path containment checks preventing directory traversal.
- **Multi-Model Routing**: Supports Google Gemini, NVIDIA NIM (Kimi K3, DeepSeek, Nemotron), OpenRouter, and Groq with automatic fallback routing.
- **Enterprise-Grade Security**:
  - `x-lurk-owner` authentication middleware with timing-safe comparison protecting administrative endpoints.
  - Strict SSRF protection on Playwright navigation and server-side fetch (blocking loopback, private IPv4/IPv6, link-local, and CGNAT IP ranges).
  - Restrictive iframe sandboxing on rendered user applications.
  - HMAC-SHA256 signed identity cookies with dual UID + IP daily quota tracking to prevent reset abuse.
  - Concurrency-safe atomic usage store with write serialization and per-job overdraft protection.
  - Automatic secret masking across all server logs.

---

## Quick Start

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment
Copy `.env.example` to `.env` and set your API keys:
```bash
cp .env.example .env
```
Provide at least `GEMINI_API_KEY` or `NVIDIA_API_KEY`, along with `LURK_OWNER_TOKEN` and `COOKIE_SECRET`.

### 3. Start Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

### 4. Build for Production
```bash
npm run build
npm start
```

---

## Testing & Verification

Run the test suite with Vitest:
```bash
npm test
```
Typecheck the codebase:
```bash
npm run lint
```
