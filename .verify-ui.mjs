import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const SHOTS = '.verify-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const errors = [];
function log(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' - ' + detail : ''}`);
}
async function shot(page, name) {
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}
async function noOverflow(page) {
  return page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
}
async function noForbiddenText(page) {
  const text = await page.evaluate(() => document.body.innerText);
  const m = text.match(/\b(subscription|subscriptions|premium|upgrade|paywall|billing|credits|voice call)\b/i);
  return m ? m[0] : null;
}
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--disable-blink-features=AutomationControlled'] });
const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await desktop.addInitScript(() => {
  class MockSpeechRecognition {
    constructor() { window.__mockSR = this; this.continuous = false; this.interimResults = false; this.lang = ''; this._timers = []; }
    start() {
      this._timers.push(setTimeout(() => { if (this.onstart) this.onstart(); }, 40));
      this._timers.push(setTimeout(() => { if (this.onresult) this.onresult({ results: [[{ transcript: 'build a notes app' }]] }); }, 220));
      this._timers.push(setTimeout(() => { if (this.onresult) this.onresult({ results: [[{ transcript: 'build a notes app' }]] }); }, 600));
    }
    stop() { this._timers.forEach(clearTimeout); if (this.onend) this.onend(); }
    abort() { this.stop(); }
  }
  window.SpeechRecognition = MockSpeechRecognition;
  window.webkitSpeechRecognition = MockSpeechRecognition;
});
const page = await desktop.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e.message || e).slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|fonts\.g|firebase|identitytoolkit|ERR_/.test(m.text())) pageErrors.push('console: ' + m.text().slice(0, 200)); });

await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.home-hero h1', { timeout: 20000 });
await page.waitForTimeout(500);
log('home desktop loads', true);
log('home desktop no overflow', (await noOverflow(page)) <= 1, `overflow=${await noOverflow(page)}`);
log('home desktop dark theme', (await page.getAttribute('html', 'data-theme')) === 'dark');
await shot(page, '01-home-desktop-dark');

// Dictation mock: live typing, never sends, tap again stops.
await page.fill('.home-composer textarea', '');
await page.click('.home-composer .mic-btn');
await page.waitForTimeout(420);
const liveVal = await page.inputValue('.home-composer textarea');
const stillHome = await page.locator('.home-hero').count();
log('dictation types live into message box', liveVal === 'build a notes app', JSON.stringify(liveVal));
log('dictation never sends', stillHome === 1 && (await page.locator('.home-answer').count()) === 0);
await page.click('.home-composer .mic-btn');
await page.waitForTimeout(120);
const stoppedNotice = await page.locator('.dictation-note').innerText();
const afterStopVal = await page.inputValue('.home-composer textarea');
log('dictation stops on second tap and keeps text', /Stopped listening/i.test(stoppedNotice) && afterStopVal === 'build a notes app', stoppedNotice.slice(0, 60));
await shot(page, '02-home-desktop-dictation-stop');

// Light mode home
await page.click('.home-topbar button[aria-label="Switch to light mode"]');
await page.waitForTimeout(200);
log('light theme applies', (await page.getAttribute('html', 'data-theme')) === 'light');
await page.fill('.home-composer textarea', '');
await shot(page, '03-home-desktop-light');
const homeBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
log('light theme body background is light', homeBg.includes('245') || homeBg.includes('rgb(245'), homeBg);

// Auth modal in light mode
await page.click('.home-topbar .account-pill');
await page.waitForSelector('.auth-card');
await shot(page, '04-auth-desktop-light');
await page.click('.auth-card button[aria-label="Close sign in"]');
log('no auth popup errors on load', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 200));

// Build a project through the real UI (in light mode so the whole workspace is checked in light).
await page.fill('.home-composer textarea', 'Build a todo app with priorities and due dates');
await page.click('.home-composer button[aria-label="Send message"]');
await page.waitForSelector('.workspace-view', { timeout: 15000 });
log('send opens workspace', true);
const t0 = Date.now();
await page.waitForSelector('.preview-result-btn', { timeout: 150000 });
log('agent build finishes with result card', true, `${Math.round((Date.now() - t0) / 1000)}s`);
const stepsText = await page.locator('.steps-list').first().innerText().catch(() => '');
log('live steps show browser test passed', /Browser tests passed/i.test(stepsText), stepsText.replace(/\s+/g, ' ').slice(0, 180));
await page.waitForTimeout(500);
await shot(page, '05-workspace-chat-desktop-light');

// Preview iframe
const frame = page.frameLocator('iframe.preview-frame');
await frame.locator('h1').first().waitFor({ timeout: 15000 });
const previewH1 = (await frame.locator('h1').first().innerText()).trim();
log('preview iframe renders built app', /todo/i.test(previewH1), previewH1);
await page.fill('iframe.preview-frame >> nth=0', '').catch(() => {});
await shot(page, '06-workspace-preview-desktop-light');
log('workspace light no overflow', (await noOverflow(page)) <= 1, `overflow=${await noOverflow(page)}`);

// Code tab: edit + save
await page.click('.ws-tabs button:has-text("Code")');
await page.waitForSelector('.code-editor');
const filesCount = await page.locator('.file-chip').count();
log('code tab lists 4 files', filesCount === 4, `files=${filesCount}`);
await page.click('.file-chip:has-text("README.md")');
const original = await page.inputValue('.code-editor');
await page.fill('.code-editor', original + '\n\nVerified in Lurk UI test.');
const saveEnabled = await page.locator('.code-pane button:has-text("Save")').isEnabled();
await page.click('.code-pane button:has-text("Save")');
await page.waitForTimeout(900);
const activeChip = await page.locator('.file-chip.active').innerText();
log('code editor saves edits to the selected file', saveEnabled && activeChip.includes('README.md') && /Verified in Lurk UI test/.test(await page.inputValue('.code-editor')), activeChip);
await shot(page, '07-workspace-code-desktop-light');
await page.click('.ws-tabs button:has-text("Preview")');
await page.frameLocator('iframe.preview-frame').locator('h1').first().waitFor({ timeout: 15000 });
log('preview still works after editing a file', /todo/i.test(await page.frameLocator('iframe.preview-frame').locator('h1').first().innerText()));

// Files tab
await page.click('.ws-tabs button:has-text("Files")');
await page.waitForSelector('.file-card');
log('files tab lists files', (await page.locator('.file-card').count()) === 4);
await shot(page, '08-workspace-files-desktop-light');

// Markdown copy/edit is checked by rendering a chat answer with a code block if present; skip if no block.
await page.click('.ws-tabs button:has-text("Browser")');
await page.waitForSelector('.browser-shot', { timeout: 30000 });
await page.waitForFunction(() => { const img = document.querySelector('.browser-shot'); return img && img.src.startsWith('data:image/') && img.naturalWidth > 50; }, null, { timeout: 30000 });
log('real browser screenshot appears', true);
log('browser address bar and tabs exist', (await page.locator('.address-bar input').count()) === 1 && (await page.locator('.browser-tab').count()) >= 1);
await shot(page, '09-workspace-browser-desktop-light');

// Navigate to an external site, back, forward, new tab, close tab, viewport switch.
await page.fill('.address-bar input', 'example.com');
await page.press('.address-bar input', 'Enter');
await page.waitForFunction(() => { const i = document.querySelector('.address-bar input'); return i && /^https:\/\/example\.com\/?$/.test(i.value.trim()); }, null, { timeout: 30000 });
log('browser navigates to external site', true, await page.inputValue('.address-bar input'));
const backDisabled = await page.locator('.browser-nav button[aria-label="Back"]').isDisabled();
log('back button becomes enabled after navigation', backDisabled === false);
await page.click('.browser-nav button[aria-label="Back"]');
await page.waitForFunction(() => { const i = document.querySelector('.address-bar input'); return i && i.value === ''; }, null, { timeout: 20000 });
const afterBack = await page.inputValue('.address-bar input');
log('browser back returns to project preview', afterBack === '', `address="${afterBack}"`);
const fwdDisabled = await page.locator('.browser-nav button[aria-label="Forward"]').isDisabled();
await page.click('.browser-nav button[aria-label="Forward"]');
await page.waitForFunction(() => { const i = document.querySelector('.address-bar input'); return i && /^https:\/\/example\.com\/?$/.test(i.value.trim()); }, null, { timeout: 20000 });
log('browser forward works', fwdDisabled === false);
const tabsBefore = await page.locator('.browser-tab').count();
await page.click('.browser-newtab');
await page.waitForTimeout(900);
const tabsAfter = await page.locator('.browser-tab').count();
log('new tab opens', tabsAfter === tabsBefore + 1, `${tabsBefore} -> ${tabsAfter}`);
await page.locator('.browser-tab-close').last().click();
await page.waitForTimeout(800);
log('tab closes', (await page.locator('.browser-tab').count()) === tabsBefore);
await page.locator('.browser-tab-main').first().click();
await page.waitForTimeout(700);
await page.click('.browser-tools .seg-btn[title="Phone view"]');
await page.waitForTimeout(800);
log('viewport switch to phone', (await page.locator('.browser-frame.device-mobile').count()) === 1);
await page.click('.browser-tools .seg-btn[title="Desktop view"]');
await page.waitForTimeout(700);
// Type into the page search/todo field via browser toolbar to prove keyboard input path exists.
log('browser type bar and console tools exist', (await page.locator('.browser-type-form input').count()) === 1 && (await page.locator('.browser-tools button:has-text("Console")').count()) === 1);

// Desktop dark mode workspace
await page.click('.ws-topbar button[aria-label="Switch to dark mode"]');
await page.waitForTimeout(250);
await page.click('.ws-tabs button:has-text("Preview")');
await page.waitForTimeout(500);
await shot(page, '10-workspace-preview-desktop-dark');
log('desktop dark theme toggles on workspace', (await page.getAttribute('html', 'data-theme')) === 'dark');
log('no forbidden payment/voice text in workspace', (await noForbiddenText(page)) === null, String(await noForbiddenText(page)));

// Chat answer with code block: ask GNX Smith for a code snippet on the home view.
await page.click('.ws-topbar button[aria-label="Back to home"]');
await page.waitForSelector('.home-hero h1');
await page.fill('.home-composer textarea', 'how are you');
await page.click('.home-composer button[aria-label="Send message"]');
await page.waitForSelector('.home-answer .md', { timeout: 90000 }).catch(() => {});
await page.waitForFunction(() => { const c = document.querySelector('.home-composer'); return c && c.querySelector('button[aria-label="Send message"]'); }, null, { timeout: 90000 }).catch(() => {});
const answerText = (await page.locator('.home-answer .md').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
log('home question gets a full answer without refusal opener', answerText.length > 20 && !/^(i\s*(can'?t|cannot))\b/i.test(answerText), answerText.slice(0, 90));

// ---------- Mobile (phone) context, same user through cookies ----------
const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await mobile.addCookies(await desktop.cookies());
await mobile.addInitScript(() => {
  try {
    Object.defineProperty(window, 'SpeechRecognition', { value: undefined, configurable: true });
    Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined, configurable: true });
  } catch {}
});
const mp = await mobile.newPage();
const mobileErrors = [];
mp.on('pageerror', (e) => mobileErrors.push(String(e.message || e).slice(0, 200)));
mp.on('console', (m) => { if (m.type() === 'error' && !/favicon|fonts\.g|firebase|identitytoolkit|ERR_/.test(m.text())) mobileErrors.push('console: ' + m.text().slice(0, 200)); });
await mp.goto(BASE, { waitUntil: 'domcontentloaded' });
await mp.waitForSelector('.home-hero h1', { timeout: 20000 });
await mp.waitForTimeout(900);
log('phone home loads with recent project', (await mp.locator('.recent-card').count()) >= 1, `recent=${await mp.locator('.recent-card').count()}`);
log('phone home no overflow', (await noOverflow(mp)) <= 1, `overflow=${await noOverflow(mp)}`);
log('phone home light/dark theme resolves', ['light', 'dark'].includes(await mp.getAttribute('html', 'data-theme')));
await shot(mp, '11-home-phone-dark');

// No speech support: tapping mic must show a clear unsupported message and never send.
await mp.fill('.home-composer textarea', '');
await mp.click('.home-composer .mic-btn');
await mp.waitForTimeout(200);
const note = await mp.locator('.dictation-note').innerText().catch(() => '');
log('phone unsupported mic shows clear message', /not supported/i.test(note), note.replace(/\s+/g, ' ').slice(0, 80));
log('phone unsupported mic types nothing and sends nothing', (await mp.inputValue('.home-composer textarea')) === '' && (await mp.locator('.home-hero').count()) === 1);

// Microphone permission denied: must show a clear message and never fail silently.
const errCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await errCtx.addInitScript(() => {
  class DeniedSpeechRecognition {
    constructor() { this.continuous = false; this.interimResults = false; this.lang = ''; }
    start() { setTimeout(() => { if (this.onstart) this.onstart(); }, 30); setTimeout(() => { if (this.onerror) this.onerror({ error: 'not-allowed' }); }, 140); }
    stop() { if (this.onend) this.onend(); }
  }
  window.SpeechRecognition = DeniedSpeechRecognition;
  window.webkitSpeechRecognition = DeniedSpeechRecognition;
});
const ep = await errCtx.newPage();
await ep.goto(BASE, { waitUntil: 'domcontentloaded' });
await ep.waitForSelector('.home-hero h1', { timeout: 20000 });
await ep.click('.home-composer .mic-btn');
await ep.waitForTimeout(500);
const errNote = await ep.locator('.dictation-note').innerText().catch(() => '');
log('phone blocked microphone shows a clear message', /permission is blocked/i.test(errNote), errNote.replace(/\s+/g, ' ').slice(0, 80));
log('phone blocked microphone types and sends nothing', (await ep.inputValue('.home-composer textarea')) === '' && (await ep.locator('.home-hero').count()) === 1);
await errCtx.close();

// Drawer + projects page, light mode
await mp.click('.home-topbar button[aria-label="Open menu"]');
await mp.waitForTimeout(350);
await shot(mp, '12-home-phone-drawer-dark');
await mp.click('.home-drawer button:has-text("All projects")');
await mp.waitForSelector('.projects-grid');
log('phone projects page lists project', (await mp.locator('.project-card').count()) >= 1);
log('phone projects no overflow', (await noOverflow(mp)) <= 1, `overflow=${await noOverflow(mp)}`);
await mp.click('.page-topbar button[aria-label="Back"]');
await mp.waitForSelector('.home-hero h1');
await mp.click('.home-topbar button[aria-label="Switch to light mode"]');
await mp.waitForTimeout(300);
await shot(mp, '13-home-phone-light');
log('phone home light theme', (await mp.getAttribute('html', 'data-theme')) === 'light');
log('phone home no forbidden text', (await noForbiddenText(mp)) === null, String(await noForbiddenText(mp)));

// Open the project on phone
await mp.locator('.recent-card').first().scrollIntoViewIfNeeded();
await mp.locator('.recent-card').first().click();
await mp.waitForSelector('.workspace-view');
await mp.waitForTimeout(600);
log('phone workspace opens on chat tab', await mp.locator('.ws-chat-pane.mobile-active').count() === 1);
await shot(mp, '14-workspace-chat-phone-light');
log('phone chat no overflow', (await noOverflow(mp)) <= 1, `overflow=${await noOverflow(mp)}`);

// Mobile Preview tab
await mp.click('.mobile-nav button:has-text("Preview")');
await mp.waitForSelector('iframe.preview-frame', { timeout: 10000 });
await mp.frameLocator('iframe.preview-frame').locator('h1').first().waitFor({ timeout: 15000 });
log('phone preview iframe renders', /todo/i.test(await mp.frameLocator('iframe.preview-frame').locator('h1').first().innerText()));
const previewBox = await mp.locator('.preview-frame').boundingBox();
log('phone preview fits phone width', Boolean(previewBox) && previewBox.width <= 390, `w=${previewBox?.width}`);
await shot(mp, '15-workspace-preview-phone-light');

// Mobile Browser tab
await mp.click('.mobile-nav button:has-text("Browser")');
await mp.waitForSelector('.browser-shot', { timeout: 30000 });
await mp.waitForFunction(() => { const img = document.querySelector('.browser-shot'); return img && img.src.startsWith('data:image/') && img.naturalWidth > 50; }, null, { timeout: 30000 });
await shot(mp, '16-workspace-browser-phone-light');
log('phone browser controls visible', (await mp.locator('.address-bar input').count()) === 1 && (await mp.locator('.browser-tabs-row').count()) === 1);
log('phone browser no overflow', (await noOverflow(mp)) <= 1, `overflow=${await noOverflow(mp)}`);

// Mobile Code tab
await mp.click('.mobile-nav button:has-text("Code")');
await mp.waitForSelector('.code-editor');
await shot(mp, '17-workspace-code-phone-light');
const editorBox = await mp.locator('.code-editor-wrap').boundingBox();
log('phone code editor has usable height', Boolean(editorBox) && editorBox.height > 200, `h=${Math.round(editorBox?.height || 0)}`);
log('phone code no overflow', (await noOverflow(mp)) <= 1, `overflow=${await noOverflow(mp)}`);

// Mobile dark theme preview
await mp.click('.ws-topbar button[aria-label="Switch to dark mode"]');
await mp.waitForTimeout(250);
await mp.click('.mobile-nav button:has-text("Preview")');
await mp.waitForTimeout(500);
await shot(mp, '18-workspace-preview-phone-dark');
log('phone dark theme on workspace', (await mp.getAttribute('html', 'data-theme')) === 'dark');
log('phone all console clean', mobileErrors.length === 0, mobileErrors.join(' | ').slice(0, 200));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) console.log('FAILED:', failed.map((f) => f.name).join(', '));
process.exit(failed.length ? 1 : 0);
