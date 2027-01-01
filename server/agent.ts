import crypto from 'node:crypto';
import { config, safeLog } from './config';
import { browserService } from './browserService';
import {
  editProjectFilesWithSmith,
  generateProjectFilesWithSmith,
  hardenProjectFiles,
  narrateWithSmith,
  planWithSmith,
  projectKind,
  SmithBuildError,
  type SmithFileCallbacks,
} from './smithBuilder';
import { callGnxSmith, removeLeadingRefusal } from './gnxSmithClient';
import { markModelFailure, markModelSuccess, modelDisplayName, routeModels } from './modelRouter';
import { sanitizePublicText } from './publicCopy';
import { paletteForColor, researchBrief, researchPrompt } from './webResearch';
import { attachOgPng } from './brandAssets';
import { ensureHtmlBrandTags } from '../src/utils/brandAssets';
import { deleteEphemeralProject, saveEphemeralProject } from './ephemeralProjects';
import {
  captureProjectVersion,
  deleteProject,
  ensurePreviewToken,
  loadProject,
  saveProject,
  snapshotLabelForIterate,
  type AgentStep,
  type ChatMessage,
  type LurkProject,
  type ProjectFile,
  type ProjectSpec,
} from './projects';

export type AgentEmit = (event: Record<string, unknown>) => void;

function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

export function previewPath(specProject: LurkProject, uid: string): string {
  const token = ensurePreviewToken(uid, specProject);
  return `/api/preview/${encodeURIComponent(token)}/index.html`;
}

export function internalPreviewUrl(token: string): string {
  return `http://127.0.0.1:${config.port}/api/preview/${encodeURIComponent(token)}/index.html`;
}

function makeStep(id: string, label: string, type: AgentStep['type'] = 'plan', kind?: AgentStep['kind']): AgentStep {
  return { id, label, status: 'running', type, kind };
}

function addedLines(content: string): number {
  return content ? content.split('\n').length : 0;
}

/**
 * Streams one short Smith-written line about the current step. If Smith fails
 * or returns nothing, the step is shown alone with no sentence.
 */
async function smithNarration(options: {
  emit: AgentEmit;
  stepId: string;
  path?: string;
  context: string;
  signal?: AbortSignal;
  deadline?: number;
}): Promise<string> {
  let wrote = false;
  try {
    const line = await narrateWithSmith(options.context, {
      signal: options.signal,
      deadline: options.deadline,
      onDelta: (delta) => {
        wrote = true;
        options.emit({ type: 'token', kind: 'narration', stepId: options.stepId, path: options.path, text: delta });
      },
    });
    if (wrote) {
      options.emit({ type: 'token', kind: 'narration', stepId: options.stepId, path: options.path, text: '\n\n' });
    }
    return line;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    return '';
  }
}

interface TestOutcome {
  ran: boolean;
  passed: boolean;
  checks: string[];
  errors: string[];
  mobileOverflow?: number;
  viaBrowser?: boolean;
}

const PREVIEW_PATH_RE = /https?:\/\/[^\s)]*?\/api\/preview\/[^\s)]*/g;

/** Turns a signed preview URL into a short readable path, so errors stay readable. */
function tidyLocation(location: string): string {
  const withFile = location.replace(/https?:\/\/[^\s)]*?\/api\/preview\/[^\s)]*?\/([^\s)]+)/g, '$1');
  let out = withFile.replace(PREVIEW_PATH_RE, 'app');
  out = out.replace(/https?:\/\/[^\s)]+/i, (raw) => {
    try {
      const u = new URL(raw);
      return u.pathname;
    } catch {
      return raw;
    }
  });
  return out.replace(/^\/+/, '');
}

function formatLogError(entry: { text: string; location?: string }): string {
  const text = String(entry.text || '')
    .replace(PREVIEW_PATH_RE, 'app')
    .replace(/\s+/g, ' ')
    .trim();
  const location = entry.location ? tidyLocation(String(entry.location)) : '';
  const message = location && !text.includes(location) ? `${text} (${location})` : text;
  return message.length > 240 ? `${message.slice(0, 237)}...` : message;
}

/**
 * Drives a todo app like a user: adds two tasks, marks one done, checks the
 * All, Active and Done filters, deletes a task, reloads, and checks that the
 * saved tasks come back. Used to catch apps that render but do not work.
 */
async function exerciseTodoApp(page: any, checks: string[], errors: string[]): Promise<void> {
  const first = 'Lurk task one';
  const second = 'Lurk task two';
  const input = page
    .locator('form input[type="text"]:visible, form input:not([type]):visible, input[type="text"]:visible, input:not([type]):visible, input[type="search"]:visible')
    .first();
  if (!(await input.count().catch(() => 0))) {
    errors.push('The todo app has no text input for a new task. Add an input and an Add button.');
    return;
  }
  const addTask = async (text: string): Promise<void> => {
    await input.fill(text).catch(() => {});
    let clicked = false;
    const form = input.locator('xpath=ancestor::form[1]');
    if (await form.count().catch(() => 0)) {
      const button = form.locator('button[type="submit"]:visible, input[type="submit"]:visible, button:visible').first();
      if (await button.count().catch(() => 0)) {
        await button.click({ timeout: 2000 }).catch(() => {});
        clicked = true;
      }
    }
    if (!clicked) {
      const add = page.locator('button:visible', { hasText: /^\s*(add|\+|plus)/i }).first();
      if (await add.count().catch(() => 0)) {
        await add.click({ timeout: 2000 }).catch(() => {});
        clicked = true;
      }
    }
    if (!clicked) await input.press('Enter').catch(() => {});
    await page.waitForTimeout(200);
  };
  const visibleTasks = async (names: string[]): Promise<Record<string, boolean>> =>
    page.evaluate((list: string[]) => {
      const vis = (el: any) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
      };
      const out: Record<string, boolean> = {};
      for (const name of list) {
        const items = [...document.querySelectorAll('li, [class*="task"], [class*="todo"]')].filter(
          (el: any) => vis(el) && String(el.innerText || '').includes(name)
        );
        out[name] = items.some((el: any) => [...el.children].every((c: any) => !String(c.innerText || '').includes(name)));
      }
      return out;
    }, names);
  const markControl = async (name: string, kind: 'toggle' | 'delete'): Promise<boolean> =>
    page.evaluate(
      ({ name, kind }: { name: string; kind: string }) => {
        const vis = (el: any) => {
          const r = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
        };
        const items = [...document.querySelectorAll('li, [class*="task-item"], [class*="todo-item"], [class*="task"], [class*="todo"]')]
          .filter((el: any) => vis(el) && String(el.innerText || '').includes(name) && el.querySelector('button, input[type="checkbox"], [role="button"]'))
          .sort((a: any, b: any) => {
            const ra = a.getBoundingClientRect();
            const rb = b.getBoundingClientRect();
            return ra.width * ra.height - rb.width * rb.height;
          });
        const item = items[0];
        if (!item) return false;
        const label = (el: any) => `${el.innerText || ''} ${el.className || ''} ${el.getAttribute('aria-label') || ''} ${el.title || ''}`;
        const controls = [...item.querySelectorAll('input[type="checkbox"], button, [role="button"], [role="checkbox"], [role="switch"], a')].filter(vis);
        const bad = /delete|remove|clear|×|✕|✖|🗑/i;
        let pick: any;
        if (kind === 'toggle') {
          pick =
            controls.find((c: any) => c.matches('input[type="checkbox"]')) ||
            controls.find((c: any) => /toggle|done|complete|check|finish|✓|✔|mark/i.test(label(c)) && !bad.test(label(c)));
        } else {
          pick = controls.find((c: any) => /delete|remove|clear|×|✕|✖|🗑|trash/i.test(label(c)));
        }
        if (!pick) return false;
        pick.setAttribute('data-lurk-test-control', kind);
        return true;
      },
      { name, kind }
    );
  const doneState = async (name: string): Promise<boolean | null> =>
    page.evaluate((taskName: string) => {
      const vis = (el: any) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
      };
      const items = [...document.querySelectorAll('li, [class*="task-item"], [class*="todo-item"], [class*="task"], [class*="todo"]')]
        .filter((el: any) => vis(el) && String(el.innerText || '').includes(taskName))
        .sort((a: any, b: any) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          return ra.width * ra.height - rb.width * rb.height;
        });
      const item = items[0] as any;
      if (!item) return null;
      const classes = [item, ...item.querySelectorAll('*')].map((el: any) => `${el.className || ''} ${el.getAttribute('aria-label') || ''}`).join(' ');
      const box = item.querySelector('input[type="checkbox"]');
      const aria = item.querySelector('[aria-checked="true"], [aria-pressed="true"]');
      const strike = [item, ...item.querySelectorAll('*')].some((el: any) => /line-through/.test(getComputedStyle(el).textDecorationLine || getComputedStyle(el).textDecoration || ''));
      return /(^|[\s_-])(done|completed?|checked|finished|is-done)([\s_-]|$)/i.test(classes) || !!(box && box.checked) || !!aria || strike;
    }, name);
  const markFilter = async (which: 'active' | 'done' | 'all'): Promise<boolean> =>
    page.evaluate((want: string) => {
      const vis = (el: any) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
      };
      const wanted = document.querySelectorAll(`[data-lurk-test-filter="${want}"]`);
      wanted.forEach((el) => el.removeAttribute('data-lurk-test-filter'));
      const re = want === 'active' ? /^\s*active\s*$/i : want === 'done' ? /^\s*(done|completed?)\s*$/i : /^\s*all(\s+all)?\s*$/i;
      const candidates = [...document.querySelectorAll('button, a, [role="button"], [role="tab"], label')].filter(vis);
      const matches = candidates.filter((el: any) => re.test(String(el.innerText || el.textContent || '')));
      if (!matches.length) return false;
      // Prefer a button that sits in a group with the other filter buttons.
      const pick = matches.find((el: any) => el.parentElement && matches.some((other: any) => other !== el && other.parentElement === el.parentElement)) || matches[0];
      pick.setAttribute('data-lurk-test-filter', want);
      return true;
    }, which);
  const clickMarked = async (attr: string): Promise<void> => {
    const target = page.locator(`[${attr}]`).first();
    if (await target.count().catch(() => 0)) {
      await target.click({ timeout: 2500, force: true }).catch(() => {});
      await page.waitForTimeout(260);
    }
  };

  await addTask(first);
  await addTask(second);
  const afterAdd = await visibleTasks([first, second]);
  if (!afterAdd[first] || !afterAdd[second]) {
    errors.push('The todo app did not show both new tasks after adding them. Adding a task from the form in app.js must render it in the list.');
    return;
  }
  checks.push('A todo app adds two tasks to the list');

  let toggleOk = false;
  const hasToggle = await markControl(first, 'toggle');
  if (!hasToggle) {
    errors.push('Each task row has no Toggle or Done control inside it. Put a checkbox or a Toggle button inside each task li in app.js so a user can mark a task as done.');
  } else {
    await clickMarked('data-lurk-test-control="toggle"');
    const isDone = await doneState(first);
    if (!isDone) {
      errors.push('Clicking the task Toggle control did not mark the task as done. Add a done class or a checked checkbox to the task in the submit handler.');
    } else {
      toggleOk = true;
      checks.push('A todo task can be marked as done');
    }
  }

  const filters: Array<'active' | 'done' | 'all'> = ['active', 'done', 'all'];
  const found: Record<string, boolean> = {};
  for (const which of filters) found[which] = await markFilter(which);
  if (!found.active || !found.done || !found.all) {
    errors.push('The todo app has no All, Active and Done filter buttons. Add three filter buttons in app.js that show and hide tasks. Keep only one set of filter buttons.');
  } else {
    let filterOk = true;
    if (toggleOk) {
      await clickMarked('data-lurk-test-filter="active"');
      const activeView = await visibleTasks([first, second]);
      if (activeView[first] || !activeView[second]) {
        filterOk = false;
        errors.push('The Active filter still shows done tasks or hides active tasks. The Active filter must show only tasks that are not done.');
      }
      await clickMarked('data-lurk-test-filter="done"');
      const doneView = await visibleTasks([first, second]);
      if (!doneView[first] || doneView[second]) {
        filterOk = false;
        errors.push('The Done filter does not show only done tasks. The Done filter must hide tasks that are not done.');
      }
    }
    await clickMarked('data-lurk-test-filter="all"');
    const allView = await visibleTasks([first, second]);
    if (!allView[first] || !allView[second]) {
      filterOk = false;
      errors.push('The All filter must show every task again. Do not remove tasks from the list when a filter is clicked.');
    }
    if (filterOk && toggleOk) checks.push('The All, Active and Done filters show the right tasks');
  }

  let deleteOk = false;
  const hasDelete = await markControl(second, 'delete');
  if (!hasDelete) {
    errors.push('Each task row has no Delete button inside it. Put a Delete button inside each task li in app.js so a user can remove a task.');
  } else {
    await clickMarked('data-lurk-test-control="delete"');
    const afterDelete = await visibleTasks([first, second]);
    if (afterDelete[second] || !afterDelete[first]) {
      errors.push('Clicking the task Delete button did not remove only that task from the list.');
    } else {
      deleteOk = true;
      checks.push('A todo task can be deleted');
    }
  }

  await page.reload({ waitUntil: 'load', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(450);
  const afterReload = await visibleTasks([first, second]);
  if (!afterReload[first]) {
    errors.push('Tasks saved in localStorage did not come back after a page reload. Save every task, including done tasks, in localStorage and load them on page load.');
  } else if (deleteOk && afterReload[second]) {
    errors.push('A deleted task came back after a page reload. Save the task list after a delete.');
  } else if (deleteOk) {
    checks.push('Todo tasks survive a page reload');
  }
}

/** Clicks through the built app the way a user would, and fails on real breakage. */
async function exerciseApp(
  page: any,
  ub: any,
  spec: ProjectSpec,
  checks: string[],
  errors: string[]
): Promise<void> {
  const kind = projectKind(spec.archetype);
  const errorCountBefore = ub.logEntries.filter((entry: any) => entry.type === 'error').length;
  let dialogs = 0;
  page.on('dialog', (dialog: any) => {
    dialogs += 1;
    void dialog.dismiss().catch(() => {});
  });

  if (kind === 'game') {
    const canvas = page.locator('canvas').first();
    const before = await canvas.screenshot({ timeout: 4000 }).catch(() => null);
    const start = page.locator('button', { hasText: /start|play/i }).first();
    if (await start.count().catch(() => 0)) {
      await start.click({ timeout: 3000 }).catch(() => {});
      checks.push('The game start button responds');
    } else {
      errors.push('The game has no Start or Play button.');
    }
    await page.waitForTimeout(350);
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'Space', 'KeyW']) {
      await page.keyboard.press(key).catch(() => {});
      await page.waitForTimeout(80);
    }
    await page.waitForTimeout(600);
    const after = await canvas.screenshot({ timeout: 4000 }).catch(() => null);
    if (before && after) {
      if (Buffer.compare(before, after) === 0) errors.push('The game canvas did not change after Start and key presses.');
      else checks.push('The game responds to Start and keyboard input');
    }
    const pause = page.locator('button', { hasText: /pause/i }).first();
    if (await pause.count().catch(() => 0)) {
      await pause.click({ timeout: 2500 }).catch(() => {});
      checks.push('The game has a working pause button');
    } else {
      errors.push('The game has no pause button.');
    }
    await page.setViewportSize({ width: 390, height: 844 }).catch(() => {});
    await page.waitForTimeout(200);
    const touchButtons = await page
      .locator('button, [role="button"], .touch-control, .dpad, [data-touch]')
      .count()
      .catch(() => 0);
    if (touchButtons > 0) checks.push('Phone view shows touch controls');
    else errors.push('Phone view has no touch controls for the game.');
    await page.setViewportSize({ width: 1280, height: 800 }).catch(() => {});
  } else {
    const buttons = page.locator('button:visible');
    const total = Math.min(await buttons.count().catch(() => 0), 8);
    let clicked = 0;
    for (let i = 0; i < total; i++) {
      const button = buttons.nth(i);
      const text = String((await button.innerText().catch(() => '')) || '').toLowerCase();
      if (/delete|remove|sign out|log out|logout|reset|pay|buy|purchase|checkout|unsubscribe/.test(text)) continue;
      const type = await button.getAttribute('type').catch(() => null);
      if (type === 'submit') continue;
      try {
        await button.click({ timeout: 2500 });
        clicked += 1;
        await page.waitForTimeout(160);
      } catch {
        // A button may close a menu or navigate. That is not a failure.
      }
    }
    if (clicked > 0) checks.push(`Clicked ${clicked} buttons with no crash`);

    const isTodo = spec.archetype === 'todo' || /\b(todo|to-do|task list)\b/i.test(`${spec.name} ${spec.prompt}`);
    const form = page.locator('form:visible').first();
    if (!isTodo && (await form.count().catch(() => 0))) {
      const submitCount = await form
        .locator('button[type="submit"]:visible, input[type="submit"]:visible, button:not([type]):visible')
        .count()
        .catch(() => 0);
      if (submitCount === 0) {
        errors.push('The form has no submit button, so a user cannot send it. Add a button with type="submit" inside the form.');
      }
      await form
        .locator('input:visible, select:visible, textarea:visible')
        .evaluateAll((elements: any[]) => {
          for (const element of elements) {
            if (element.disabled || element.readOnly) continue;
            const tag = String(element.tagName || '').toLowerCase();
            const type = String(element.type || '').toLowerCase();
            if (tag === 'select') {
              const option = [...element.options].find((item) => item.value);
              if (option) element.value = option.value;
            } else if (type === 'checkbox' || type === 'radio') {
              if (element.required) element.checked = true;
            } else if (!element.value) {
              if (type === 'email') element.value = 'test@example.com';
              else if (type === 'number') element.value = '2';
              else if (type === 'tel') element.value = '5551234567';
              else if (type === 'date') element.value = '2026-12-30';
              else if (type === 'time') element.value = '12:00';
              else if (type === 'url') element.value = 'https://example.com';
              else element.value = 'Lurk test';
            }
            element.dispatchEvent(new Event('input', { bubbles: true }));
            element.dispatchEvent(new Event('change', { bubbles: true }));
          }
        })
        .catch(() => {});
      const beforeSubmit = new URL(page.url());
      const textBefore = String((await page.locator('body').innerText().catch(() => '')) || '');
      const dialogsBefore = dialogs;
      await form.evaluate((element: HTMLFormElement) => element.requestSubmit()).catch(() => {});
      await page.waitForTimeout(700);
      const afterSubmit = new URL(page.url());
      const textAfter = String((await page.locator('body').innerText().catch(() => '')) || '');
      if (afterSubmit.pathname !== beforeSubmit.pathname || afterSubmit.search !== beforeSubmit.search) {
        errors.push('Submitting the form navigated away from the app. Handle the submit event in app.js with event.preventDefault() and show a success message.');
      } else if (dialogs > dialogsBefore) {
        errors.push('Submitting the form opened an alert box instead of showing a success message in the page. Show the success message in an element on the page.');
      } else if (textAfter.trim() === textBefore.trim()) {
        errors.push('Submitting the form did not show a success message in the page.');
      } else {
        checks.push('The main form accepted a test entry and showed a success message');
      }
    }
    if (isTodo) {
      await exerciseTodoApp(page, checks, errors);
    }
    const bodyText = String((await page.locator('body').innerText().catch(() => '')) || '').trim();
    if (bodyText.length < 15) errors.push('The app went blank after clicking its controls.');
  }

  const newErrors = ub.logEntries.filter((entry: any) => entry.type === 'error').slice(errorCountBefore);
  const seenAfter = new Set<string>();
  for (const entry of newErrors.slice(0, 5)) {
    const line = formatLogError(entry);
    if (seenAfter.has(line)) continue;
    seenAfter.add(line);
    errors.push(`Console error after interaction: ${line}`);
  }
  if (!newErrors.length) checks.push('No console errors after clicking through the app');
}

async function runBrowserTest(_uid: string, previewUrl: string, spec: ProjectSpec): Promise<TestOutcome> {
  const checks: string[] = [];
  const errors: string[] = [];
  let mobileOverflow = 0;
  try {
    await browserService.withIsolatedPage(async (page, ub) => {
      ub.clearLogs();
      await page.setViewportSize({ width: 1280, height: 800 }).catch(() => {});
      await page.goto(previewUrl, { waitUntil: 'load', timeout: 25000 });
      await page.waitForTimeout(450);
      const title = await page.title();
      const bodyText = ((await page.locator('body').innerText().catch(() => '')) || '').trim();
      if (!title) errors.push('The page has no title.');
      if (bodyText.length < 20) errors.push('The page rendered with almost no visible text.');
      checks.push('Page loaded with visible content');
      const styleInfo = await page
        .evaluate(() => {
          const sheets = [...document.styleSheets];
          let rules = 0;
          for (const sheet of sheets) {
            try {
              rules += sheet.cssRules ? sheet.cssRules.length : 0;
            } catch {
              // A cross-origin sheet still counts as a loaded stylesheet.
              rules += 1;
            }
          }
          const links = document.querySelectorAll('link[rel="stylesheet"]').length;
          const brokenImages = [...document.images]
            .filter((img) => !(img.complete && img.naturalWidth > 0))
            .map((img) => img.getAttribute('src') || '');
          return { links, sheets: sheets.length, rules, brokenImages };
        })
        .catch(() => null);
      if (styleInfo) {
        if (styleInfo.links > 0 && (styleInfo.sheets === 0 || styleInfo.rules === 0)) {
          errors.push('The page loaded without its stylesheet, so the preview is unstyled.');
        } else if (styleInfo.links > 0) {
          checks.push('Stylesheet loaded and applied');
        }
        if (styleInfo.brokenImages.length) {
          errors.push(`Broken image on the page: ${styleInfo.brokenImages[0].slice(0, 80)}`);
        }
      }
      const controls = await page.locator('button, input, textarea, select, a, canvas').count().catch(() => 0);
      if (controls > 0) {
        checks.push(`Page has ${controls} interactive controls`);
      } else {
        checks.push('Page has no interactive controls');
      }
      if (projectKind(spec.archetype) === 'game') {
        const canvasCount = await page.locator('canvas').count().catch(() => 0);
        if (canvasCount > 0) checks.push('Game canvas is present');
        else errors.push('The game preview has no canvas playfield.');
      }
      await exerciseApp(page, ub, spec, checks, errors);
      await page.waitForTimeout(220);
      const consoleErrors = ub.logEntries.filter((l) => l.type === 'error');
      if (consoleErrors.length) {
        const seenConsole = new Set<string>();
        for (const entry of consoleErrors.slice(0, 6)) {
          const line = formatLogError(entry);
          if (seenConsole.has(line)) continue;
          seenConsole.add(line);
          errors.push(`Console error: ${line}`);
        }
      } else checks.push('No console errors');
      const localOrigin = new URL(previewUrl).origin;
      const assetFailures = ub.networkEntries.filter((n) => {
        if (!n.status || n.status < 400 || !n.url) return false;
        try {
          return new URL(n.url).origin === localOrigin || n.url.startsWith('http://127.0.0.1') || n.url.startsWith('http://localhost');
        } catch {
          return false;
        }
      });
      if (assetFailures.length) {
        for (const failure of assetFailures.slice(0, 4)) {
          errors.push(`Failed request: ${failure.url} (${failure.status})`);
        }
      } else checks.push('No failed app requests');
      await page.setViewportSize({ width: 390, height: 844 }).catch(() => {});
      await page.waitForTimeout(280);
      mobileOverflow = await page
        .evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth))
        .catch(() => 0);
      if (mobileOverflow > 4) errors.push(`Phone layout overflows horizontally by ${mobileOverflow}px.`);
      else checks.push('Phone layout has no horizontal overflow');
      await page.setViewportSize({ width: 1280, height: 800 }).catch(() => {});
      await page.waitForTimeout(120);
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ran: false, passed: false, checks, errors: [`Browser test could not run: ${message}`], mobileOverflow, viaBrowser: false };
  }
  return { ran: true, passed: errors.length === 0, checks, errors, mobileOverflow, viaBrowser: true };
}

async function runHttpTest(previewUrl: string, files: ProjectFile[]): Promise<{ checks: string[]; errors: string[] }> {
  const checks: string[] = [];
  const errors: string[] = [];
  try {
    const page = await fetch(previewUrl, { signal: AbortSignal.timeout(15000) });
    if (!page.ok) {
      errors.push(`The app did not load (HTTP ${page.status}).`);
    } else {
      const html = await page.text();
      if (!/<html[\s>]/i.test(html) || html.length < 200) errors.push('The app page came back empty.');
      else checks.push('The app page loads from the server');
    }
    for (const file of files.filter((item) => item.path !== 'README.md')) {
      const assetUrl = new URL(`./${file.path}`, previewUrl).toString();
      const asset = await fetch(assetUrl, { signal: AbortSignal.timeout(15000) });
      if (!asset.ok) errors.push(`Missing app file: ${file.path} (HTTP ${asset.status}).`);
    }
    if (!errors.length) checks.push('Every app file loads with HTTP 200');
  } catch (error) {
    errors.push(`Could not load the app: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { checks, errors };
}

function fileList(files: ProjectFile[]): string {
  return files.map((file) => file.path).join(', ');
}

function emitFiles(emit: AgentEmit, files: ProjectFile[]): void {
  for (const file of files) {
    emit({
      type: 'file',
      file: { path: file.path, language: file.language, lines: file.content.split('\n').length, content: file.content },
    });
  }
}

async function repairFromBrowserErrors(options: {
  files: ProjectFile[];
  spec: ProjectSpec;
  errors: string[];
  extra?: string;
  model?: string;
  signal?: AbortSignal;
  smithCallbacks?: SmithFileCallbacks;
}): Promise<{ files: ProjectFile[]; validation: { ok: boolean; errors: string[]; fileErrors: Record<string, string[]> } }> {
  const onlyStyle = options.errors.length > 0 && options.errors.every((error) => /overflow|layout|phone|stylesheet|css|style/i.test(error));
  const needsHtml = options.errors.some((error) => /\bform\b|index\.html|broken image|href=/i.test(error));
  const filesToFix = onlyStyle ? 'styles.css' : needsHtml ? 'app.js and index.html' : 'app.js';
  const report = [
    `The live preview failed. Fix only ${filesToFix} and keep the project complete. Keep the code short and write each block once.`,
    options.extra || '',
    ...options.errors.map((error) => `- ${error}`),
  ]
    .filter(Boolean)
    .join('\n');
  return editProjectFilesWithSmith(options.files, report, options.spec, { model: options.model, signal: options.signal, ...(options.smithCallbacks || {}) });
}

function assistantMessage(content: string, steps: AgentStep[], spec: ProjectSpec, files: ProjectFile[]): ChatMessage {
  return {
    id: newId('msg'),
    role: 'assistant',
    content,
    timestamp: Date.now(),
    steps: steps.map((s) => ({ ...s })),
    preview: { name: spec.name, archetype: spec.archetype, files: files.length },
  };
}

function errorText(error: unknown): string {
  if (error instanceof DOMException && error.name === 'AbortError') return 'Stopped.';
  if (error instanceof SmithBuildError) return error.message;
  const message = error instanceof Error ? error.message : String(error);
  if (/waking|502|503/i.test(message)) return 'Lurk is busy right now. Your message is saved. Please send it again in a moment.';
  return sanitizePublicText(`Lurk could not finish: ${message}`);
}

export interface BuildOptions {
  uid: string;
  prompt: string;
  projectId?: string;
  model?: string;
  signal?: AbortSignal;
  emit: AgentEmit;
  /** Guest build: keep the preview in memory only and never save a project. */
  anonymous?: boolean;
}

export async function runBuildAgent(options: BuildOptions): Promise<LurkProject> {
  const { uid, prompt, emit, signal } = options;
  const anonymous = Boolean(options.anonymous);
  const model = undefined;
  const projectId = options.projectId || `prj_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const existingBuild = anonymous ? null : loadProject(uid, projectId);
  const storeProject = (target: LurkProject): void => {
    if (anonymous) saveEphemeralProject(uid, target);
    else saveProject(uid, target);
  };
  if (existingBuild) captureProjectVersion(uid, existingBuild, 'Before AI build');
  else if (!anonymous) {
    const stubNow = Date.now();
    saveProject(uid, {
      id: projectId,
      name: prompt.slice(0, 48) || 'New project',
      prompt,
      summary: '',
      archetype: 'landing',
      spec: {
        archetype: 'landing',
        name: prompt.slice(0, 48) || 'New project',
        tagline: '',
        prompt,
        primary: '#7c3aed',
        accent: '#ec4899',
        storageKey: `lurk_${projectId}`,
        features: [],
        seed: [],
        palette: 'violet',
      },
      files: [],
      messages: [{ id: newId('msg'), role: 'user', content: prompt, timestamp: stubNow }],
      createdAt: stubNow,
      updatedAt: stubNow,
      builtWith: 'Lurk',
    });
  }
  // Smith can run on a slow CPU. Give a full build enough time to finish
  // every file and still repair it once.
  const buildDeadline = Date.now() + 50 * 60 * 1000;
  const deadline = buildDeadline;
  const steps: AgentStep[] = [];
  const pushStep = (step: AgentStep) => {
    const idx = steps.findIndex((s) => s.id === step.id);
    if (idx >= 0) steps[idx] = step;
    else steps.push(step);
    emit({ type: 'step', step });
  };
  const updateStep = (step: AgentStep) => pushStep(step);
  const thinkStep = makeStep('think', 'Thinking', 'plan', 'think');
  pushStep(thinkStep);
  await smithNarration({
    emit,
    stepId: 'think',
    context: `The user asked you to build: ${prompt.trim().replace(/\s+/g, ' ').slice(0, 300)}. You are starting now and will plan the app first.`,
    signal,
    deadline,
  });

  const planStep = makeStep('plan', 'Planning the app', 'plan');
  pushStep(planStep);
  let spec: ProjectSpec;
  const modelsUsed = new Set<string>();
  const noteModel = (id: string) => {
    if (modelsUsed.has(id)) return;
    modelsUsed.add(id);
    safeLog(`[build] model used: ${id}`);
    // A dedicated field so the model name stays readable in the job output.
    emit({ type: 'model', model: id, label: modelDisplayName(id) });
  };
  try {
    // If the prompt has a link, read the page first so the build uses real
    // names, the real logo image and the real brand color.
    const research = await researchPrompt(prompt).catch(() => null);
    if (research && (research.title || research.image || research.color)) {
      pushStep({
        id: 'research',
        label: `Researched ${research.url}`,
        status: 'done',
        kind: 'research',
        detail: [research.title, research.color].filter(Boolean).join(' · ') || research.url,
        type: 'success',
      });
    }
    const buildPrompt = research ? `${prompt}\n\n${researchBrief(research)}` : prompt;
    // Smith answers the plan with a sentence and then a JSON spec. Only the
    // sentence is for the user, so the spec never reaches the screen.
    let planSeen = '';
    let planShown = 0;
    const showPlanText = (delta: string) => {
      planSeen += delta;
      const brace = planSeen.indexOf('{');
      const visible = brace === -1 ? planSeen : planSeen.slice(0, brace);
      if (visible.length > planShown) {
        emit({ type: 'token', kind: 'code', stepId: 'plan', text: visible.slice(planShown) });
        planShown = visible.length;
      }
    };
    const planned = await planWithSmith(buildPrompt, {
      model,
      signal,
      deadline,
      onModelUsed: noteModel,
      onDelta: showPlanText,
      onNote: (note) => {
        updateStep({ ...planStep, detail: note });
      },
    });
    spec = planned.spec;
    if (research?.color) {
      spec = {
        ...spec,
        primary: research.color,
        accent: research.accent || spec.accent,
        palette: paletteForColor(research.color),
      };
    }
  } catch (error) {
    updateStep({ ...planStep, status: 'error', label: 'Could not plan the app', detail: errorText(error) });
    throw error;
  }
  updateStep({
    ...thinkStep,
    status: 'done',
    label: 'Thought about the app',
    detail: spec.features.slice(0, 3).join(', '),
  });
  updateStep({
    ...planStep,
    status: 'done',
    label: `Planned ${spec.name}`,
    detail: `${spec.archetype} · ${spec.features.slice(0, 3).join(', ')}`,
    kind: 'check',
  });
  const buildStep = makeStep('build', 'Writing app files', 'file', 'write');
  pushStep(buildStep);
  await smithNarration({
    emit,
    stepId: 'build',
    context: `You planned the project "${spec.name}" (${spec.features.slice(0, 3).join(', ')}). You are about to write the page, the styles, and the app logic.`,
    signal,
    deadline,
  });
  const callbacks: SmithFileCallbacks = {
    model,
    signal,
    deadline,
    onNote: (note) => updateStep({ ...buildStep, detail: note }),
    onModelUsed: noteModel,
    onDelta: (delta, meta) => emit({ type: 'token', kind: 'code', stepId: meta?.stepId || 'build', path: meta?.path, text: delta }),
    onStreamReset: (path, stepId) => {
      const id = stepId || `write:${path}`;
      const repair = id.startsWith('repair:');
      pushStep(makeStep(id, repair ? `Fixing ${path}` : `Writing ${path}`, repair ? 'fix' : 'file', repair ? 'fix' : 'write'));
      emit({ type: 'token', kind: 'code', stepId: id, path, text: '', reset: true });
    },
    onFileStart: async (path) => {
      await smithNarration({
        emit,
        stepId: `write:${path}`,
        path,
        context: `You are writing the ${path} file for the project "${spec.name}".`,
        signal,
        deadline,
      });
      pushStep(makeStep(`write:${path}`, `Writing ${path}`, 'file', 'write'));
    },
    onRepairStart: async (path) => {
      await smithNarration({
        emit,
        stepId: `repair:${path}`,
        path,
        context: `Code checks found problems in ${path} of the project "${spec.name}", so you are fixing that file now.`,
        signal,
        deadline,
      });
      pushStep(makeStep(`repair:${path}`, `Fixing ${path}`, 'fix', 'fix'));
    },
    onRepairDone: (path) => pushStep({ ...makeStep(`repair:${path}`, `Fixed ${path}`, 'fix', 'fix'), status: 'done' }),
    onFile: (path, content) => {
      pushStep({
        id: `write:${path}`,
        label: `Created ${path}`,
        status: 'done',
        kind: 'write',
        detail: `${addedLines(content)} lines`,
        type: 'file',
      });
    },
  };
  let result: Awaited<ReturnType<typeof generateProjectFilesWithSmith>>;
  try {
    result = await generateProjectFilesWithSmith(spec, callbacks);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    // Never save or publish a fallback template. Fail honestly so the user can retry.
    updateStep({ ...buildStep, status: 'error', label: 'Could not write the files', detail: errorText(error) });
    safeLog(`[build] failed: ${errorText(error)}`);
    if (!existingBuild) {
      if (anonymous) deleteEphemeralProject(uid, projectId);
      else deleteProject(uid, projectId);
    }
    throw error;
  }
  safeLog(`[build] models used: ${[...modelsUsed].join(', ') || 'none'}`);
  let files = await attachOgPng(result.files);
  if (files.some((file) => file.path === 'og-image.png')) {
    files = files.map((file) => file.path === 'index.html'
      ? { ...file, content: ensureHtmlBrandTags(file.content.replace(/og-image\.svg/g, 'og-image.png'), spec) }
      : file);
  }
  let validation = result.validation;
  emitFiles(emit, files);
  updateStep({
    ...buildStep,
    status: validation.ok ? 'done' : 'error',
    label: `Wrote ${files.length} project files`,
    detail: validation.ok ? fileList(files) : validation.errors.join(' '),
  });
  if (files.some((file) => /^(favicon\.svg|icon\.svg|og-image\.(svg|png))$/.test(file.path))) {
    pushStep({
      id: 'images',
      label: 'Created app icon and social preview',
      status: 'done',
      kind: 'image',
      detail: 'favicon.svg, icon.svg, og-image',
      type: 'success',
    });
  }
  const checkStep = makeStep('check', 'Checking code', 'test', 'check');
  pushStep(checkStep);
  await smithNarration({
    emit,
    stepId: 'check',
    context: `All files for "${spec.name}" are written. You are about to check the code and test the app in a real browser.`,
    signal,
    deadline,
  });
  updateStep({
    ...checkStep,
    status: validation.ok ? 'done' : 'error',
    label: validation.ok ? 'Code checks passed' : `Code checks found issues, Lurk applied fixes`,
    detail: validation.ok ? 'HTML structure, CSS braces, and JavaScript syntax are valid.' : validation.errors.join(' '),
  });

  const now = Date.now();
  const project: LurkProject = {
    id: projectId,
    name: spec.name,
    prompt,
    summary: spec.tagline,
    archetype: spec.archetype,
    spec,
    files,
    messages: [{ id: newId('msg'), role: 'user', content: prompt, timestamp: now }],
    createdAt: now,
    updatedAt: now,
    builtWith: 'Lurk',
  };
  ensurePreviewToken(uid, project);
  storeProject(project);
  emit({ type: 'preview', path: previewPath(project, uid) });

  const testStep = makeStep('browser', 'Checking the app in the browser', 'browser', 'browser');
  pushStep(testStep);
  updateStep({ ...testStep, detail: 'Opening desktop view and checking console…' });

  let token = ensurePreviewToken(uid, project);
  let test = await runBrowserTest(uid, internalPreviewUrl(token), spec);
  if (!test.ran) {
    const httpTest = await runHttpTest(internalPreviewUrl(token), files);
    test = { ran: true, passed: httpTest.errors.length === 0, checks: httpTest.checks, errors: httpTest.errors, viaBrowser: false };
  }
  let repairCount = 0;

  if (test.ran && !test.passed) {
    const fixStep = makeStep('fix', 'Fixing issues', 'fix', 'fix');
    pushStep(fixStep);
    await smithNarration({
      emit,
      stepId: 'fix',
      context: `The browser check of "${spec.name}" found problems: ${test.errors.slice(0, 2).join(' ').slice(0, 240)}. You are fixing them now.`,
      signal,
      deadline,
    });
    const repairCallbacks: SmithFileCallbacks = {
      model,
      signal,
      deadline,
      onNote: (note) => updateStep({ ...fixStep, detail: note }),
      onModelUsed: noteModel,
      onDelta: (delta, meta) => emit({ type: 'token', kind: 'code', stepId: meta?.stepId || 'fix', path: meta?.path, text: delta }),
      onStreamReset: (path, stepId) => {
        const id = stepId || 'fix';
        const editing = id.startsWith('edit:');
        if (id !== 'fix') pushStep(makeStep(id, editing ? `Updating ${path}` : `Fixing ${path}`, editing ? 'file' : 'fix', editing ? 'edit' : 'fix'));
        emit({ type: 'token', kind: 'code', stepId: id, path, text: '', reset: true });
      },
      onRepairStart: (path) => {
        pushStep(makeStep(`repair:${path}`, `Fixing ${path}`, 'fix', 'fix'));
      },
      onRepairDone: (path) => pushStep({ ...makeStep(`repair:${path}`, `Fixed ${path}`, 'fix', 'fix'), status: 'done' }),
      onFile: (path, content) => pushStep({ id: `fix:${path}`, label: `Fixed ${path}`, status: 'done', kind: 'fix', detail: `${addedLines(content)} lines now`, type: 'fix' }),
    };
    for (let attempt = 1; attempt <= 2 && !test.passed; attempt++) {
      repairCount = attempt;
      updateStep({ ...fixStep, detail: test.errors.join(' ') });
      try {
        const repaired = await repairFromBrowserErrors({ files, spec, errors: test.errors, model, signal, smithCallbacks: repairCallbacks });
        if (repaired.files.some((f) => f.content.trim())) {
          const hardened = hardenProjectFiles(repaired.files, spec);
          files = hardened.files;
          validation = hardened.validation;
          project.files = files;
          project.updatedAt = Date.now();
          ensurePreviewToken(uid, project);
          storeProject(project);
          emitFiles(emit, files);
          emit({ type: 'preview', path: previewPath(project, uid) });
          token = ensurePreviewToken(uid, project);
          test = await runBrowserTest(uid, internalPreviewUrl(token), spec);
        }
      } catch (error) {
        updateStep({ ...fixStep, status: 'error', label: 'Could not repair the app', detail: errorText(error) });
        break;
      }
    }
    updateStep({
      ...fixStep,
      status: test.passed ? 'done' : 'error',
      label: test.passed ? 'Fixed issues and re-tested' : 'Still needs attention',
      detail: test.passed ? 'The preview errors were repaired and the next browser pass succeeded.' : test.errors.join(' '),
    });
  }

  updateStep({
    ...testStep,
    status: !test.ran || test.passed ? 'done' : 'error',
    label: test.passed ? (test.viaBrowser ? 'Browser tests passed on desktop & phone' : 'Server checks passed, the app loads') : test.ran ? 'App check found issues' : 'App check skipped',
    detail: test.ran ? test.checks.join(' · ') : test.errors.join(' '),
  });

  const ready = validation.ok && (test.ran ? test.passed : false);
  if (!ready) {
    // Never save or publish an app that still fails its checks. Fail honestly.
    const problems = [...validation.errors, ...test.errors].slice(0, 4).join(' ');
    pushStep({
      ...makeStep('done', 'Build did not finish', 'error', 'done'),
      status: 'error',
      detail: problems,
    });
    safeLog(`[build] failed checks: ${problems}`);
    if (existingBuild) saveProject(uid, existingBuild);
    else if (anonymous) deleteEphemeralProject(uid, projectId);
    else deleteProject(uid, projectId);
    throw new SmithBuildError(`The build could not finish cleanly: ${problems} No project was saved. Please try again.`);
  }
  pushStep({
    ...makeStep('done', 'Project is ready', 'success', 'done'),
    status: 'done',
    detail: 'Preview, files, and code are ready.',
  });

  project.files = files;
  project.updatedAt = Date.now();
  const reply = await smithNarration({
    emit,
    stepId: 'done',
    context: `You finished building "${spec.name}" with files ${fileList(files)} and every check passed. Tell the user the app is ready to try in the Preview tab and they can ask for changes here.`,
    signal,
    deadline,
  });
  project.messages.push(assistantMessage(reply, steps, spec, files));
  ensurePreviewToken(uid, project);
  storeProject(project);
  emit({ type: 'result', project, reply });
  return project;
}

export async function runIterateAgent(options: {
  uid: string;
  projectId: string;
  message: string;
  model?: string;
  signal?: AbortSignal;
  emit: AgentEmit;
}): Promise<LurkProject> {
  const { uid, projectId, message, emit, signal } = options;
  const model = undefined;
  const existing = loadProject(uid, projectId);
  if (!existing) throw new Error('Project not found.');
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  captureProjectVersion(uid, existing, snapshotLabelForIterate(message));
  // Smith can run on a slow CPU. Give a full build enough time to finish
  // every file and still repair it once.
  const buildDeadline = Date.now() + 50 * 60 * 1000;
  const deadline = buildDeadline;
  const steps: AgentStep[] = [];
  const pushStep = (step: AgentStep) => {
    const idx = steps.findIndex((s) => s.id === step.id);
    if (idx >= 0) steps[idx] = step;
    else steps.push(step);
    emit({ type: 'step', step });
  };
  const updateStep = (step: AgentStep) => pushStep(step);

  const thinkStep = makeStep('think', 'Thinking', 'plan', 'think');
  pushStep(thinkStep);
  await smithNarration({
    emit,
    stepId: 'think',
    context: `The user asked you to change the existing project "${existing.name}": ${message.trim().replace(/\s+/g, ' ').slice(0, 220)}. You will read the project and apply the change.`,
    signal,
    deadline,
  });

  const planStep = makeStep('plan', 'Understanding your change', 'plan', 'read');
  pushStep(planStep);
  pushStep({
    id: 'read-files',
    label: `Read ${existing.files.length} files`,
    status: 'done',
    kind: 'read',
    type: 'plan',
    detail: existing.files.map((file) => file.path).slice(0, 6).join(', '),
  });
  emit({ type: 'files-read', files: existing.files.map((file) => file.path) });

  const buildStep = makeStep('build', 'Updating project files', 'file', 'edit');
  pushStep(buildStep);
  const edited = new Set<string>();
  const modelsUsed = new Set<string>();
  const noteModel = (id: string) => {
    if (modelsUsed.has(id)) return;
    modelsUsed.add(id);
    safeLog(`[iterate] model used: ${id}`);
    emit({ type: 'model', model: id, label: modelDisplayName(id) });
  };
  let result: Awaited<ReturnType<typeof editProjectFilesWithSmith>>;
  try {
    result = await editProjectFilesWithSmith(existing.files, message, existing.spec, {
      model,
      signal,
      deadline,
      onModelUsed: noteModel,
      onNote: (note) => {
        updateStep({ ...buildStep, detail: note });
      },
      onDelta: (delta, meta) => emit({ type: 'token', kind: 'code', stepId: meta?.stepId || 'build', path: meta?.path, text: delta }),
      onStreamReset: (path, stepId) => {
        const id = stepId || `edit:${path}`;
        const fixing = id.startsWith('repair:');
        pushStep(makeStep(id, fixing ? `Fixing ${path}` : `Editing ${path}`, fixing ? 'fix' : 'file', fixing ? 'fix' : 'edit'));
        emit({ type: 'token', kind: 'code', stepId: id, path, text: '', reset: true });
      },
      onFileStart: async (path) => {
        await smithNarration({
          emit,
          stepId: `edit:${path}`,
          path,
          context: `You are updating the ${path} file of "${existing.name}" for this request: ${message.trim().slice(0, 180)}.`,
          signal,
          deadline,
        });
        pushStep(makeStep(`edit:${path}`, `Editing ${path}`, 'file', 'edit'));
      },
      onRepairStart: async (path) => {
        await smithNarration({
          emit,
          stepId: `repair:${path}`,
          path,
          context: `Code checks found problems in ${path} of "${existing.name}", so you are fixing that file now.`,
          signal,
          deadline,
        });
        pushStep(makeStep(`repair:${path}`, `Fixing ${path}`, 'fix', 'fix'));
      },
      onRepairDone: (path) => pushStep({ ...makeStep(`repair:${path}`, `Fixed ${path}`, 'fix', 'fix'), status: 'done' }),
      onFile: (path, content) => {
        edited.add(path);
        pushStep({ id: `edit:${path}`, label: `Edited ${path}`, status: 'done', kind: 'edit', type: 'file', detail: `${addedLines(content)} lines now` });
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    // Keep the saved project as it was and report the failure. No template.
    updateStep({ ...buildStep, status: 'error', label: 'Could not update the files', detail: errorText(error) });
    safeLog(`[iterate] failed: ${errorText(error)}`);
    throw error;
  }
  safeLog(`[iterate] models used: ${[...modelsUsed].join(', ') || 'none'}`);
  updateStep({ ...thinkStep, status: 'done', label: 'Thought about your change' });
  let files = await attachOgPng(result.files);
  if (files.some((file) => file.path === 'og-image.png')) {
    files = files.map((file) => file.path === 'index.html'
      ? { ...file, content: ensureHtmlBrandTags(file.content.replace(/og-image\.svg/g, 'og-image.png'), existing.spec) }
      : file);
  }
  let validation = result.validation;
  pushStep({
    ...planStep,
    status: 'done',
    label: 'Change planned',
    detail: 'Applied your change to the project files.',
  });
  emitFiles(emit, files);
  await smithNarration({
    emit,
    stepId: 'check',
    context: `The change to "${existing.name}" is written. You are about to check the code and open the app in a browser.`,
    signal,
    deadline,
  });
  updateStep({
    ...buildStep,
    status: validation.ok ? 'done' : 'error',
    label: `Edited ${edited.size || files.length} ${(edited.size || files.length) === 1 ? 'file' : 'files'}`,
    detail: validation.ok ? files.map((f) => f.path).join(' · ') : validation.errors.join(' '),
  });

  const testStep = makeStep('browser', 'Checking the app in the browser', 'browser', 'browser');
  pushStep(testStep);
  const updated: LurkProject = {
    ...existing,
    files,
    updatedAt: Date.now(),
  };
  ensurePreviewToken(uid, updated);
  saveProject(uid, updated);
  emit({ type: 'preview', path: previewPath(updated, uid) });
  const previewUrl = internalPreviewUrl(ensurePreviewToken(uid, updated));
  let test = await runBrowserTest(uid, previewUrl, existing.spec);
  if (!test.ran) {
    const httpTest = await runHttpTest(previewUrl, files);
    test = { ran: true, passed: httpTest.errors.length === 0, checks: httpTest.checks, errors: httpTest.errors, viaBrowser: false };
  }
  let repairCount = 0;
  if (test.ran && !test.passed) {
    const fixStep = makeStep('fix', 'Fixing issues', 'fix', 'fix');
    pushStep(fixStep);
    await smithNarration({
      emit,
      stepId: 'fix',
      context: `The browser check of "${existing.name}" found problems: ${test.errors.slice(0, 2).join(' ').slice(0, 240)}. You are fixing them now.`,
      signal,
      deadline,
    });
    const repairCallbacks: SmithFileCallbacks = {
      model,
      signal,
      deadline,
      onNote: (note) => updateStep({ ...fixStep, detail: note }),
      onModelUsed: noteModel,
      onDelta: (delta, meta) => emit({ type: 'token', kind: 'code', stepId: meta?.stepId || 'fix', path: meta?.path, text: delta }),
      onStreamReset: (path, stepId) => {
        const id = stepId || 'fix';
        const editing = id.startsWith('edit:');
        if (id !== 'fix') pushStep(makeStep(id, editing ? `Updating ${path}` : `Fixing ${path}`, editing ? 'file' : 'fix', editing ? 'edit' : 'fix'));
        emit({ type: 'token', kind: 'code', stepId: id, path, text: '', reset: true });
      },
      onRepairStart: (path) => {
        pushStep(makeStep(`repair:${path}`, `Fixing ${path}`, 'fix', 'fix'));
      },
      onRepairDone: (path) => pushStep({ ...makeStep(`repair:${path}`, `Fixed ${path}`, 'fix', 'fix'), status: 'done' }),
      onFile: (path, content) => pushStep({ id: `fix:${path}`, label: `Fixed ${path}`, status: 'done', kind: 'fix', detail: `${addedLines(content)} lines now`, type: 'fix' }),
    };
    for (let attempt = 1; attempt <= 2 && !test.passed; attempt++) {
      repairCount = attempt;
      updateStep({ ...fixStep, detail: test.errors.join(' ') });
      try {
        const repaired = await repairFromBrowserErrors({
          files,
          spec: existing.spec,
          errors: test.errors,
          extra: `Original change request: ${message}`,
          model,
          signal,
          smithCallbacks: repairCallbacks,
        });
        if (repaired.files.some((f) => f.content.trim())) {
          const hardened = hardenProjectFiles(repaired.files, existing.spec);
          files = hardened.files;
          validation = hardened.validation;
          updated.files = files;
          updated.updatedAt = Date.now();
          ensurePreviewToken(uid, updated);
          saveProject(uid, updated);
          emitFiles(emit, files);
          emit({ type: 'preview', path: previewPath(updated, uid) });
          test = await runBrowserTest(uid, internalPreviewUrl(ensurePreviewToken(uid, updated)), existing.spec);
        }
      } catch (error) {
        updateStep({ ...fixStep, status: 'error', label: 'Could not repair the app', detail: errorText(error) });
        break;
      }
    }
    updateStep({
      ...fixStep,
      status: test.passed ? 'done' : 'error',
      label: test.passed ? 'Fixed issues and re-tested' : 'Still needs attention',
      detail: test.passed ? 'The preview errors were repaired and the next browser pass succeeded.' : test.errors.join(' '),
    });
  }
  updateStep({
    ...testStep,
    status: !test.ran || test.passed ? 'done' : 'error',
    label: test.passed ? (test.viaBrowser ? 'Browser tests passed on desktop & phone' : 'Server checks passed, the app loads') : test.ran ? 'App check found issues' : 'App check skipped',
    detail: test.ran ? test.checks.join(' · ') : test.errors.join(' '),
  });
  const ready = validation.ok && (test.ran ? test.passed : false);
  updateStep({
    ...makeStep('done', ready ? 'Update is ready' : 'Update saved', ready ? 'success' : 'error', 'done'),
    status: ready ? 'done' : 'error',
    detail: ready ? 'Preview, files, and code are ready.' : [...validation.errors, ...test.errors].slice(0, 4).join(' '),
  });

  updated.files = files;
  updated.updatedAt = Date.now();
  const reply = await smithNarration({
    emit,
    stepId: 'done',
    context: `You finished updating "${existing.name}" for the request: ${message.trim().slice(0, 160)}. ${test.passed ? 'The browser test passed.' : test.ran ? `The browser check found: ${test.errors.slice(0, 2).join(' ').slice(0, 160)}` : 'The browser check could not run.'} Tell the user the change is ready to see in the Preview tab.`,
    signal,
    deadline,
  });
  updated.messages.push(
    { id: newId('msg'), role: 'user', content: message, timestamp: Date.now() },
    assistantMessage(reply, steps, existing.spec, files)
  );
  saveProject(uid, updated);
  emit({ type: 'result', project: updated, reply });
  return updated;
}

export async function runChatAgent(options: {
  uid: string;
  message: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  projectId?: string;
  model?: string;
  signal?: AbortSignal;
  emit: AgentEmit;
}): Promise<void> {
  const { uid, message, emit, signal } = options;
  const project = options.projectId ? loadProject(uid, options.projectId) : null;
  let contextNote = '';
  if (project) {
    contextNote = `\nThe user is working on "${project.name}". Files: ${project.files.map((f) => f.path).join(', ')}.`;
  }
  const history = (options.history || []).slice(-6).map((m) => ({
    role: m.role,
    content: String(m.content || '').slice(0, 700),
  }));
  emit({ type: 'progress', phase: 'thinking' });
  let text = '';
  const chatMessages = [
    {
      role: 'system' as const,
      content: `You are Lurk, a friendly app builder. Be warm, clear, and brief. Give direct, practical answers. Never say you cannot help. Never mention model or provider names. If the user wants to build or change an app, tell them to describe the change and Lurk will edit the project and test it.${contextNote}`,
    },
    ...history,
    { role: 'user' as const, content: message.slice(0, 1200) },
  ];
  try {
    const chain = routeModels('chat');
    let lastError: unknown;
    let answered = false;
    for (const id of chain.slice(0, 4)) {
      try {
        const result = await callGnxSmith(chatMessages, {
          model: id,
          maxTokens: 260,
          temperature: 0.35,
          timeoutMs: 45_000,
          attempts: 2,
          stream: true,
          signal,
          onDelta: (delta) => {
            text += delta;
            emit({ type: 'delta', text: delta });
          },
        });
        text = removeLeadingRefusal(result.text || text);
        markModelSuccess(id);
        answered = true;
        break;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
        lastError = error;
        markModelFailure(id);
        text = '';
      }
    }
    if (!answered) throw lastError instanceof Error ? lastError : new Error('Lurk could not answer right now.');
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    const fallback = project
      ? `Lurk is busy right now. Your project **${project.name}** is saved and ready. Tell me what to change, or open the Browser tab while it comes back.`
      : 'Lurk is busy right now. Please send your message again in a moment.';
    text = fallback;
    emit({ type: 'delta', text });
  }
  if (/^(?:i\s*(?:can(?:'|’)?t|cannot|can\s+not)\b)/i.test(text)) {
    text = removeLeadingRefusal(text) || 'Here is what we can do next: describe the result you want and Lurk will build it.';
    emit({ type: 'replace', text });
  }
  emit({ type: 'done', text });
}
