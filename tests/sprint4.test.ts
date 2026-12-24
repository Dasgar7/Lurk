import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../server/config';
import { saveProject, type LurkProject } from '../server/projects';
import { createRecord, listRecords } from '../server/projectBackend';
import { cancelAgentJob, getJob, resetJobsForTests, startAgentJob, subscribeJob } from '../server/jobs';
import { parseGeminiModels, parseOpenAiCompatModels, parseOpenRouterModels, resetDiscoveryForTests } from '../server/modelDiscovery';
import { fallbackChain, markModelFailure, resetRouterForTests, routeModels } from '../server/modelRouter';
import { sanitizePublicText } from '../server/publicCopy';
import { injectPreviewRuntime } from '../server/previewRuntime';
import { shouldArmAutoHeal } from '../src/utils/autoHeal';
import { PREVIEW_IFRAME_SANDBOX } from '../src/utils/previewSandbox';
import { selectFilesForChange } from '../server/smithBuilder';
import { listProjectSecrets, readProjectSecret, setProjectSecret } from '../server/projectSecrets';
import type { ProjectFile } from '../src/types/lurk';
import { ensureProjectBrandAssets } from '../src/utils/brandAssets';
import { filesForExport, exportSingleFileHtml } from '../src/utils/download';
import { filesForSpec } from '../server/smithBuilder';

const SAMPLE_SPEC = {
  archetype: 'todo' as const,
  name: 'Todo App',
  tagline: 'A simple todo app.',
  prompt: 'todo app',
  palette: 'violet' as const,
  primary: '#7C3AED',
  accent: '#A855F7',
  storageKey: 'lurk_todo_app',
  features: ['Add tasks'],
  seed: [],
};

function sampleProject(id: string): LurkProject {
  const now = Date.now();
  return {
    id,
    name: 'Todo App',
    prompt: 'todo app',
    summary: 'notes',
    archetype: 'todo',
    spec: SAMPLE_SPEC,
    files: [{ path: 'index.html', language: 'html', content: '<!DOCTYPE html><html><body>Hi</body></html>', updatedAt: now }],
    messages: [],
    createdAt: now,
    updatedAt: now,
    builtWith: 'Lurk',
  };
}

describe('background jobs survive disconnect', () => {
  let temp = '';
  let oldDir = '';

  beforeEach(() => {
    oldDir = config.dataDir;
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lurk-jobs-'));
    config.dataDir = temp;
    resetJobsForTests();
  });

  afterEach(() => {
    resetJobsForTests();
    config.dataDir = oldDir;
  });

  it('keeps running after the SSE subscriber disconnects and can be reattached', async () => {
    let finished = false;
    const job = startAgentJob({
      uid: 'user-a',
      kind: 'build',
      projectId: 'prj_bg',
      run: async (emit) => {
        emit({ type: 'step', step: { id: 'plan', label: 'Planning the app', status: 'running' } });
        await new Promise((resolve) => setTimeout(resolve, 80));
        emit({ type: 'step', step: { id: 'plan', label: 'Planned Ember and Bean', status: 'done' } });
        finished = true;
      },
    });

    const seen: string[] = [];
    const unsubscribe = subscribeJob('user-a', job.id, 0, (event) => {
      if (event.type === 'step') seen.push(String((event.step as any).label));
    });
    unsubscribe?.();

    await new Promise((resolve) => setTimeout(resolve, 140));
    expect(finished).toBe(true);
    const snapshot = getJob('user-a', job.id);
    expect(snapshot?.status).toBe('completed');
    expect(snapshot?.events.some((event) => event.type === 'step')).toBe(true);

    const replay: string[] = [];
    subscribeJob('user-a', job.id, 0, (event) => {
      if (event.type === 'step') replay.push(String((event.step as any).label));
    });
    expect(replay).toContain('Planned Ember and Bean');
  });

  it('only stops a running job when cancel is requested', async () => {
    const job = startAgentJob({
      uid: 'user-a',
      kind: 'build',
      projectId: 'prj_cancel',
      run: async (_emit, signal) => {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, 400);
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      },
    });
    expect(getJob('user-a', job.id)?.status).toBe('running');
    cancelAgentJob('user-a', job.id);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(getJob('user-a', job.id)?.status).toBe('cancelled');
  });
});

describe('free model discovery and routing', () => {
  afterEach(() => {
    resetDiscoveryForTests();
    resetRouterForTests();
  });

  it('keeps only free OpenRouter text models and skips paid providers', () => {
    const models = parseOpenRouterModels({
      data: [
        { id: 'z-ai/glm-5.3:free', name: 'GLM', pricing: { prompt: '0', completion: '0' }, architecture: { modality: 'text->text' }, context_length: 128000, created: 1_700_000_000 },
        { id: 'openai/gpt-4o', name: 'GPT', pricing: { prompt: '0.01', completion: '0.03' }, architecture: { modality: 'text->text' } },
        { id: 'anthropic/claude-3.5-sonnet', name: 'Claude', pricing: { prompt: '0', completion: '0' } },
        { id: 'google/gemma-free-embed', name: 'embed', pricing: { prompt: '0', completion: '0' } },
      ],
    });
    expect(models.map((model) => model.upstream)).toEqual(['z-ai/glm-5.3:free']);
  });

  it('discovers Gemini, Groq-style, and OVH text models', () => {
    expect(parseGeminiModels({ models: [{ name: 'models/gemini-2.0-flash', supportedGenerationMethods: ['generateContent'] }] })[0]?.upstream).toBe('gemini-2.0-flash');
    expect(parseOpenAiCompatModels({ data: [{ id: 'qwen/qwen3.8-27b' }, { id: 'whisper-large' }] }, { provider: 'Groq', baseUrl: 'https://example.test' }).map((model) => model.upstream)).toEqual(['qwen/qwen3.8-27b']);
  });

  it('routes by task and skips cooling-down models', () => {
    resetDiscoveryForTests();
    resetRouterForTests();
    const chat = routeModels('chat');
    const code = routeModels('code');
    expect(chat.length).toBeGreaterThan(0);
    expect(code.length).toBeGreaterThan(0);
    markModelFailure(code[0], 429);
    expect(routeModels('code')).not.toContain(code[0]);
    expect(fallbackChain('paid-model', 'plan').every((id) => id !== 'paid-model')).toBe(true);
  });
});

describe('safe collection names', () => {
  let temp = '';
  let oldDir = '';

  beforeEach(() => {
    oldDir = config.dataDir;
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lurk-tostring-'));
    config.dataDir = temp;
    saveProject('user-a', sampleProject('prj_one'));
  });

  afterEach(() => {
    config.dataDir = oldDir;
  });

  it('stores and lists a collection named toString without a 500', async () => {
    const created = await createRecord('user-a', 'prj_one', 'toString', { title: 'Safe' });
    expect(created.title).toBe('Safe');
    const listed = listRecords('user-a', 'prj_one', 'toString');
    expect(listed.records).toHaveLength(1);
    expect(listed.records[0].title).toBe('Safe');
  });
});

describe('preview isolation and auto-heal arming', () => {
  it('does not give the preview iframe Lurk same-origin access', () => {
    expect(PREVIEW_IFRAME_SANDBOX).toContain('allow-scripts');
    expect(PREVIEW_IFRAME_SANDBOX).not.toContain('allow-same-origin');
    const html = injectPreviewRuntime('<!DOCTYPE html><html><head></head><body>Hi</body></html>');
    expect(html).toContain('window.LurkApp');
    expect(html).toContain("source: 'lurk-preview'");
    expect(html).toContain("credentials: 'omit'");
  });

  it('does not re-arm auto-heal after a read-only chat question', () => {
    expect(shouldArmAutoHeal('build')).toBe(true);
    expect(shouldArmAutoHeal('iterate')).toBe(true);
    expect(shouldArmAutoHeal('chat')).toBe(false);
    expect(shouldArmAutoHeal(null)).toBe(false);
  });
});

describe('targeted edits, secrets, and design freedom', () => {
  let temp = '';
  let oldDir = '';

  beforeEach(() => {
    oldDir = config.dataDir;
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'lurk-secrets-'));
    config.dataDir = temp;
    saveProject('user-a', sampleProject('prj_one'));
  });

  afterEach(() => {
    config.dataDir = oldDir;
  });

  it('edits only styles.css for a background-color follow-up', () => {
    const files: ProjectFile[] = [
      { path: 'index.html', language: 'html', content: '<html></html>', updatedAt: 1 },
      { path: 'styles.css', language: 'css', content: 'body{}', updatedAt: 1 },
      { path: 'app.js', language: 'javascript', content: 'console.log(1)', updatedAt: 1 },
    ];
    expect(selectFilesForChange('make the background black', files)).toEqual(['styles.css']);
  });

  it('stores encrypted secrets and never lists their values', () => {
    setProjectSecret('user-a', 'prj_one', 'WEATHER_KEY', 'super-secret-value');
    const listed = listProjectSecrets('user-a', 'prj_one');
    expect(listed).toEqual([{ name: 'WEATHER_KEY', updatedAt: listed[0].updatedAt }]);
    expect(JSON.stringify(listed)).not.toContain('super-secret-value');
    expect(readProjectSecret('user-a', 'prj_one', 'WEATHER_KEY')).toBe('super-secret-value');
    const storedFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (full.includes(`${path.sep}secrets${path.sep}`)) storedFiles.push(full);
      }
    };
    walk(temp);
    expect(storedFiles.length).toBeGreaterThan(0);
    expect(fs.readFileSync(storedFiles[0], 'utf8')).not.toContain('super-secret-value');
  });

  it('lets the builder choose a project-specific design instead of a forced palette', () => {
    const builder = fs.readFileSync(path.join(process.cwd(), 'server/smithBuilder.ts'), 'utf8');
    expect(builder).toContain('Choose the design system, palette, typography, layout, motion, and aesthetic');
    expect(builder).not.toContain('Use the colors above, strong contrast');
  });
});

describe('generated app icons and social previews', () => {
  it('adds favicon, touch icon, and a 1200x630 social image to every project file set', () => {
    expect(filesForSpec({ ...SAMPLE_SPEC, archetype: 'landing' })).toEqual(expect.arrayContaining(['favicon.svg', 'icon.svg', 'og-image.svg']));
    const files = ensureProjectBrandAssets(
      [{ path: 'index.html', language: 'html', content: '<!DOCTYPE html><html><head><title>Ember</title></head><body><h1>Ember</h1></body></html>', updatedAt: 1 }],
      { ...SAMPLE_SPEC, name: 'Ember & Bean', tagline: 'Coffee shop', archetype: 'landing' }
    );
    const html = files.find((file) => file.path === 'index.html')?.content || '';
    expect(html).toContain('rel="icon"');
    expect(html).toContain('apple-touch-icon');
    expect(html).toContain('og:image');
    expect(html).toContain('twitter:card');
    expect(files.find((file) => file.path === 'favicon.svg')?.content).toContain('<svg');
    expect(files.find((file) => file.path === 'og-image.svg')?.content).toContain('width="1200"');
    expect(files.find((file) => file.path === 'og-image.svg')?.content).toContain('Ember');
  });

  it('keeps icon and social preview metadata in ZIP and single-file export', () => {
    const project = {
      name: 'Ember & Bean',
      summary: 'Coffee shop',
      spec: { ...SAMPLE_SPEC, name: 'Ember & Bean', tagline: 'Coffee shop', archetype: 'landing' as const },
      files: [{ path: 'index.html', language: 'html' as const, content: '<!DOCTYPE html><html><head><title>Ember</title></head><body><h1>Ember</h1></body></html>', updatedAt: 1 }],
    };
    const exported = filesForExport(project);
    expect(exported.some((file) => file.path === 'favicon.svg')).toBe(true);
    expect(exported.some((file) => file.path === 'og-image.svg')).toBe(true);
    const single = exportSingleFileHtml({ name: project.name, files: exported });
    expect(single).toContain('og:image');
    expect(single).toContain('data:image/svg+xml');
  });
});

describe('model-agnostic public copy', () => {
  it('strips model and provider names from user-facing text', () => {
    const clean = sanitizePublicText('Trying Qwen 4 35B now after GNX Smith and DeepSeek V4.1 Flash');
    expect(clean).not.toMatch(/Qwen|GNX Smith|DeepSeek|Gemini|Llama|GLM/i);
  });

  it('keeps workspace and home UI free of model names and pickers', () => {
    const files = [
      'src/components/WorkspaceView.tsx',
      'src/components/HomeView.tsx',
      'src/components/BuildProgress.tsx',
      'src/App.tsx',
      'src/components/ProjectsView.tsx',
    ];
    for (const file of files) {
      const text = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
      if (file === 'src/components/HomeView.tsx') {
        expect(text).toContain('GNX Smith is here');
        expect(text).not.toContain('You are all set');
        expect(text.replace(/GNX Smith is here/g, '')).not.toMatch(/GNX Smith|ModelPicker|DeepSeek|Qwen|Gemini Helium/);
        continue;
      }
      expect(text).not.toMatch(/GNX Smith|ModelPicker|DeepSeek|Qwen|Gemini Helium/);
    }
  });
});
