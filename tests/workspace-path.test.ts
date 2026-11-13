import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { isPathContained } from '../server/workspaceService';

describe('Workspace Path Containment & Escape Prevention', () => {
  const baseDir = '/home/app/.lurk_workspaces/project_alpha';

  it('allows valid subpaths inside the workspace', () => {
    expect(isPathContained(path.join(baseDir, 'src/App.tsx'), baseDir)).toBe(true);
    expect(isPathContained(path.join(baseDir, 'package.json'), baseDir)).toBe(true);
    expect(isPathContained(path.join(baseDir, 'public/favicon.ico'), baseDir)).toBe(true);
    expect(isPathContained(baseDir, baseDir)).toBe(true);
  });

  it('rejects parent directory traversal escaping the workspace', () => {
    expect(isPathContained(path.join(baseDir, '../project_beta/secret.txt'), baseDir)).toBe(false);
    expect(isPathContained(path.join(baseDir, '../../etc/passwd'), baseDir)).toBe(false);
    expect(isPathContained(path.join(baseDir, 'src/../../..'), baseDir)).toBe(false);
  });

  it('rejects sibling-prefix directory escape attempts (critical bypass fix)', () => {
    // Sibling directory with identical prefix: /home/app/.lurk_workspaces/project_alpha_evil
    const evilSibling = '/home/app/.lurk_workspaces/project_alpha_evil/payload.js';
    expect(isPathContained(evilSibling, baseDir)).toBe(false);

    const anotherSibling = '/home/app/.lurk_workspaces/project_alpha.bak/data.json';
    expect(isPathContained(anotherSibling, baseDir)).toBe(false);
  });

  it('rejects absolute paths pointing elsewhere on the filesystem', () => {
    expect(isPathContained('/etc/shadow', baseDir)).toBe(false);
    expect(isPathContained('/root/.ssh/id_rsa', baseDir)).toBe(false);
    expect(isPathContained('/tmp/scratchpad', baseDir)).toBe(false);
  });
});
