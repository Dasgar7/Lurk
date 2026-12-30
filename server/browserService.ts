import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { config } from './config';
import { validateUrlForSsrf } from './ssrf';

export type ViewportDevice = 'desktop' | 'mobile' | 'tablet';

const VIEWPORTS: Record<ViewportDevice, { width: number; height: number }> = {
  desktop: { width: 1280, height: 800 },
  tablet: { width: 820, height: 1080 },
  mobile: { width: 390, height: 844 },
};

export interface BrowserTabInfo {
  id: string;
  title: string;
  url: string;
  isProject: boolean;
  projectId?: string;
}

export interface BrowserConsoleEntry {
  id: string;
  type: 'log' | 'info' | 'warn' | 'error';
  text: string;
  location?: string;
  timestamp: number;
}

export interface BrowserNetworkEntry {
  url: string;
  method: string;
  status?: number;
  failureText?: string;
  timestamp: number;
}

export interface BrowserSnapshot {
  url: string;
  title: string;
  viewport: { width: number; height: number };
  device: ViewportDevice;
  canGoBack: boolean;
  canGoForward: boolean;
  screenshotBase64?: string;
  textExcerpt: string;
  interactiveElements: Array<{
    tagName: string;
    type?: string;
    text?: string;
    selector: string;
    href?: string;
    placeholder?: string;
    visible: boolean;
  }>;
  consoleErrors: BrowserConsoleEntry[];
  consoleLogs: BrowserConsoleEntry[];
  networkFailures: BrowserNetworkEntry[];
  pageStructureSummary: string;
}

export interface BrowserState {
  ok: boolean;
  available: boolean;
  error?: string;
  activeTabId: string | null;
  tabs: BrowserTabInfo[];
  viewport: ViewportDevice;
  snapshot: BrowserSnapshot | null;
}

interface TabRecord {
  id: string;
  page: Page;
  projectId?: string;
  isProject: boolean;
}

interface UserBrowser {
  context: BrowserContext;
  tabs: TabRecord[];
  activeTabId: string | null;
  viewport: ViewportDevice;
  logs: BrowserConsoleEntry[];
  network: BrowserNetworkEntry[];
  lastActivity: number;
  queue: Promise<unknown>;
  storageFile: string;
}

class BrowserUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrowserUnavailableError';
  }
}

function uidDir(uid: string): string {
  const hash = crypto.createHash('sha256').update(uid).digest('hex').slice(0, 40);
  const dir = path.join(config.dataDir, 'browser', hash);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function previewHostAllowed(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    const isLocal = host === '127.0.0.1' || host === 'localhost';
    return isLocal && (u.port === String(config.port) || u.port === '') && (u.pathname.startsWith('/api/preview/') || u.pathname.startsWith('/api/app/'));
  } catch {
    return false;
  }
}

export function normalizeAddress(input: string): string {
  const raw = (input || '').trim();
  if (!raw || raw === 'about:blank') return 'about:blank';
  if (raw.startsWith('project://')) return 'project://preview';
  if (/^(https?:)\/\//i.test(raw)) return raw;
  if (/^(javascript|file|data|chrome|edge|about):/i.test(raw)) return raw;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/.*)?$/i.test(raw) || /^localhost(:\d+)?(\/.*)?$/i.test(raw)) {
    return `https://${raw}`;
  }
  return `https://duckduckgo.com/?q=${encodeURIComponent(raw)}`;
}

export class BrowserService {
  private browser: Browser | null = null;
  private launchError: string | null = null;
  private launching: Promise<Browser | null> | null = null;
  private users = new Map<string, UserBrowser>();
  private hostCache = new Map<string, { allowed: boolean; reason?: string; until: number }>();

  public isAvailable(): boolean {
    if (this.launchError) return false;
    if (this.browser) return this.browser.isConnected();
    return Boolean(this.launching);
  }

  /** Last browser launch failure, safe to show in /api/health for diagnostics. */
  public getLaunchError(): string | null {
    return this.launchError;
  }

  private browserCandidates(): string[] {
    const found: string[] = [];
    const roots = [
      process.env.PLAYWRIGHT_BROWSERS_PATH,
      '/ms-playwright',
      path.join(process.env.HOME || '', '.cache', 'ms-playwright'),
      '/root/.cache/ms-playwright',
      '/home/node/.cache/ms-playwright',
    ].filter((dir): dir is string => Boolean(dir));
    for (const root of roots) {
      try {
        if (!fs.existsSync(root)) continue;
        const entries = fs.readdirSync(root).sort().reverse();
        for (const entry of entries) {
          if (entry.startsWith('chromium_headless_shell-')) {
            found.push(path.join(root, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell'));
          } else if (entry.startsWith('chromium-')) {
            found.push(path.join(root, entry, 'chrome-linux64', 'chrome'));
            found.push(path.join(root, entry, 'chrome-linux', 'chrome'));
          }
        }
      } catch {
        // Ignore unreadable browser folders.
      }
    }
    return found;
  }

  public async launch(): Promise<Browser | null> {
    if (this.browser && this.browser.isConnected()) return this.browser;
    if (this.launching) return this.launching;
    this.launching = (async () => {
      try {
        const args = [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-blink-features=AutomationControlled',
          '--window-size=1280,900',
        ];
        const envPath = (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '').trim();
        const candidates = Array.from(
          new Set([
            envPath,
            ...this.browserCandidates(),
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
          ].filter(Boolean))
        );
        let launched: Browser | null = null;
        let lastError: unknown = null;
        try {
          launched = await chromium.launch({ headless: true, args });
        } catch (error) {
          lastError = error;
        }
        if (!launched) {
          for (const executablePath of candidates) {
            if (!fs.existsSync(executablePath)) continue;
            try {
              launched = await chromium.launch({ headless: true, executablePath, args });
              break;
            } catch (error) {
              lastError = error;
            }
          }
        }
        if (!launched) {
          const full = lastError instanceof Error ? lastError.message : String(lastError || 'not installed');
          const detail =
            full
              .split('\n')
              .map((line) => line.trim())
              .find((line) => /error while loading shared libraries|Executable doesn't exist|Host system is missing|\[err\]/i.test(line)) || full.split('\n')[0];
          this.launchError = `Chromium could not start: ${detail.slice(0, 320)}`;
          console.warn('[Browser]', this.launchError);
          return null;
        }
        this.browser = launched;
        this.launchError = null;
        launched.on('disconnected', () => {
          this.browser = null;
        });
        console.log('[Browser] Chromium is ready for per-user browser sessions.');
        return launched;
      } finally {
        this.launching = null;
      }
    })();
    return this.launching;
  }

  private async validateExternalUrl(rawUrl: string): Promise<{ allowed: boolean; url: string; reason?: string }> {
    let url = rawUrl;
    if (!/^https?:\/\//i.test(url)) {
      if (/^(javascript|file|data|chrome|edge):/i.test(url)) {
        return { allowed: false, url, reason: 'Only http and https addresses are allowed.' };
      }
      url = `https://${url}`;
    }
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return { allowed: false, url, reason: 'That address is not valid.' };
    }
    const host = parsed.hostname.toLowerCase();
    const cached = this.hostCache.get(host);
    if (cached && cached.until > Date.now()) {
      return { allowed: cached.allowed, url: parsed.toString(), reason: cached.reason };
    }
    const result = await validateUrlForSsrf(parsed.toString());
    this.hostCache.set(host, { allowed: result.allowed, reason: result.reason, until: Date.now() + 5 * 60 * 1000 });
    return { allowed: result.allowed, url: result.normalizedUrl || parsed.toString(), reason: result.reason };
  }

  private async getUserBrowser(uid: string): Promise<UserBrowser> {
    const existing = this.users.get(uid);
    if (existing) {
      existing.lastActivity = Date.now();
      if (existing.context.pages().length > 0 && existing.tabs.length > 0) return existing;
      // Context was closed; recreate below.
      this.users.delete(uid);
    }
    const browser = await this.launch();
    if (!browser) {
      throw new BrowserUnavailableError(this.launchError || 'The browser engine is not available.');
    }
    const dir = uidDir(uid);
    const storageFile = path.join(dir, 'storage.json');
    const viewport = VIEWPORTS.desktop;
    const context = await browser.newContext({
      viewport,
      locale: 'en-US',
      colorScheme: 'dark',
      acceptDownloads: true,
      storageState: fs.existsSync(storageFile) ? storageFile : undefined,
    });

    const ub: UserBrowser = {
      context,
      tabs: [],
      activeTabId: null,
      viewport: 'desktop',
      logs: [],
      network: [],
      lastActivity: Date.now(),
      queue: Promise.resolve(),
      storageFile,
    };

    await context.route('**/*', async (route) => {
      try {
        const url = route.request().url();
        if (url.startsWith('about:') || url.startsWith('blob:') || url.startsWith('data:')) {
          return await route.continue();
        }
        if (previewHostAllowed(url)) {
          return await route.continue();
        }
        if (url.startsWith('http://') || url.startsWith('https://')) {
          const check = await this.validateExternalUrl(url);
          if (!check.allowed) return await route.abort('blockedbyclient');
          return await route.continue();
        }
        return await route.abort('blockedbyclient');
      } catch {
        try {
          await route.abort('failed');
        } catch {
          // page may already be closed
        }
      }
    });

    context.on('close', () => {
      this.users.delete(uid);
    });

    this.users.set(uid, ub);
    await this.createTab(uid, ub, 'about:blank');
    return ub;
  }

  private attachPageListeners(ub: UserBrowser, page: Page): void {
    page.on('console', (msg) => {
      const rawType = msg.type();
      const type: BrowserConsoleEntry['type'] =
        rawType === 'error' ? 'error' : rawType === 'warning' ? 'warn' : rawType === 'info' ? 'info' : 'log';
      ub.logs.push({
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type,
        text: msg.text().slice(0, 1200),
        location: msg.location().url ? `${msg.location().url}:${msg.location().lineNumber}` : undefined,
        timestamp: Date.now(),
      });
      if (ub.logs.length > 200) ub.logs.shift();
    });
    page.on('pageerror', (error) => {
      ub.logs.push({
        id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'error',
        text: `${error.message || String(error)}${error.stack ? `\n${error.stack}` : ''}`.slice(0, 2000),
        timestamp: Date.now(),
      });
      if (ub.logs.length > 200) ub.logs.shift();
    });
    page.on('requestfailed', (request) => {
      const failure = request.failure()?.errorText || 'Request failed';
      if (/ERR_ABORTED|NS_BINDING_ABORTED/i.test(failure) && request.resourceType() !== 'document') return;
      ub.network.push({
        url: request.url().slice(0, 500),
        method: request.method(),
        failureText: failure,
        timestamp: Date.now(),
      });
      if (ub.network.length > 100) ub.network.shift();
    });
    page.on('response', (response) => {
      if (response.status() >= 400) {
        const url = response.url();
        if (url.includes('favicon')) return;
        ub.network.push({
          url: url.slice(0, 500),
          method: response.request().method(),
          status: response.status(),
          failureText: `HTTP ${response.status()}`,
          timestamp: Date.now(),
        });
        if (ub.network.length > 100) ub.network.shift();
      }
    });
    page.on('dialog', (dialog) => {
      dialog.accept().catch(() => {});
    });
  }

  private async createTab(uid: string, ub?: UserBrowser, url = 'about:blank'): Promise<TabRecord> {
    const state = ub || (await this.getUserBrowser(uid));
    const page = await state.context.newPage();
    if (state.viewport !== 'desktop') {
      await page.setViewportSize(VIEWPORTS[state.viewport]).catch(() => {});
    }
    this.attachPageListeners(state, page);
    const tab: TabRecord = {
      id: `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      page,
      isProject: false,
    };
    state.tabs.push(tab);
    state.activeTabId = tab.id;
    if (url && url !== 'about:blank') {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => {});
    }
    page.on('close', () => {
      state.tabs = state.tabs.filter((t) => t.id !== tab.id);
      if (state.activeTabId === tab.id) {
        state.activeTabId = state.tabs.length ? state.tabs[state.tabs.length - 1].id : null;
      }
    });
    return tab;
  }

  private getActiveTab(ub: UserBrowser): TabRecord | null {
    return ub.tabs.find((t) => t.id === ub.activeTabId) || ub.tabs[ub.tabs.length - 1] || null;
  }

  private async saveStorage(ub: UserBrowser): Promise<void> {
    try {
      const state = await ub.context.storageState();
      fs.writeFileSync(ub.storageFile, JSON.stringify(state), 'utf8');
    } catch {
      // ignore
    }
  }

  private async snapshot(ub: UserBrowser, includeScreenshot = true): Promise<BrowserSnapshot | null> {
    const tab = this.getActiveTab(ub);
    if (!tab) return null;
    const page = tab.page;
    const url = page.url();
    const title = await page.title().catch(() => url);
    const viewport = page.viewportSize() || VIEWPORTS[ub.viewport];
    let screenshotBase64: string | undefined;
    if (includeScreenshot) {
      try {
        const buf = await page.screenshot({ type: 'jpeg', quality: 72, timeout: 6000 });
        screenshotBase64 = buf.toString('base64');
      } catch {
        // Screenshot can fail during navigation.
      }
    }
    let canGoBack = false;
    let canGoForward = false;
    try {
      const cdp = await page.context().newCDPSession(page);
      try {
        const history = (await cdp.send('Page.getNavigationHistory')) as { currentIndex: number; entries: Array<{ id: number }> };
        canGoBack = history.currentIndex > 0;
        canGoForward = history.currentIndex >= 0 && history.currentIndex < history.entries.length - 1;
      } finally {
        await cdp.detach().catch(() => {});
      }
    } catch {
      // History is optional (non-Chromium engines).
    }
    const info = await page
      .evaluate(() => {
        const compact = (text: string | null | undefined) => (text || '').replace(/\s+/g, ' ').trim();
        const nodes = Array.from(
          document.querySelectorAll('a, button, input, select, textarea, [role="button"], [role="link"], [contenteditable="true"]')
        ).slice(0, 80);
        const interactiveElements = nodes.map((el) => {
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          const visible = rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
          const tagName = el.tagName.toLowerCase();
          const text = compact((el as HTMLElement).innerText || el.getAttribute('aria-label') || (el as HTMLInputElement).placeholder || '').slice(0, 80);
          const id = el.id ? `#${el.id}` : '';
          let selector = tagName + id;
          if (!id) {
            const name = el.getAttribute('name');
            if (name) selector = `${tagName}[name="${name.replace(/"/g, '')}"]`;
            else if (text) selector = `${tagName}:has-text("${text.replace(/"/g, '').slice(0, 30)}")`;
          }
          return {
            tagName,
            type: (el as HTMLInputElement).type || undefined,
            text: text || undefined,
            selector,
            href: el.getAttribute('href') || undefined,
            placeholder: (el as HTMLInputElement).placeholder || undefined,
            visible,
          };
        });
        const headings = Array.from(document.querySelectorAll('h1, h2'))
          .map((h) => compact(h.textContent).slice(0, 70))
          .filter(Boolean)
          .slice(0, 8);
        return {
          textExcerpt: compact(document.body?.innerText).slice(0, 5000),
          interactiveElements,
          pageStructureSummary: headings.length ? `Headings: ${headings.join(' | ')}` : '',
        };
      })
      .catch(() => ({ textExcerpt: '', interactiveElements: [], pageStructureSummary: '' }));

    const recentLogs = ub.logs.slice(-100);
    return {
      url,
      title,
      viewport,
      device: ub.viewport,
      canGoBack,
      canGoForward,
      screenshotBase64,
      textExcerpt: info.textExcerpt,
      interactiveElements: info.interactiveElements,
      consoleErrors: recentLogs.filter((l) => l.type === 'error').slice(-20),
      consoleLogs: recentLogs,
      networkFailures: ub.network.slice(-20),
      pageStructureSummary: info.pageStructureSummary,
    };
  }

  private async state(ub: UserBrowser, includeScreenshot = true): Promise<BrowserState> {
    const snap = await this.snapshot(ub, includeScreenshot);
    return {
      ok: true,
      available: true,
      activeTabId: ub.activeTabId,
      tabs: await Promise.all(
        ub.tabs.map(async (t) => ({
          id: t.id,
          title: await t.page.title().catch(() => 'New Tab'),
          url: t.page.url(),
          isProject: Boolean(t.projectId),
          projectId: t.projectId,
        }))
      ),
      viewport: ub.viewport,
      snapshot: snap,
    };
  }

  private enqueue<T>(uid: string, task: (ub: UserBrowser) => Promise<T>): Promise<T> {
    const existing = this.users.get(uid);
    const run = async (): Promise<T> => {
      const ub = await this.getUserBrowser(uid);
      ub.lastActivity = Date.now();
      return task(ub);
    };
    if (!existing) return run();
    const next = existing.queue.then(run, run);
    existing.queue = next.catch(() => undefined);
    return next;
  }

  private async settle(page: Page, ms = 450): Promise<void> {
    await page.waitForTimeout(ms).catch(() => {});
    await page.waitForLoadState('domcontentloaded', { timeout: 2500 }).catch(() => {});
  }

  public async getState(uid: string, includeScreenshot = true): Promise<BrowserState> {
    try {
      return await this.enqueue(uid, (ub) => this.state(ub, includeScreenshot));
    } catch (error) {
      return this.errorState(error);
    }
  }

  private errorState(error: unknown): BrowserState {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, available: !(error instanceof BrowserUnavailableError), error: message, activeTabId: null, tabs: [], viewport: 'desktop', snapshot: null };
  }

  public async newTab(uid: string, url = 'about:blank'): Promise<BrowserState> {
    return this.enqueue(uid, async (ub) => {
      await this.createTab(uid, ub, url === 'about:blank' ? 'about:blank' : url);
      await this.saveStorage(ub);
      return this.state(ub);
    }).catch((error) => this.errorState(error));
  }

  public async selectTab(uid: string, tabId: string): Promise<BrowserState> {
    return this.enqueue(uid, async (ub) => {
      if (ub.tabs.some((t) => t.id === tabId)) {
        ub.activeTabId = tabId;
        await this.saveStorage(ub);
      }
      return this.state(ub);
    }).catch((error) => this.errorState(error));
  }

  public async closeTab(uid: string, tabId: string): Promise<BrowserState> {
    return this.enqueue(uid, async (ub) => {
      const tab = ub.tabs.find((t) => t.id === tabId);
      if (tab) {
        if (ub.tabs.length === 1) {
          await tab.page.goto('about:blank').catch(() => {});
          tab.isProject = false;
          tab.projectId = undefined;
        } else {
          await tab.page.close().catch(() => {});
          ub.tabs = ub.tabs.filter((t) => t.id !== tabId);
          if (ub.activeTabId === tabId) ub.activeTabId = ub.tabs[ub.tabs.length - 1]?.id || null;
        }
      }
      return this.state(ub);
    }).catch((error) => this.errorState(error));
  }

  public async navigate(uid: string, rawUrl: string, tabId?: string): Promise<BrowserState> {
    return this.enqueue(uid, async (ub) => {
      if (tabId) ub.activeTabId = ub.tabs.some((t) => t.id === tabId) ? tabId : ub.activeTabId;
      let tab = this.getActiveTab(ub);
      if (!tab) tab = await this.createTab(uid, ub);
      const page = tab.page;
      const normalized = normalizeAddress(rawUrl);
      if (normalized === 'project://preview') {
        return this.state(ub);
      }
      ub.logs = [];
      ub.network = [];
      let error: string | undefined;
      if (normalized === 'about:blank') {
        await page.goto('about:blank').catch(() => {});
      } else if (previewHostAllowed(normalized)) {
        await page.goto(normalized, { waitUntil: 'load', timeout: 25000 }).catch((err) => { error = err instanceof Error ? err.message : String(err); });
      } else {
        const check = await this.validateExternalUrl(normalized);
        if (!check.allowed) {
          const st = await this.state(ub);
          st.error = check.reason || 'That address is blocked for safety.';
          return st;
        }
        await page.goto(check.url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch((err) => { error = err instanceof Error ? err.message : String(err); });
      }
      tab.isProject = previewHostAllowed(page.url());
      tab.projectId = undefined;
      await this.settle(page, 500);
      await this.saveStorage(ub);
      const st = await this.state(ub);
      if (error) st.error = error;
      return st;
    }).catch((error) => this.errorState(error));
  }

  public async openProject(uid: string, projectId: string, previewUrl: string): Promise<BrowserState> {
    return this.enqueue(uid, async (ub) => {
      let tab = ub.tabs.find((t) => t.projectId === projectId);
      if (!tab) {
        const active = this.getActiveTab(ub);
        if (active && !active.projectId && active.page.url() === 'about:blank') tab = active;
        else tab = await this.createTab(uid, ub);
      }
      ub.activeTabId = tab.id;
      tab.isProject = true;
      tab.projectId = projectId;
      ub.logs = [];
      ub.network = [];
      let error: string | undefined;
      await tab.page.goto(previewUrl, { waitUntil: 'load', timeout: 25000 }).catch((err) => { error = err instanceof Error ? err.message : String(err); });
      await this.settle(tab.page, 500);
      const st = await this.state(ub);
      if (error) st.error = error;
      return st;
    }).catch((error) => this.errorState(error));
  }

  public async action(uid: string, payload: { action: string; tabId?: string; x?: number; y?: number; selector?: string; text?: string; key?: string; deltaY?: number }): Promise<BrowserState> {
    return this.enqueue(uid, async (ub) => {
      if (payload.tabId && ub.tabs.some((t) => t.id === payload.tabId)) ub.activeTabId = payload.tabId;
      const tab = this.getActiveTab(ub);
      if (!tab) throw new BrowserUnavailableError('No browser tab is open.');
      const page = tab.page;
      let error: string | undefined;
      try {
        switch (payload.action) {
          case 'click': {
            const x = Number(payload.x);
            const y = Number(payload.y);
            if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Click coordinates are missing.');
            await page.mouse.click(x, y);
            break;
          }
          case 'clickSelector': {
            const target = String(payload.selector || '').trim();
            if (!target) throw new Error('No element target was given.');
            let locator = page.locator(target).first();
            let count = await locator.count().catch(() => 0);
            if (!count) {
              locator = page.getByRole('button', { name: target }).first();
              count = await locator.count().catch(() => 0);
            }
            if (!count) {
              locator = page.getByText(target).first();
              count = await locator.count().catch(() => 0);
            }
            if (!count) throw new Error(`Element "${target}" was not found.`);
            await locator.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
            await locator.click({ timeout: 6000 });
            break;
          }
          case 'fill': {
            const target = String(payload.selector || '').trim();
            const text = String(payload.text ?? '');
            if (!target) throw new Error('No input target was given.');
            let locator = page.locator(target).first();
            let count = await locator.count().catch(() => 0);
            if (!count) {
              locator = page.getByPlaceholder(target).first();
              count = await locator.count().catch(() => 0);
            }
            if (!count) {
              locator = page.getByLabel(target).first();
              count = await locator.count().catch(() => 0);
            }
            if (!count) throw new Error(`Input "${target}" was not found.`);
            await locator.fill(text, { timeout: 6000 });
            break;
          }
          case 'type': {
            const text = String(payload.text ?? '');
            if (!text) break;
            await page.keyboard.insertText(text);
            break;
          }
          case 'key': {
            const key = String(payload.key || 'Enter');
            await page.keyboard.press(key);
            break;
          }
          case 'scroll': {
            const deltaY = Number(payload.deltaY ?? 420);
            await page.evaluate((dy) => window.scrollBy(0, dy), deltaY).catch(() => {});
            break;
          }
          case 'back': {
            await page.goBack({ timeout: 10000, waitUntil: 'domcontentloaded' }).catch(() => {});
            break;
          }
          case 'forward': {
            await page.goForward({ timeout: 10000, waitUntil: 'domcontentloaded' }).catch(() => {});
            break;
          }
          case 'reload': {
            await page.reload({ timeout: 20000, waitUntil: 'domcontentloaded' }).catch(() => {});
            break;
          }
          case 'stop': {
            await page.evaluate(() => window.stop()).catch(() => {});
            break;
          }
          default:
            throw new Error(`Unknown browser action: ${payload.action}`);
        }
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
      await this.settle(page, payload.action === 'type' || payload.action === 'key' ? 180 : 420);
      await this.saveStorage(ub);
      const st = await this.state(ub);
      if (error) st.error = error;
      return st;
    }).catch((error) => this.errorState(error));
  }

  public async setViewport(uid: string, device: ViewportDevice): Promise<BrowserState> {
    return this.enqueue(uid, async (ub) => {
      ub.viewport = device in VIEWPORTS ? device : 'desktop';
      const vp = VIEWPORTS[ub.viewport];
      for (const tab of ub.tabs) {
        await tab.page.setViewportSize(vp).catch(() => {});
      }
      const tab = this.getActiveTab(ub);
      if (tab) await this.settle(tab.page, 250);
      await this.saveStorage(ub);
      return this.state(ub);
    }).catch((error) => this.errorState(error));
  }

  public async reset(uid: string): Promise<BrowserState> {
    return this.enqueue(uid, async (ub) => {
      await ub.context.clearCookies().catch(() => {});
      for (const tab of ub.tabs) await tab.page.goto('about:blank').catch(() => {});
      ub.logs = [];
      ub.network = [];
      await ub.context.storageState({ path: ub.storageFile }).catch(() => {});
      return this.state(ub);
    }).catch((error) => this.errorState(error));
  }

  public async clearLogs(uid: string): Promise<void> {
    const ub = this.users.get(uid);
    if (ub) {
      ub.logs = [];
      ub.network = [];
    }
  }

  /** Direct Playwright access for the Lurk agent. Runs serialized per user. */
  public async withPage<T>(uid: string, fn: (page: Page, ub: { clearLogs: () => void; logs: BrowserConsoleEntry[]; network: BrowserNetworkEntry[] }) => Promise<T>): Promise<T> {
    return this.enqueue(uid, async (ub) => {
      const tab = this.getActiveTab(ub) || (await this.createTab(uid, ub));
      return fn(tab.page, {
        clearLogs: () => {
          ub.logs = [];
          ub.network = [];
        },
        logs: ub.logs,
        network: ub.network,
      });
    });
  }

  /**
   * Isolated browser page for agent smoke tests. It never touches the user's tabs,
   * cookies, or signed-in sessions, and closes when the test finishes.
   */
  public async withIsolatedPage<T>(
    fn: (
      page: Page,
      logs: { clearLogs: () => void; logEntries: BrowserConsoleEntry[]; networkEntries: BrowserNetworkEntry[] }
    ) => Promise<T>
  ): Promise<T> {
    const browser = await this.launch();
    if (!browser) throw new BrowserUnavailableError(this.launchError || 'The browser engine is not available.');
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      locale: 'en-US',
      acceptDownloads: true,
    });
    const logEntries: BrowserConsoleEntry[] = [];
    const networkEntries: BrowserNetworkEntry[] = [];
    try {
      await context.route('**/*', async (route) => {
        try {
          const url = route.request().url();
          if (url.startsWith('about:') || url.startsWith('blob:') || url.startsWith('data:')) return await route.continue();
          if (previewHostAllowed(url)) return await route.continue();
          if (url.startsWith('http://') || url.startsWith('https://')) {
            const check = await this.validateExternalUrl(url);
            if (!check.allowed) return await route.abort('blockedbyclient');
            return await route.continue();
          }
          return await route.abort('blockedbyclient');
        } catch {
          try {
            await route.abort('failed');
          } catch {
            // ignore
          }
        }
      });
      const page = await context.newPage();
      page.on('console', (msg) => {
        const rawType = msg.type();
        const type: BrowserConsoleEntry['type'] =
          rawType === 'error' ? 'error' : rawType === 'warning' ? 'warn' : rawType === 'info' ? 'info' : 'log';
        logEntries.push({
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type,
          text: msg.text().slice(0, 1200),
          location: msg.location().url ? `${msg.location().url}:${msg.location().lineNumber}` : undefined,
          timestamp: Date.now(),
        });
        if (logEntries.length > 200) logEntries.shift();
      });
      page.on('pageerror', (error) => {
        logEntries.push({
          id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'error',
          text: `${error.message || String(error)}${error.stack ? `\n${error.stack}` : ''}`.slice(0, 2000),
          timestamp: Date.now(),
        });
        if (logEntries.length > 200) logEntries.shift();
      });
      page.on('requestfailed', (request) => {
        const failure = request.failure()?.errorText || 'Request failed';
        if (/ERR_ABORTED|NS_BINDING_ABORTED/i.test(failure) && request.resourceType() !== 'document') return;
        networkEntries.push({
          url: request.url().slice(0, 500),
          method: request.method(),
          failureText: failure,
          timestamp: Date.now(),
        });
        if (networkEntries.length > 100) networkEntries.shift();
      });
      page.on('response', (response) => {
        if (response.status() >= 400) {
          const url = response.url();
          if (url.includes('favicon')) return;
          networkEntries.push({
            url: url.slice(0, 500),
            method: response.request().method(),
            status: response.status(),
            failureText: `HTTP ${response.status()}`,
            timestamp: Date.now(),
          });
          if (networkEntries.length > 100) networkEntries.shift();
        }
      });
      page.on('dialog', (dialog) => {
        dialog.accept().catch(() => {});
      });
      return await fn(page, {
        clearLogs: () => {
          logEntries.length = 0;
          networkEntries.length = 0;
        },
        logEntries,
        networkEntries,
      });
    } finally {
      await context.close().catch(() => {});
    }
  }

  public async getLogs(uid: string): Promise<{ consoleErrors: BrowserConsoleEntry[]; networkFailures: BrowserNetworkEntry[] }> {
    const ub = this.users.get(uid);
    if (!ub) return { consoleErrors: [], networkFailures: [] };
    return {
      consoleErrors: ub.logs.filter((l) => l.type === 'error').slice(-20),
      networkFailures: ub.network.slice(-20),
    };
  }

  public async closeUser(uid: string): Promise<void> {
    const ub = this.users.get(uid);
    if (!ub) return;
    this.users.delete(uid);
    await ub.context.close().catch(() => {});
  }

  public async closeAll(): Promise<void> {
    for (const [uid] of this.users.entries()) {
      await this.closeUser(uid);
    }
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
  }
}

export const browserService = new BrowserService();
