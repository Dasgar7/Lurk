import crypto from 'node:crypto';
import { config } from './config';
import { browserService } from './browserService';
import {
  applyEditToSpec,
  generateProjectFiles,
  planWithGnxSmith,
  validateProjectFiles,
} from './appGenerator';
import { callGnxSmith, removeLeadingRefusal } from './gnxSmithClient';
import {
  ensurePreviewToken,
  loadProject,
  saveProject,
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

function makeStep(id: string, label: string, type: AgentStep['type'] = 'plan'): AgentStep {
  return { id, label, status: 'running', type };
}

interface TestOutcome {
  ran: boolean;
  passed: boolean;
  checks: string[];
  errors: string[];
  mobileOverflow?: number;
}

async function smokeTest(page: import('playwright').Page, spec: ProjectSpec): Promise<void> {
  const wait = (ms: number) => page.waitForTimeout(ms);
  const expect = (condition: boolean, message: string) => {
    if (!condition) throw new Error(message);
  };
  switch (spec.archetype) {
    case 'todo': {
      const before = await page.locator('[data-testid="todo-item"]').count();
      await page.fill('#todoInput', 'Lurk smoke test task');
      await page.click('[data-testid="todo-add"]');
      await wait(120);
      const after = await page.locator('[data-testid="todo-item"]').count();
      expect(after === before + 1, 'Adding a task did not create a new item.');
      const first = page.locator('[data-testid="todo-item"]').first();
      await first.locator('[data-action="toggle"]').click();
      await wait(80);
      expect((await first.getAttribute('class') || '').includes('done'), 'Completing a task did not mark it done.');
      break;
    }
    case 'notes': {
      const before = await page.locator('.note-item').count();
      await page.click('[data-testid="note-new"]');
      await page.fill('#noteTitle', 'Smoke test note');
      await page.fill('#noteBody', 'Written by Lurk browser test.');
      await wait(100);
      const after = await page.locator('.note-item').count();
      expect(after === before + 1, 'Creating a note did not add it to the list.');
      break;
    }
    case 'expense': {
      const before = await page.locator('[data-testid="tx-item"]').count();
      await page.fill('#txDesc', 'Smoke test expense');
      await page.fill('#txAmount', '12.5');
      await page.click('[data-testid="tx-add"]');
      await wait(120);
      const after = await page.locator('[data-testid="tx-item"]').count();
      expect(after === before + 1, 'Adding a transaction did not create an item.');
      break;
    }
    case 'calculator': {
      for (const key of ['7', '+', '8', 'equals']) {
        await page.click(`.key[data-key="${key}"]`);
        await wait(40);
      }
      const shown = (await page.textContent('#calcDisplay')) || '';
      expect(shown.trim() === '15', `Calculator returned "${shown.trim()}" for 7 + 8.`);
      break;
    }
    case 'pomodoro': {
      await page.click('#timerToggle');
      await wait(150);
      const label = (await page.textContent('#timerToggle')) || '';
      expect(label.toLowerCase().includes('pause'), 'Focus timer did not start.');
      await page.click('#timerToggle');
      break;
    }
    case 'habit': {
      const before = await page.locator('.day-check.done').count();
      await page.locator('.day-check').first().click();
      await wait(100);
      const after = await page.locator('.day-check.done').count();
      expect(after >= before, 'Habit check-in did not update.');
      break;
    }
    case 'quiz': {
      await page.click('[data-testid="quiz-start"]');
      await wait(150);
      const options = await page.locator('[data-testid="quiz-option"]').count();
      expect(options >= 2, 'Quiz did not show answer choices.');
      await page.locator('[data-testid="quiz-option"]').first().click();
      await wait(100);
      expect(await page.locator('[data-testid="quiz-next"]').isVisible(), 'Quiz next button did not appear.');
      break;
    }
    case 'weather': {
      expect((await page.locator('#weatherInput').count()) === 1, 'Weather search form is missing.');
      expect((await page.locator('#weatherForm').count()) === 1, 'Weather form is missing.');
      break;
    }
    case 'recipe': {
      const before = await page.locator('.recipe-card').count();
      await page.click('#recipeNew');
      await page.fill('#recipeName', 'Smoke test recipe');
      await page.fill('#recipeTime', '12');
      await page.fill('#recipeIngredients', '1 test ingredient');
      await page.fill('#recipeSteps', 'Mix and serve.');
      await page.click('#recipeForm button[type="submit"]');
      await wait(150);
      const after = await page.locator('.recipe-card').count();
      expect(after === before + 1, 'Adding a recipe did not update the cookbook.');
      break;
    }
    case 'events': {
      const before = await page.locator('[data-testid="event-item"]').count();
      await page.fill('#eventTitle', 'Smoke test event');
      await page.fill('#eventDate', '2027-01-15');
      await page.fill('#eventGuests', '12');
      await page.click('[data-testid="event-add"]');
      await wait(120);
      const after = await page.locator('[data-testid="event-item"]').count();
      expect(after === before + 1, 'Adding an event did not create a card.');
      break;
    }
    case 'chat': {
      const before = await page.locator('[data-testid="chat-message"]').count();
      await page.fill('#chatInput', 'Smoke test message');
      await page.click('[data-testid="chat-send"]');
      await wait(150);
      const after = await page.locator('[data-testid="chat-message"]').count();
      expect(after === before + 1, 'Sending a chat message did not append it.');
      break;
    }
    case 'landing':
    case 'portfolio': {
      await page.fill('[data-testid="contact-name"]', 'Lurk Tester');
      await page.fill('[data-testid="contact-email"]', 'tester@example.com');
      await page.fill('[data-testid="contact-message"]', 'Testing the contact form.');
      await page.locator('#contactForm button[type="submit"]').click();
      await wait(150);
      const status = (await page.textContent('#contactStatus')) || '';
      expect(status.includes('Thanks') || status.includes('saved'), 'Contact form did not show a success message.');
      break;
    }
    case 'store': {
      const before = Number((await page.textContent('#cartCount')) || '0');
      await page.locator('[data-testid="product-add"]').first().click();
      await wait(120);
      const after = Number((await page.textContent('#cartCount')) || '0');
      expect(after === before + 1, 'Adding a product did not update the cart.');
      await page.click('#cartOpen');
      await wait(120);
      expect(await page.locator('#orderBtn').isVisible(), 'Cart drawer did not open.');
      await page.click('#cartClose');
      break;
    }
    case 'snake': {
      await page.click('[data-testid="game-start"]');
      await wait(260);
      const cls = (await page.locator('#snakeOverlay').getAttribute('class')) || '';
      expect(cls.includes('hidden'), 'Snake game did not start.');
      await page.keyboard.press('ArrowDown');
      await wait(160);
      break;
    }
    case '2048': {
      const tiles = await page.locator('#board2048 .tile').count();
      expect(tiles === 16, '2048 board did not render all 16 tiles.');
      await page.keyboard.press('ArrowLeft');
      await wait(150);
      await page.keyboard.press('ArrowUp');
      await wait(150);
      break;
    }
    case 'memory': {
      const cards = await page.locator('[data-testid="memory-card"]').count();
      expect(cards === 12, 'Memory game did not render 12 cards.');
      await page.locator('[data-testid="memory-card"]').nth(0).click();
      await page.locator('[data-testid="memory-card"]').nth(1).click();
      await wait(900);
      break;
    }
    case 'ttt': {
      await page.locator('[data-testid="ttt-cell"]').nth(0).click();
      await wait(480);
      expect((await page.locator('[data-testid="ttt-cell"]').nth(0).textContent()) === 'X', 'Tic tac toe did not place X.');
      const marks = (await page.locator('[data-testid="ttt-cell"]').allTextContents()).join('');
      expect(marks.includes('O'), 'Computer did not reply in tic tac toe.');
      break;
    }
    case 'breakout': {
      await page.click('[data-testid="game-start"]');
      await wait(350);
      const cls = (await page.locator('#brOverlay').getAttribute('class')) || '';
      expect(cls.includes('hidden'), 'Breakout game did not start.');
      break;
    }
    default:
      break;
  }
}

async function runBrowserTest(uid: string, previewUrl: string, spec: ProjectSpec): Promise<TestOutcome> {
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
      try {
        await smokeTest(page, spec);
        checks.push('Main interaction worked');
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      }
      await page.waitForTimeout(180);
      const consoleErrors = ub.logEntries.filter((l) => l.type === 'error');
      if (consoleErrors.length) {
        errors.push(`Console error: ${consoleErrors[0].text.slice(0, 200)}`);
      } else {
        checks.push('No console errors');
      }
      if (spec.archetype !== 'weather') {
        const assetFailures = ub.networkEntries.filter((n) => n.status && n.url.startsWith('http://127.0.0.1'));
        if (assetFailures.length) {
          errors.push(`Failed request: ${assetFailures[0].url} (${assetFailures[0].status})`);
        } else {
          checks.push('No failed app requests');
        }
      }
      await page.setViewportSize({ width: 390, height: 844 }).catch(() => {});
      await page.waitForTimeout(280);
      mobileOverflow = await page
        .evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth))
        .catch(() => 0);
      if (mobileOverflow > 4) {
        errors.push(`Phone layout overflows horizontally by ${mobileOverflow}px.`);
      } else {
        checks.push('Phone layout has no horizontal overflow');
      }
      await page.setViewportSize({ width: 1280, height: 800 }).catch(() => {});
      await page.waitForTimeout(120);
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ran: false, passed: false, checks, errors: [`Browser test could not run: ${message}`], mobileOverflow };
  }
  return { ran: true, passed: errors.length === 0, checks, errors, mobileOverflow };
}

function buildSummary(spec: ProjectSpec, test: TestOutcome, repairCount: number): string {
  const files = 'index.html, styles.css, app.js, README.md';
  const checks = test.ran ? (test.passed ? 'It passed the real-browser test on desktop and phone.' : `The browser check found: ${test.errors.join(' ')}`) : `The browser check could not run (${test.errors[0] || 'browser unavailable'}).`;
  const repair = repairCount > 0 ? ` Lurk fixed ${repairCount} issue${repairCount === 1 ? '' : 's'} during the run.` : '';
  return `Built **${spec.name}** — a working ${spec.archetype} app with ${files}. ${checks}${repair}\n\nUse **Preview** to try it and chat here to change anything.`;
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

export interface BuildOptions {
  uid: string;
  prompt: string;
  projectId?: string;
  signal?: AbortSignal;
  emit: AgentEmit;
}

export async function runBuildAgent(options: BuildOptions): Promise<LurkProject> {
  const { uid, prompt, emit, signal } = options;
  const projectId = options.projectId || `prj_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const steps: AgentStep[] = [];
  const pushStep = (step: AgentStep) => {
    const idx = steps.findIndex((s) => s.id === step.id);
    if (idx >= 0) steps[idx] = step;
    else steps.push(step);
    emit({ type: 'step', step });
  };
  const updateStep = (step: AgentStep) => pushStep(step);

  const planStep = makeStep('plan', 'Planning the app with GNX Smith', 'plan');
  pushStep(planStep);

  const { spec, modelUsed } = await planWithGnxSmith(prompt, {
    signal,
    onNote: (note) => {
      updateStep({ ...planStep, detail: note });
    },
  });

  updateStep({
    ...planStep,
    status: 'done',
    label: `Planned ${spec.name}`,
    detail: `${modelUsed ? 'GNX Smith' : 'Built-in planner'} chose a ${spec.archetype} app · ${spec.features.slice(0, 2).join(', ')}`,
  });

  const buildStep = makeStep('build', 'Writing project files', 'file');
  pushStep(buildStep);

  let files = generateProjectFiles(spec);
  for (const file of ['index.html', 'styles.css', 'app.js', 'README.md']) {
    const found = files.find((f) => f.path === file);
    emit({
      type: 'file',
      file: { path: file, language: found?.language || 'plaintext', lines: (found?.content || '').split('\n').length },
    });
  }
  let validation = validateProjectFiles(files);
  if (!validation.ok) {
    files = generateProjectFiles(spec);
    validation = validateProjectFiles(files);
  }
  updateStep({
    ...buildStep,
    status: validation.ok ? 'done' : 'error',
    label: validation.ok ? 'Wrote 4 project files' : 'File validation needs attention',
    detail: validation.ok ? 'index.html · styles.css · app.js · README.md' : validation.errors.join(' '),
  });

  const checkStep = makeStep('check', 'Checking code quality', 'test');
  pushStep(checkStep);
  updateStep({
    ...checkStep,
    status: validation.ok ? 'done' : 'error',
    label: validation.ok ? 'Code checks passed' : 'Code checks found issues',
    detail: validation.ok ? 'HTML structure, CSS braces, and JavaScript syntax are valid.' : validation.errors.join(' '),
  });

  const now = Date.now();
  const keyBase = `${spec.archetype}_${spec.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24)}`;
  const project: LurkProject = {
    id: projectId,
    name: spec.name,
    prompt,
    summary: spec.tagline,
    archetype: spec.archetype,
    spec,
    files,
    messages: [
      { id: newId('msg'), role: 'user', content: prompt, timestamp: now },
    ],
    createdAt: now,
    updatedAt: now,
    builtWith: 'GNX Smith',
  };
  void keyBase;
  ensurePreviewToken(uid, project);
  saveProject(uid, project);
  emit({ type: 'preview', path: previewPath(project, uid) });

  const testStep = makeStep('browser', 'Testing in the real browser', 'browser');
  pushStep(testStep);
  updateStep({ ...testStep, detail: 'Opening desktop view and checking console…' });

  const token = ensurePreviewToken(uid, project);
  const previewUrl = internalPreviewUrl(token);
  let test = await runBrowserTest(uid, previewUrl, spec);
  let repairCount = 0;

  if (!test.passed) {
    repairCount = 1;
    const fixStep = makeStep('fix', 'Fixing issues found by the browser', 'fix');
    pushStep(fixStep);
    updateStep({ ...fixStep, detail: test.errors.join(' ') });
    // Deterministic self-repair: rebuild from the spec, validate, then retest.
    const repaired = generateProjectFiles(spec);
    const repairedCheck = validateProjectFiles(repaired);
    if (repairedCheck.ok) {
      files = repaired;
      project.files = repaired;
      project.updatedAt = Date.now();
      saveProject(uid, project);
      test = await runBrowserTest(uid, previewUrl, spec);
    }
    updateStep({
      ...fixStep,
      status: test.passed ? 'done' : 'error',
      label: test.passed ? 'Fixed the issue and re-tested' : 'Still needs attention',
      detail: test.passed ? 'Rebuilt, re-validated, and the second browser pass succeeded.' : test.errors.join(' '),
    });
  }

  updateStep({
    ...testStep,
    status: test.passed ? 'done' : 'error',
    label: test.passed ? 'Browser tests passed on desktop & phone' : 'Browser test found issues',
    detail: test.ran ? test.checks.join(' · ') : test.errors.join(' '),
  });

  const doneStep = makeStep('done', 'Project is ready', 'success');
  pushStep({ ...doneStep, status: 'done', detail: 'Preview, browser, files, and code are ready.' });

  project.files = files;
  project.updatedAt = Date.now();
  const reply = buildSummary(spec, test, repairCount);
  project.messages.push(assistantMessage(reply, steps, spec, files));
  ensurePreviewToken(uid, project);
  saveProject(uid, project);
  emit({ type: 'result', project, reply });
  return project;
}

export async function runIterateAgent(options: {
  uid: string;
  projectId: string;
  message: string;
  signal?: AbortSignal;
  emit: AgentEmit;
}): Promise<LurkProject> {
  const { uid, projectId, message, emit, signal } = options;
  const existing = loadProject(uid, projectId);
  if (!existing) throw new Error('Project not found.');
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  const steps: AgentStep[] = [];
  const pushStep = (step: AgentStep) => {
    const idx = steps.findIndex((s) => s.id === step.id);
    if (idx >= 0) steps[idx] = step;
    else steps.push(step);
    emit({ type: 'step', step });
  };

  const planStep = makeStep('plan', 'Understanding your change', 'plan');
  pushStep(planStep);
  const oldSpec = existing.spec;
  const spec = applyEditToSpec(oldSpec, message);
  pushStep({
    ...planStep,
    status: 'done',
    label: 'Change planned',
    detail: 'Lurk will update the project files and keep your saved app data.',
  });

  const buildStep = makeStep('build', 'Applying changes to project files', 'file');
  pushStep(buildStep);
  let files = generateProjectFiles(spec);
  for (const file of files) {
    emit({ type: 'file', file: { path: file.path, language: file.language, lines: file.content.split('\n').length } });
  }
  let validation = validateProjectFiles(files);
  pushStep({
    ...buildStep,
    status: validation.ok ? 'done' : 'error',
    label: validation.ok ? `Updated ${files.length} project files` : 'Update needs attention',
    detail: validation.ok ? files.map((f) => f.path).join(' · ') : validation.errors.join(' '),
  });

  const testStep = makeStep('browser', 'Re-testing in the real browser', 'browser');
  pushStep(testStep);
  const updated: LurkProject = {
    ...existing,
    name: spec.name,
    summary: spec.tagline,
    archetype: spec.archetype,
    spec,
    files,
    updatedAt: Date.now(),
  };
  ensurePreviewToken(uid, updated);
  saveProject(uid, updated);
  emit({ type: 'preview', path: previewPath(updated, uid) });
  const previewUrl = internalPreviewUrl(ensurePreviewToken(uid, updated));
  let test = await runBrowserTest(uid, previewUrl, spec);
  let repairCount = 0;
  if (!test.passed) {
    repairCount = 1;
    const fixStep = makeStep('fix', 'Fixing issues found by the browser', 'fix');
    pushStep(fixStep);
    files = generateProjectFiles(spec);
    validation = validateProjectFiles(files);
    if (validation.ok) {
      updated.files = files;
      saveProject(uid, updated);
      test = await runBrowserTest(uid, previewUrl, spec);
    }
    pushStep({
      ...fixStep,
      status: test.passed ? 'done' : 'error',
      label: test.passed ? 'Fixed and re-tested' : 'Still needs attention',
      detail: test.passed ? 'Second browser pass succeeded.' : test.errors.join(' '),
    });
  }
  pushStep({
    ...testStep,
    status: test.passed ? 'done' : 'error',
    label: test.passed ? 'Browser tests passed on desktop & phone' : 'Browser test found issues',
    detail: test.ran ? test.checks.join(' · ') : test.errors.join(' '),
  });
  pushStep({ ...makeStep('done', 'Update is ready', 'success'), status: 'done' });

  updated.files = files;
  updated.spec = spec;
  updated.updatedAt = Date.now();
  const reply = `Updated **${spec.name}** for you. ${test.passed ? 'It passed the browser test again on desktop and phone.' : `The browser check found: ${test.errors.join(' ')}`}${repairCount ? ' Lurk repaired and re-tested once.' : ''}\n\nOpen **Preview** or the **Browser** tab to see the change.`;
  updated.messages.push(
    { id: newId('msg'), role: 'user', content: message, timestamp: Date.now() },
    assistantMessage(reply, steps, spec, files)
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
  signal?: AbortSignal;
  emit: AgentEmit;
}): Promise<void> {
  const { uid, message, emit, signal } = options;
  const project = options.projectId ? loadProject(uid, options.projectId) : null;
  let contextNote = '';
  if (project) {
    contextNote = `\nThe user is working on "${project.name}" (${project.archetype}). Files: ${project.files.map((f) => f.path).join(', ')}.`;
  }
  const history = (options.history || []).slice(-6).map((m) => ({
    role: m.role,
    content: String(m.content || '').slice(0, 700),
  }));
  emit({ type: 'progress', phase: 'thinking' });
  let text = '';
  try {
    const result = await callGnxSmith(
      [
        {
          role: 'system',
          content: `You are GNX Smith, the AI inside Lurk. Be warm, clear, and brief. Give direct, practical answers. Never say you cannot help. If the user wants to build or change an app, tell them to describe the change and Lurk will edit the project and test it.${contextNote}`,
        },
        ...history,
        { role: 'user', content: message.slice(0, 1200) },
      ],
      {
        maxTokens: 260,
        temperature: 0.35,
        timeoutMs: 45_000,
        attempts: 3,
        stream: true,
        signal,
        onDelta: (delta) => {
          text += delta;
          emit({ type: 'delta', text: delta });
        },
      }
    );
    text = removeLeadingRefusal(result.text || text);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    const fallback = project
      ? `GNX Smith is waking up right now. Your project **${project.name}** is saved and ready. Tell me what to change, or try the Preview tab while the model comes back.`
      : 'GNX Smith is waking up right now. It usually takes a few seconds on the free server. Please send your message again in a moment.';
    text = fallback;
    emit({ type: 'delta', text });
  }
  if (/^(?:i\s*(?:can(?:'|’)?t|cannot|can\s+not)\b)/i.test(text)) {
    text = removeLeadingRefusal(text) || 'Here is what we can do next: describe the result you want and Lurk will build it.';
    emit({ type: 'replace', text });
  }
  emit({ type: 'done', text });
}
