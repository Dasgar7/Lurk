import crypto from 'node:crypto';
import { config } from './config';
import { browserService } from './browserService';
import {
  editProjectFilesWithSmith,
  generateProjectFilesWithSmith,
  planWithSmith,
  projectKind,
  SmithBuildError,
  type SmithFileCallbacks,
} from './smithBuilder';
import { callGnxSmith, removeLeadingRefusal } from './gnxSmithClient';
import { markModelFailure, markModelSuccess, routeModels } from './modelRouter';
import { sanitizePublicText } from './publicCopy';
import { attachOgPng } from './brandAssets';
import { ensureHtmlBrandTags } from '../src/utils/brandAssets';
import {
  captureProjectVersion,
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

function formatLogError(entry: { text: string; location?: string }): string {
  return entry.location ? `${entry.text} (${entry.location})` : entry.text;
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
      if (/\bNaN\b/.test(bodyText)) errors.push('The page shows NaN instead of a real value.');
      checks.push('Page loaded with visible content');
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
      await page.waitForTimeout(220);
      const consoleErrors = ub.logEntries.filter((l) => l.type === 'error');
      if (consoleErrors.length) {
        for (const entry of consoleErrors.slice(0, 6)) {
          errors.push(`Console error: ${formatLogError(entry).slice(0, 500)}`);
        }
      } else checks.push('No console errors');
      const assetFailures = ub.networkEntries.filter((n) => n.status && n.url.startsWith('http://127.0.0.1') && n.status >= 400);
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
    return { ran: false, passed: false, checks, errors: [`Browser test could not run: ${message}`], mobileOverflow };
  }
  return { ran: true, passed: errors.length === 0, checks, errors, mobileOverflow };
}

function fileList(files: ProjectFile[]): string {
  return files.map((file) => file.path).join(', ');
}

function buildSummary(spec: ProjectSpec, files: ProjectFile[], test: TestOutcome, repairCount: number): string {
  const checks = test.ran
    ? test.passed
      ? 'It passed the real-browser test on desktop and phone.'
      : `The browser check found: ${test.errors.join(' ')}`
    : `The browser check could not run (${test.errors[0] || 'browser unavailable'}).`;
  const repair = repairCount > 0 ? ` Lurk repaired the project ${repairCount} time${repairCount === 1 ? '' : 's'} during the run.` : '';
  return `Built **${spec.name}**, which wrote ${fileList(files)}. ${checks}${repair}\n\nOpen the **Preview** tab to try it, and chat here to change anything.`;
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
}): Promise<{ files: ProjectFile[]; validation: { ok: boolean; errors: string[]; fileErrors: Record<string, string[]> } }> {
  const report = [
    'The live preview failed. Fix every problem below and keep the project complete.',
    options.extra || '',
    ...options.errors.map((error) => `- ${error}`),
  ]
    .filter(Boolean)
    .join('\n');
  return editProjectFilesWithSmith(options.files, report, options.spec, { model: options.model, signal: options.signal });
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
}

export async function runBuildAgent(options: BuildOptions): Promise<LurkProject> {
  const { uid, prompt, emit, signal } = options;
  const model = undefined;
  const projectId = options.projectId || `prj_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const existingBuild = loadProject(uid, projectId);
  if (existingBuild) captureProjectVersion(uid, existingBuild, 'Before AI build');
  else {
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
  const steps: AgentStep[] = [];
  const pushStep = (step: AgentStep) => {
    const idx = steps.findIndex((s) => s.id === step.id);
    if (idx >= 0) steps[idx] = step;
    else steps.push(step);
    emit({ type: 'step', step });
  };
  const updateStep = (step: AgentStep) => pushStep(step);

  const planStep = makeStep('plan', 'Planning the app', 'plan');
  pushStep(planStep);
  let spec: ProjectSpec;
  try {
    const planned = await planWithSmith(prompt, {
      model,
      signal,
      onNote: (note) => {
        updateStep({ ...planStep, detail: note });
      },
    });
    spec = planned.spec;
    if (!planned.modelUsed) throw new SmithBuildError('Lurk could not plan this app.');
  } catch (error) {
    updateStep({ ...planStep, status: 'error', label: 'Could not plan the app', detail: errorText(error) });
    throw error;
  }
  updateStep({
    ...planStep,
    status: 'done',
    label: `Planned ${spec.name}`,
    detail: spec.features.slice(0, 3).join(', '),
  });

  const buildStep = makeStep('build', 'Writing app files', 'file');
  pushStep(buildStep);
  const callbacks: SmithFileCallbacks = {
    model,
    signal,
    onNote: (note) => updateStep({ ...buildStep, detail: note }),
  };
  let result: Awaited<ReturnType<typeof generateProjectFilesWithSmith>>;
  try {
    result = await generateProjectFilesWithSmith(spec, {
      ...callbacks,
      onFile: (path, content) => {
        emit({
          type: 'file',
          file: { path, language: path.endsWith('.css') ? 'css' : path.endsWith('.js') ? 'javascript' : path.endsWith('.html') ? 'html' : 'plaintext', lines: content.split('\n').length, content },
        });
        emit({ type: 'step', step: { ...buildStep, detail: `Wrote ${path} (${content.split('\n').length} lines)` } });
      },
    });
  } catch (error) {
    updateStep({ ...buildStep, status: 'error', label: 'Could not write the files', detail: errorText(error) });
    throw error;
  }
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
    label: validation.ok ? `Wrote ${files.length} project files` : 'Wrote files but checks found issues',
    detail: validation.ok ? fileList(files) : validation.errors.join(' '),
  });

  const checkStep = makeStep('check', 'Checking code', 'test');
  pushStep(checkStep);
  updateStep({
    ...checkStep,
    status: validation.ok ? 'done' : 'error',
    label: validation.ok ? 'Code checks passed' : 'Code checks found issues',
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
  saveProject(uid, project);
  emit({ type: 'preview', path: previewPath(project, uid) });

  const testStep = makeStep('browser', 'Testing preview', 'browser');
  pushStep(testStep);
  updateStep({ ...testStep, detail: 'Opening desktop view and checking console…' });

  let token = ensurePreviewToken(uid, project);
  let test = await runBrowserTest(uid, internalPreviewUrl(token), spec);
  let repairCount = 0;

  if (test.ran && !test.passed) {
    const fixStep = makeStep('fix', 'Fixing issues', 'fix');
    pushStep(fixStep);
    for (let attempt = 1; attempt <= 2 && !test.passed; attempt++) {
      repairCount = attempt;
      updateStep({ ...fixStep, detail: test.errors.join(' ') });
      try {
        const repaired = await repairFromBrowserErrors({ files, spec, errors: test.errors, model, signal });
        if (repaired.files.some((f) => f.content.trim())) {
          files = repaired.files;
          validation = repaired.validation;
          project.files = files;
          project.updatedAt = Date.now();
          ensurePreviewToken(uid, project);
          saveProject(uid, project);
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
    status: test.ran && test.passed ? 'done' : 'error',
    label: test.passed ? 'Browser tests passed on desktop & phone' : test.ran ? 'Browser test found issues' : 'Browser test could not run',
    detail: test.ran ? test.checks.join(' · ') : test.errors.join(' '),
  });

  const ready = validation.ok && test.ran && test.passed;
  const doneStep = makeStep('done', ready ? 'Project is ready' : 'Project saved with remaining issues', ready ? 'success' : 'error');
  pushStep({
    ...doneStep,
    status: ready ? 'done' : 'error',
    detail: ready ? 'Preview, files, and code are ready.' : [...validation.errors, ...test.errors].slice(0, 4).join(' '),
  });

  project.files = files;
  project.updatedAt = Date.now();
  const reply = buildSummary(spec, files, test, repairCount);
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
  const steps: AgentStep[] = [];
  const pushStep = (step: AgentStep) => {
    const idx = steps.findIndex((s) => s.id === step.id);
    if (idx >= 0) steps[idx] = step;
    else steps.push(step);
    emit({ type: 'step', step });
  };
  const updateStep = (step: AgentStep) => pushStep(step);

  const planStep = makeStep('plan', 'Understanding your change', 'plan');
  pushStep(planStep);
  updateStep({ ...planStep, detail: `Read ${existing.files.length} files` });
  emit({ type: 'files-read', files: existing.files.map((file) => file.path) });

  const buildStep = makeStep('build', 'Updating project files', 'file');
  pushStep(buildStep);
  let result: Awaited<ReturnType<typeof editProjectFilesWithSmith>>;
  try {
    result = await editProjectFilesWithSmith(existing.files, message, existing.spec, {
      model,
      signal,
      onNote: (note) => {
        updateStep({ ...buildStep, detail: note });
      },
      onFile: (path, content) => {
        emit({
          type: 'file',
          file: { path, language: path.endsWith('.css') ? 'css' : path.endsWith('.js') ? 'javascript' : path.endsWith('.html') ? 'html' : 'plaintext', lines: content.split('\n').length, content },
        });
        emit({ type: 'step', step: { ...buildStep, detail: `Updated ${path} (${content.split('\n').length} lines)` } });
      },
    });
  } catch (error) {
    updateStep({ ...buildStep, status: 'error', label: 'Could not update the files', detail: errorText(error) });
    throw error;
  }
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
  updateStep({
    ...buildStep,
    status: validation.ok ? 'done' : 'error',
    label: validation.ok ? `Updated ${files.length} project files` : 'Update needs attention',
    detail: validation.ok ? files.map((f) => f.path).join(' · ') : validation.errors.join(' '),
  });

  const testStep = makeStep('browser', 'Testing preview', 'browser');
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
  let repairCount = 0;
  if (test.ran && !test.passed) {
    const fixStep = makeStep('fix', 'Fixing issues', 'fix');
    pushStep(fixStep);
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
        });
        if (repaired.files.some((f) => f.content.trim())) {
          files = repaired.files;
          validation = repaired.validation;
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
    status: test.ran && test.passed ? 'done' : 'error',
    label: test.passed ? 'Browser tests passed on desktop & phone' : test.ran ? 'Browser test found issues' : 'Browser test could not run',
    detail: test.ran ? test.checks.join(' · ') : test.errors.join(' '),
  });
  const ready = validation.ok && test.ran && test.passed;
  updateStep({
    ...makeStep('done', ready ? 'Update is ready' : 'Update saved with remaining issues', ready ? 'success' : 'error'),
    status: ready ? 'done' : 'error',
    detail: ready ? 'Preview, files, and code are ready.' : [...validation.errors, ...test.errors].slice(0, 4).join(' '),
  });

  updated.files = files;
  updated.updatedAt = Date.now();
  const reply = `Updated **${existing.name}**. ${test.passed ? 'It passed the browser test again on desktop and phone.' : test.ran ? `The browser check found: ${test.errors.join(' ')}` : `The browser check could not run (${test.errors[0] || 'browser unavailable'}).`}${repairCount ? ` It repaired and re-tested ${repairCount} time${repairCount === 1 ? '' : 's'}.` : ''}\n\nOpen the **Preview** tab to see the change.`;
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
    for (const id of chain) {
      try {
        const result = await callGnxSmith(chatMessages, {
          model: id,
          maxTokens: 800,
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
