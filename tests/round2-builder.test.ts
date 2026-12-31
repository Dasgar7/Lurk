import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BuildProgress } from '../src/components/BuildProgress';
import {
  fallbackProjectFiles,
  kindFromPrompt,
  promptBrief,
  SMITH_PALETTES,
} from '../server/smithBuilder';

function read(rel: string): string {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

describe('Minimal builder chat', () => {
  it('keeps a preview button on top and no tab bar or bottom navigation', () => {
    const view = read('src/components/WorkspaceView.tsx');
    expect(view).toContain('className="ws-topbar minimal-topbar"');
    expect(view).toContain('ws-preview-btn');
    expect(view).toContain('aria-pressed={panel === \'preview\'}');
    expect(view).toContain('ws-side-panel');
    expect(view).not.toContain('mobile-nav');
    expect(view).not.toContain('className="ws-tabs"');
    expect(view).not.toContain("label: 'Video'");
    expect(view).not.toContain('LayoutPanelLeft');
  });

  it('uses the home composer layout: plus left, mic next to a purple send', () => {
    const view = read('src/components/WorkspaceView.tsx');
    expect(view).toContain('className="composer ws-composer home-composer"');
    expect(view).toContain('mic-btn plus-btn');
    expect(view.indexOf('mic-btn plus-btn')).toBeLessThan(view.indexOf('<MicrophoneButton'));
    expect(view.indexOf('<MicrophoneButton')).toBeLessThan(view.indexOf('className="send-btn"'));
    const css = read('src/index.css');
    expect(css).toContain('.send-btn {');
    expect(css).toContain('background: var(--primary-strong);');
    expect(css).toContain('.ws-composer .composer-mic-wrap { flex: 0 0 auto; }');
  });

  it('opens the preview panel when a build finishes and keeps the chat mounted', () => {
    const view = read('src/components/WorkspaceView.tsx');
    expect(view).toContain("setPanel('preview')");
    expect(view).toContain('aria-label="Chat with Lurk"');
    expect(view).toContain('aria-label="Close panel"');
  });
});

describe('Project cards', () => {
  it('shows a real preview thumbnail, author, time, star, and menu', () => {
    const card = read('src/components/ProjectCard.tsx');
    expect(card).toContain('<iframe');
    expect(card).toContain('project.previewPath');
    expect(card).toContain('useAuth');
    expect(card).toContain('project-author');
    expect(card).toContain('timeAgo(project.updatedAt)');
    expect(card).toContain('Star size');
    expect(card).toContain('MoreHorizontal');
    expect(read('src/components/HomeView.tsx')).toContain('<ProjectCard key={project.id} project={project} onOpen={onOpenProject} compact />');
    expect(read('src/components/ProjectsView.tsx')).toContain('<ProjectCard key={project.id} project={project} onOpen={onOpen} onDelete={onDelete} />');
  });
});

describe('Long and multi-part prompts', () => {
  it('keeps the start and the end of a very long prompt', () => {
    const long = `START ${'x'.repeat(30000)} END`;
    const brief = promptBrief(long, 9000);
    expect(brief.length).toBeLessThanOrEqual(9000);
    expect(brief.startsWith('START')).toBe(true);
    expect(brief.trimEnd().endsWith('END')).toBe(true);
    expect(promptBrief('short prompt')).toBe('short prompt');
    const builder = read('server/smithBuilder.ts');
    expect(builder).not.toContain('plan.prompt.slice(0, 1400)');
    expect(builder).toContain('promptBrief(plan.prompt, 6000)');
  });

  it('recognises clone apps and keeps a coffee shop landing page a website', () => {
    expect(kindFromPrompt('build an Instagram clone')).toBe('app');
    expect(kindFromPrompt('build a YouTube clone')).toBe('app');
    expect(kindFromPrompt('build a to-do tool')).toBe('todo');
    expect(kindFromPrompt('build a landing page for a coffee shop')).toBe('landing');
    expect(kindFromPrompt('build a 3D racing game')).toBe('game');
  });
});

describe('Full-stack and game prompts', () => {
  it('teaches the builder the hosted backend and a real 3D game', () => {
    const builder = read('server/smithBuilder.ts');
    expect(builder).toContain('Every app is full-stack');
    expect(builder).toContain('window.LurkApp.db is the database');
    expect(builder).toContain('window.LurkApp.secrets.fetch');
    expect(builder).toContain('window.LurkApp.auth is real sign up');
    expect(builder).toContain('three@0.160.0');
    expect(builder).toContain('DirectionalLight with a shadow map');
    expect(builder).toContain('Do not use plain colored cubes');
    expect(builder).toContain('touch controls');
  });

  it('still builds a runnable fallback full-stack app for every kind', () => {
    for (const archetype of ['app', 'game', 'website', 'todo'] as const) {
      const spec = {
        archetype,
        name: 'Test App',
        tagline: 'A test app.',
        prompt: 'build a test',
        palette: 'slate' as const,
        primary: SMITH_PALETTES.slate.primary,
        accent: SMITH_PALETTES.slate.accent,
        storageKey: 'lurk_test',
        features: ['One', 'Two'],
        seed: [],
      };
      const result = fallbackProjectFiles(spec);
      expect(result.validation.ok).toBe(true);
      const html = result.files.find((file) => file.path === 'index.html')?.content || '';
      expect(html).toContain('styles.css');
      expect(html).toContain('app.js');
    }
  });
});

describe('Build recovery and completion', () => {
  it('gives every model call a time budget and retries file writes', () => {
    const builder = read('server/smithBuilder.ts');
    expect(builder).toContain('The build reached its time budget for this file.');
    expect(builder).toContain('for (let attempt = 1; attempt <= 2; attempt++)');
    expect(builder).toContain('Writing ${path} did not finish on try ${attempt}. Retrying');
    const agent = read('server/agent.ts');
    expect(agent).toContain('Date.now() + 50 * 60 * 1000');
    expect(agent).toContain('deadline,');
    expect(agent).toContain("label: 'Could not write the files'");
    expect(agent).not.toContain('fallbackProjectFiles');
  });

  it('closes running steps when a build fails so nothing hangs on red', () => {
    const app = read('src/App.tsx');
    expect(app).toContain("s.status === 'running' ? { ...s, status: 'error' as const");
    expect(app).toContain('Stopped before this step finished.');
  });

  it('clicks through the built app and checks games after the build', () => {
    const agent = read('server/agent.ts');
    expect(agent).toContain('async function exerciseApp');
    expect(agent).toContain('Clicked ${clicked} buttons with no crash');
    expect(agent).toContain('The main form accepted a test entry');
    expect(agent).toContain('The game canvas did not change after Start and key presses.');
    expect(agent).toContain('The game has no pause button.');
    expect(agent).toContain('exerciseApp(page, ub, spec, checks, errors);');
    expect(agent).toContain('await exerciseTodoApp(page, checks, errors);');
  });

  it('renders the live trail above the answer with thought, text, then tools', () => {
    const markup = renderToStaticMarkup(
      React.createElement(BuildProgress, {
        startedAt: Date.now() - 5000,
        busy: false,
        content: 'I tested the app and fixed two errors.',
        steps: [
          { id: 'think', label: 'Thinking', status: 'done', kind: 'think' as const },
          { id: 'write:index.html', label: 'Created index.html', status: 'done', kind: 'write' as const },
          { id: 'browser', label: 'Checking the app in the browser', status: 'done', kind: 'browser' as const },
        ],
      })
    );
    expect(markup).toContain('Thought for');
    expect(markup.indexOf('trace-thought')).toBeLessThan(markup.indexOf('trace-narrative'));
    expect(markup.indexOf('trace-narrative')).toBeLessThan(markup.indexOf('trace-lines'));
  });
});
