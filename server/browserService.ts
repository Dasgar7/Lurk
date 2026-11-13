import fs from 'fs';
import path from 'path';
import { chromium, Browser, BrowserContext, Page } from 'playwright';
import { validateUrlForSsrf } from './ssrf';

export interface BrowserInteractiveElement {
  id?: string;
  tagName: string;
  type?: string;
  role?: string;
  text?: string;
  selector: string;
  href?: string;
  value?: string;
  placeholder?: string;
  isVisible: boolean;
  isEnabled: boolean;
}

export interface BrowserConsoleMessage {
  id: string;
  type: 'log' | 'info' | 'warn' | 'error';
  text: string;
  location?: string;
  timestamp: number;
}

export interface NetworkFailure {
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
  screenshotBase64?: string;
  interactiveElements: BrowserInteractiveElement[];
  consoleErrors: BrowserConsoleMessage[];
  networkFailures: NetworkFailure[];
  pageStructureSummary: string;
}

export type ViewportDevice = 'desktop' | 'mobile' | 'tablet';

const VIEWPORT_PRESETS: Record<ViewportDevice, { width: number; height: number; isMobile?: boolean }> = {
  desktop: { width: 1280, height: 800, isMobile: false },
  mobile: { width: 375, height: 667, isMobile: true },
  tablet: { width: 768, height: 1024, isMobile: true },
};

class BrowserSession {
  public id: string;
  public context: BrowserContext;
  public page: Page;
  public currentUrl: string = 'about:blank';
  public title: string = 'New Tab';
  public viewportDevice: ViewportDevice = 'desktop';
  public consoleLogs: BrowserConsoleMessage[] = [];
  public networkFailures: NetworkFailure[] = [];
  public lastActivity: number = Date.now();
  public history: string[] = ['about:blank'];
  public historyIndex: number = 0;

  constructor(id: string, context: BrowserContext, page: Page) {
    this.id = id;
    this.context = context;
    this.page = page;
    this.setupListeners();
  }

  private setupListeners() {
    this.page.on('console', (msg) => {
      const type = msg.type() as 'log' | 'info' | 'warn' | 'error';
      this.consoleLogs.push({
        id: `con-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: type === 'error' || type === 'warn' || type === 'info' ? type : 'log',
        text: msg.text(),
        location: msg.location().url ? `${msg.location().url}:${msg.location().lineNumber}` : undefined,
        timestamp: Date.now(),
      });
      if (this.consoleLogs.length > 200) {
        this.consoleLogs.shift();
      }
    });

    this.page.on('pageerror', (err) => {
      this.consoleLogs.push({
        id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'error',
        text: err.message || String(err),
        location: err.stack?.split('\n')[1]?.trim(),
        timestamp: Date.now(),
      });
    });

    this.page.on('requestfailed', (req) => {
      this.networkFailures.push({
        url: req.url(),
        method: req.method(),
        failureText: req.failure()?.errorText || 'Failed to load resource',
        timestamp: Date.now(),
      });
      if (this.networkFailures.length > 100) {
        this.networkFailures.shift();
      }
    });

    this.page.on('response', (res) => {
      if (res.status() >= 400) {
        this.networkFailures.push({
          url: res.url(),
          method: res.request().method(),
          status: res.status(),
          failureText: `HTTP ${res.status()}`,
          timestamp: Date.now(),
        });
      }
    });

    // Auto-accept simple alert / confirm dialogs to prevent freeze
    this.page.on('dialog', async (dialog) => {
      try {
        await dialog.accept();
      } catch {
        // ignore
      }
    });

    // Subrequest SSRF interception
    this.page.route('**', async (route) => {
      try {
        const reqUrl = route.request().url();
        if (reqUrl === 'about:blank' || reqUrl.startsWith('project://')) {
          return await route.continue();
        }
        // Explicitly block file: and data:
        if (reqUrl.startsWith('file:') || reqUrl.startsWith('data:')) {
          return await route.abort('blockedbyclient');
        }
        const ssrf = await validateUrlForSsrf(reqUrl);
        if (!ssrf.allowed) {
          return await route.abort('blockedbyclient');
        }
        await route.continue();
      } catch {
        try {
          await route.abort('failed');
        } catch {
          // ignore
        }
      }
    }).catch(() => {});
  }

  public async setViewport(device: ViewportDevice) {
    this.viewportDevice = device;
    const preset = VIEWPORT_PRESETS[device] || VIEWPORT_PRESETS.desktop;
    await this.page.setViewportSize({ width: preset.width, height: preset.height });
  }

  public async navigate(url: string, rawHtml?: string): Promise<{ success: boolean; url: string; title: string; error?: string }> {
    this.lastActivity = Date.now();
    try {
      if (rawHtml) {
        await this.page.setContent(rawHtml, { waitUntil: 'load', timeout: 15000 });
        this.currentUrl = url || 'project://preview';
        this.title = await this.page.title().catch(() => 'Project Preview');
        this.recordHistory(this.currentUrl);
        return { success: true, url: this.currentUrl, title: this.title };
      }

      // Comprehensive SSRF check: resolves DNS, blocks private/reserved/link-local/loopback/CGNAT IPs
      const ssrf = await validateUrlForSsrf(url);
      if (!ssrf.allowed) {
        throw new Error(`SSRF Blocked: ${ssrf.reason || 'Restricted destination'}`);
      }

      const targetUrl = ssrf.normalizedUrl || url;
      await this.page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
      this.currentUrl = this.page.url();
      this.title = await this.page.title().catch(() => this.currentUrl);
      this.recordHistory(this.currentUrl);
      return { success: true, url: this.currentUrl, title: this.title };
    } catch (err: any) {
      return {
        success: false,
        url: this.currentUrl,
        title: this.title,
        error: err.message || String(err),
      };
    }
  }

  private recordHistory(url: string) {
    if (this.history[this.historyIndex] !== url) {
      this.history = this.history.slice(0, this.historyIndex + 1);
      this.history.push(url);
      this.historyIndex = this.history.length - 1;
    }
  }

  public async goBack() {
    if (this.historyIndex > 0) {
      this.historyIndex--;
      const target = this.history[this.historyIndex];
      await this.navigate(target);
      return true;
    }
    return false;
  }

  public async goForward() {
    if (this.historyIndex < this.history.length - 1) {
      this.historyIndex++;
      const target = this.history[this.historyIndex];
      await this.navigate(target);
      return true;
    }
    return false;
  }

  public async reload() {
    await this.page.reload({ timeout: 15000 }).catch(() => {});
  }

  public async click(selectorOrText: string): Promise<{ success: boolean; message: string }> {
    this.lastActivity = Date.now();
    try {
      // 1. Try exact selector
      let locator = this.page.locator(selectorOrText).first();
      let count = await locator.count();

      // 2. Try text / role matching if raw CSS selector didn't find anything
      if (count === 0) {
        locator = this.page.getByRole('button', { name: selectorOrText }).first();
        count = await locator.count();
      }
      if (count === 0) {
        locator = this.page.getByText(selectorOrText).first();
        count = await locator.count();
      }
      if (count === 0) {
        // Fallback: look for button or link containing text
        locator = this.page.locator(`button:has-text("${selectorOrText}"), a:has-text("${selectorOrText}"), input[value*="${selectorOrText}"]`).first();
        count = await locator.count();
      }

      if (count === 0) {
        throw new Error(`Element matching "${selectorOrText}" was not found on the page.`);
      }

      await locator.scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {});
      await locator.click({ timeout: 5000 });
      await this.page.waitForTimeout(300); // brief settling
      return { success: true, message: `Clicked element: ${selectorOrText}` };
    } catch (err: any) {
      return { success: false, message: err.message || String(err) };
    }
  }

  public async type(selector: string, text: string): Promise<{ success: boolean; message: string }> {
    this.lastActivity = Date.now();
    try {
      let locator = this.page.locator(selector).first();
      let count = await locator.count();

      if (count === 0) {
        locator = this.page.getByPlaceholder(selector).first();
        count = await locator.count();
      }
      if (count === 0) {
        locator = this.page.getByLabel(selector).first();
        count = await locator.count();
      }
      if (count === 0) {
        // Try common input fields
        locator = this.page.locator(`input[name="${selector}"], textarea[name="${selector}"]`).first();
        count = await locator.count();
      }

      if (count === 0) {
        throw new Error(`Input field matching "${selector}" was not found.`);
      }

      await locator.fill(text, { timeout: 5000 });
      return { success: true, message: `Filled input "${selector}" with "${text}"` };
    } catch (err: any) {
      return { success: false, message: err.message || String(err) };
    }
  }

  public async scroll(direction: 'up' | 'down' = 'down', amount: number = 400): Promise<{ success: boolean; message: string }> {
    this.lastActivity = Date.now();
    try {
      const delta = direction === 'down' ? amount : -amount;
      await this.page.evaluate((d) => window.scrollBy({ top: d, behavior: 'smooth' }), delta);
      await this.page.waitForTimeout(300);
      return { success: true, message: `Scrolled ${direction} by ${amount}px` };
    } catch (err: any) {
      return { success: false, message: err.message || String(err) };
    }
  }

  public async getSnapshot(includeScreenshot: boolean = true): Promise<BrowserSnapshot> {
    this.lastActivity = Date.now();
    const url = this.page.url();
    const title = await this.page.title().catch(() => url);
    const viewport = this.page.viewportSize() || { width: 1280, height: 800 };

    let screenshotBase64: string | undefined = undefined;
    if (includeScreenshot) {
      try {
        const buf = await this.page.screenshot({ type: 'png', timeout: 5000 });
        screenshotBase64 = `data:image/png;base64,${buf.toString('base64')}`;
      } catch {
        // ignore screenshot failures on destroyed/loading pages
      }
    }

    // Inspect interactive elements
    const interactiveElements: BrowserInteractiveElement[] = await this.page.evaluate(() => {
      const items: any[] = [];
      const nodes = Array.from(
        document.querySelectorAll(
          'button, a, input, select, textarea, [role="button"], [role="link"], [role="checkbox"], [tabindex]:not([tabindex="-1"])'
        )
      );

      for (const el of nodes.slice(0, 50)) {
        const rect = el.getBoundingClientRect();
        const style = window.getComputedStyle(el);
        const isVisible =
          rect.width > 0 &&
          rect.height > 0 &&
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          style.opacity !== '0';

        const tagName = el.tagName.toLowerCase();
        const text = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60);
        const type = (el as HTMLInputElement).type;
        const role = el.getAttribute('role') || undefined;
        const id = el.id || undefined;
        const name = (el as any).name || undefined;
        const href = (el as HTMLAnchorElement).href || undefined;
        const placeholder = (el as HTMLInputElement).placeholder || undefined;
        const value = (el as HTMLInputElement).value || undefined;
        const isEnabled = !(el as HTMLButtonElement).disabled;

        // Construct stable selector
        let selector = tagName;
        if (id) {
          selector = `#${id}`;
        } else if (name) {
          selector = `${tagName}[name="${name}"]`;
        } else if (type && tagName === 'input') {
          selector = `input[type="${type}"]`;
        } else if (text && (tagName === 'button' || tagName === 'a')) {
          selector = `${tagName}:has-text("${text.slice(0, 20)}")`;
        }

        items.push({
          id,
          tagName,
          type,
          role,
          text,
          selector,
          href,
          value,
          placeholder,
          isVisible,
          isEnabled,
        });
      }
      return items;
    }).catch(() => []);

    // Summary of page layout
    const pageStructureSummary = await this.page.evaluate(() => {
      const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
        .map((h) => `${h.tagName}: ${(h.textContent || '').trim().slice(0, 50)}`)
        .slice(0, 8);
      const forms = Array.from(document.querySelectorAll('form')).map((f, i) => {
        const inputs = Array.from(f.querySelectorAll('input, select, textarea'))
          .map((inp) => (inp as any).name || (inp as any).type || inp.tagName.toLowerCase())
          .join(', ');
        return `Form #${i + 1} (${inputs || 'no inputs'})`;
      });
      return [
        headings.length > 0 ? `Headings: ${headings.join(' | ')}` : null,
        forms.length > 0 ? `Forms: ${forms.join(' | ')}` : null,
      ]
        .filter(Boolean)
        .join('\n');
    }).catch(() => '');

    return {
      url,
      title,
      viewport,
      screenshotBase64,
      interactiveElements,
      consoleErrors: this.consoleLogs.filter((l) => l.type === 'error'),
      networkFailures: this.networkFailures,
      pageStructureSummary,
    };
  }

  public async evaluate(code: string): Promise<any> {
    this.lastActivity = Date.now();
    return await this.page.evaluate(code);
  }

  public async close() {
    await this.page.close().catch(() => {});
    await this.context.close().catch(() => {});
  }
}

// Global browser instance manager
class BrowserService {
  private browser: Browser | null = null;
  private sessions: Map<string, BrowserSession> = new Map();
  private isInitializing: boolean = false;

  private async getBrowser(): Promise<Browser> {
    if (this.browser) return this.browser;
    if (this.isInitializing) {
      while (this.isInitializing) {
        await new Promise((r) => setTimeout(r, 100));
      }
      if (this.browser) return this.browser;
    }

    this.isInitializing = true;
    try {
      let executablePath: string | undefined = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
      if (!executablePath) {
        const candidates = [
          '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell',
          '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
          '/ms-playwright/chromium-1248/chrome-linux/chrome',
          '/usr/bin/chromium',
          '/usr/bin/chromium-browser',
          '/usr/bin/google-chrome',
        ];
        // Also look inside /ms-playwright directory if it exists
        try {
          if (fs.existsSync('/ms-playwright')) {
            const entries = fs.readdirSync('/ms-playwright');
            for (const entry of entries) {
              const fullCandidate = path.join('/ms-playwright', entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
              if (fs.existsSync(fullCandidate)) {
                candidates.unshift(fullCandidate);
                break;
              }
            }
          }
        } catch {}

        for (const c of candidates) {
          if (fs.existsSync(c)) {
            executablePath = c;
            break;
          }
        }
      }

      this.browser = await chromium.launch({
        headless: true,
        executablePath,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-accelerated-2d-canvas',
          '--no-first-run',
          '--no-zygote',
          '--disable-gpu',
        ],
      });
      console.log(`[BrowserService] Playwright Chromium engine launched successfully (executable: ${executablePath || 'default'}).`);
      return this.browser;
    } finally {
      this.isInitializing = false;
    }
  }

  public async getOrCreateSession(sessionId: string, initialDevice: ViewportDevice = 'desktop'): Promise<BrowserSession> {
    const existing = this.sessions.get(sessionId);
    if (existing) {
      existing.lastActivity = Date.now();
      return existing;
    }

    const browser = await this.getBrowser();
    const preset = VIEWPORT_PRESETS[initialDevice] || VIEWPORT_PRESETS.desktop;
    const context = await browser.newContext({
      viewport: { width: preset.width, height: preset.height },
      userAgent:
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 LurkAgent/1.0',
    });

    const page = await context.newPage();
    const session = new BrowserSession(sessionId, context, page);
    session.viewportDevice = initialDevice;
    this.sessions.set(sessionId, session);
    return session;
  }

  public getSession(sessionId: string): BrowserSession | undefined {
    return this.sessions.get(sessionId);
  }

  public async closeSession(sessionId: string): Promise<boolean> {
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    await session.close();
    this.sessions.delete(sessionId);
    return true;
  }

  public async cleanupStaleSessions(maxAgeMs: number = 30 * 60 * 1000) {
    const now = Date.now();
    for (const [id, session] of this.sessions.entries()) {
      if (now - session.lastActivity > maxAgeMs) {
        console.log(`[BrowserService] Cleaning up inactive session: ${id}`);
        await session.close().catch(() => {});
        this.sessions.delete(id);
      }
    }
  }

  public async closeAll(): Promise<void> {
    for (const [id, session] of this.sessions.entries()) {
      await session.close().catch(() => {});
      this.sessions.delete(id);
    }
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
  }
}

export const browserService = new BrowserService();
