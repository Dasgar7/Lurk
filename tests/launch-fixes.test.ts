import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BuildProgress } from '../src/components/BuildProgress';
import {
  balanceCss,
  fallbackProjectFiles,
  hardenProjectFiles,
  looksTruncated,
  SMITH_PALETTES,
  validateProjectFiles,
} from '../server/smithBuilder';
import type { ProjectFile, ProjectSpec } from '../server/projects';
import { fallbackChain, resetRouterForTests, routeModels } from '../server/modelRouter';
import { getDiscoveredModels, parseOpenRouterModels, resetDiscoveryForTests } from '../server/modelDiscovery';

function read(rel: string): string {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

function specFor(archetype: ProjectSpec['archetype'], prompt: string): ProjectSpec {
  return {
    archetype,
    name: 'Test App',
    tagline: 'A test app built by Lurk.',
    prompt,
    palette: 'slate',
    primary: SMITH_PALETTES.slate.primary,
    accent: SMITH_PALETTES.slate.accent,
    storageKey: 'lurk_test_app',
    features: ['Feature one', 'Feature two'],
    seed: [],
  };
}

describe('Builder automatic continuation', () => {
  it('detects a file that stopped at a token limit', () => {
    expect(looksTruncated('index.html', '<!DOCTYPE html><html><body><h1>Hi')).toBe(true);
    expect(looksTruncated('styles.css', 'body { color: red;')).toBe(true);
    expect(looksTruncated('app.js', 'function start() { const a = [1, 2')).toBe(true);
    expect(looksTruncated('index.html', '<!DOCTYPE html><html><body><h1>Hi</h1></body></html>')).toBe(false);
    expect(looksTruncated('styles.css', 'body { color: red; }')).toBe(false);
    expect(looksTruncated('app.js', "const list = ['a', 'b'];\nfunction go() { return list.length; }")).toBe(false);
  });

  it('asks the model to continue until a long file is complete', () => {
    const source = read('server/smithBuilder.ts');
    expect(source).toContain('async function askComplete');
    expect(source).toContain('Continue the ${filePath} file from the exact character where it stopped.');
    expect(source).toContain('while (continuation < 3 && looksTruncated(filePath, text))');
    expect(source).toContain('mergeContinuation');
  });
});

describe('Builder never ends a normal build with a failure', () => {
  it('has a complete runnable fallback project for apps, games, and sites', () => {
    for (const archetype of ['app', 'game', 'website'] as const) {
      const spec = specFor(archetype, `build a ${archetype}`);
      const result = fallbackProjectFiles(spec);
      expect(result.validation.ok).toBe(true);
      expect(result.files.map((file) => file.path)).toEqual(expect.arrayContaining(['index.html', 'styles.css', 'app.js', 'favicon.svg']));
      const html = result.files.find((file) => file.path === 'index.html')?.content || '';
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('</html>');
      expect(html).toContain('styles.css');
      expect(html).toContain('app.js');
    }
  });

  it('never swaps a broken model file for a fallback template', () => {
    const spec = specFor('app', 'build a todo app');
    const base = fallbackProjectFiles(spec).files;
    const broken = base.map((file) =>
      file.path === 'app.js'
        ? { ...file, content: 'function broken( { this is not javascript' }
        : file
    );
    expect(validateProjectFiles(broken, spec).ok).toBe(false);
    const hardened = hardenProjectFiles(broken, spec);
    expect(hardened.validation.ok).toBe(false);
    const appJs = hardened.files.find((file) => file.path === 'app.js')?.content || '';
    expect(appJs).toBe('function broken( { this is not javascript');
  });

  it('fails the job honestly when the model cannot write the files', () => {
    const agent = read('server/agent.ts');
    const builder = read('server/smithBuilder.ts');
    expect(agent).toContain('runHttpTest');
    expect(agent).not.toContain('fallbackProjectFiles');
    expect(agent).not.toContain('The model paused, so Lurk finished the files itself');
    expect(agent).toContain("label: 'Could not write the files'");
    expect(agent).toContain("label: 'Could not update the files'");
    expect(builder).not.toContain('return hardenProjectFiles(result.files');
    expect(builder).toContain('could not write ${path} after two tries');
    expect(builder).toContain("The model's files still had problems after 3 fix rounds");
  });
});

describe('Agentic live trace', () => {
  it('emits a think step, live text, and one line per file written', () => {
    const agent = read('server/agent.ts');
    expect(agent).toContain("makeStep('think', 'Thinking', 'plan', 'think')");
    expect(agent).toContain("emit({ type: 'delta', text:");
    expect(agent).toContain('`Created ${path}`');
    expect(agent).toContain('`Edited ${path}`');
    expect(agent).toContain("kind: 'image'");
    expect(agent).toContain("makeStep('browser', 'Checking the app in the browser', 'browser', 'browser')");
  });

  it('renders thought line, streamed text, and tool lines in the chat', () => {
    const view = read('src/components/BuildProgress.tsx');
    expect(view).toContain('Thought for ${thoughtSeconds} seconds');
    expect(view).toContain('Thinking...');
    expect(view).toContain('trace-narrative');
    expect(view).toContain('trace-lines');
    expect(view).toContain('MarkdownRenderer');
    const workspace = read('src/components/WorkspaceView.tsx');
    expect(workspace).toContain('content={message.content}');
    const app = read('src/App.tsx');
    expect(app).toContain("event.type === 'delta'");
  });

  it('puts thought, live text, then tool lines in the rendered answer', () => {
    const startedAt = Date.now() - 9000;
    const markup = renderToStaticMarkup(
      React.createElement(BuildProgress, {
        startedAt,
        busy: true,
        content: 'I will plan the app, write the files, then test it.',
        steps: [
          { id: 'think', label: 'Thinking', status: 'running', kind: 'think' },
          { id: 'write:index.html', label: 'Created index.html', status: 'done', kind: 'write', detail: '36 lines' },
          { id: 'browser', label: 'Checking the app in the browser', status: 'running', kind: 'browser' },
        ],
      })
    );
    expect(markup).toContain('Thinking...');
    expect(markup).toContain('I will plan the app, write the files, then test it.');
    expect(markup).toContain('Created index.html');
    expect(markup).toContain('Checking the app in the browser');
    expect(markup).toContain('trace-lines');
    const thought = markup.indexOf('trace-thought');
    const narrative = markup.indexOf('trace-narrative');
    const tools = markup.indexOf('trace-lines');
    expect(thought).toBeGreaterThan(-1);
    expect(narrative).toBeGreaterThan(thought);
    expect(tools).toBeGreaterThan(narrative);
    expect(markup).toContain('Running for');
  });

  it('has styles for the live trace that keep the dark grey look', () => {
    const css = read('src/index.css');
    expect(css).toContain('.trace-thought');
    expect(css).toContain('.trace-line');
    expect(css).toContain('.trace-line.done .trace-status');
    expect(css).toContain('.trace-line.error .trace-status');
  });
});

describe('Hidden model router', () => {
  it('picks different free models for code and chat tasks', () => {
    resetRouterForTests();
    const code = routeModels('code');
    const chat = routeModels('chat');
    expect(code.length).toBeGreaterThan(0);
    expect(chat.length).toBeGreaterThan(0);
    expect(fallbackChain(undefined, 'code')[0]).toBe(code[0]);
    expect(code[0]).not.toBe(chat[0]);
  });

  it('keeps the model selector out of the UI', () => {
    for (const file of ['src/App.tsx', 'src/components/HomeView.tsx', 'src/components/WorkspaceView.tsx', 'src/components/ProjectsView.tsx']) {
      const source = read(file);
      expect(source).not.toMatch(/ModelPicker|model-select|Select a model|Choose a model|model picker/i);
    }
    const server = read('server.ts');
    expect(server).toContain("app.get('/api/models/router'");
    expect(server).toContain('routeModels(');
  });
});

describe('Automatic free model discovery', () => {
  it('keeps only free text models from OpenRouter', () => {
    const models = parseOpenRouterModels({
      data: [
        { id: 'deepseek/deepseek-chat:free', name: 'DeepSeek free', context_length: 64000, pricing: { prompt: '0', completion: '0' } },
        { id: 'openai/gpt-5', name: 'GPT paid', pricing: { prompt: '0', completion: '0' } },
        { id: 'meta-llama/llama-4', name: 'Llama', context_length: 32000, pricing: { prompt: '0.001', completion: '0.002' } },
        { id: 'qwen/qwen3-coder:free', name: 'Qwen coder', context_length: 128000, pricing: { prompt: '0', completion: '0' } },
      ],
    });
    const ids = models.map((model) => model.id);
    expect(ids).toContain('openrouter-deepseek-deepseek-chat-free');
    expect(ids).toContain('openrouter-qwen-qwen3-coder-free');
    expect(models.some((model) => /openai/.test(model.upstream))).toBe(false);
    expect(models.some((model) => /llama-4/.test(model.upstream))).toBe(false);
  });

  it('balances missing and stray braces in model-written CSS', () => {
    const count = (css: string) => [(css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length];
    const lateClose = balanceCss('.menu { display: grid;\n.menu h2 { color: red; }');
    expect(count(lateClose)).toEqual([2, 2]);
    expect(lateClose.replace(/\s+/g, ' ')).toContain('.menu { display: grid; }');
    expect(lateClose).toContain('.menu h2 { color: red; }');
    const openEnd = balanceCss('body { margin: 0;');
    expect(count(openEnd)).toEqual([1, 1]);
    const stray = balanceCss('body { margin: 0; }}\n.card { padding: 4px; }');
    expect(count(stray)).toEqual([2, 2]);
    expect(stray.startsWith('body { margin: 0; }')).toBe(true);
    const media = '@media (max-width: 600px) { .card { padding: 4px; } }';
    expect(balanceCss(media)).toBe(media);
    const string = '.tag::before { content: "{"; }';
    expect(balanceCss(string)).toBe(string);
    expect(count(balanceCss('.a{color:red;\n'.repeat(8)))).toEqual([8, 8]);
  });

  it('refreshes discovery on a schedule and on request, and still offers GNX Smith', () => {
    const discovery = read('server/modelDiscovery.ts');
    expect(discovery).toContain('DISCOVERY_TTL_MS = 30 * 60 * 1000');
    expect(discovery).toContain('setInterval(() => {');
    expect(discovery).toContain('export function startModelDiscovery');
    expect(discovery).toContain('openrouter.ai/api/v1/models');
    expect(discovery).toContain('generativelanguage.googleapis.com/v1beta/models');
    expect(discovery).toContain('api.groq.com/openai/v1/models');
    expect(discovery).toContain('integrate.api.nvidia.com/v1/models');
    const server = read('server.ts');
    expect(server).toContain("app.get('/api/models/discovered'");
    expect(server).toContain('startModelDiscovery();');
    resetDiscoveryForTests();
    const models = getDiscoveredModels();
    expect(models.length).toBeGreaterThan(0);
    expect(models.some((model) => model.kind === 'gnx')).toBe(true);
  });
});
