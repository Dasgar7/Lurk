import { describe, expect, it } from 'vitest';
import { injectPreviewRuntime } from '../server/previewRuntime';
import { canStartAutoHeal, AUTO_HEAL_MAX_PER_CYCLE, armAutoHealCycle, markAutoHealStarted } from '../src/utils/autoHeal';
import { buildZip, filesForExport, exportReadme } from '../src/utils/download';
import { canDeleteProjectFile, createProjectFile, deleteProjectFile, renameProjectFile, sanitizeProjectFilePath } from '../src/utils/projectFiles';
import type { ProjectFile } from '../src/types/lurk';

function sampleFiles(): ProjectFile[] {
  const now = Date.now();
  return [
    { path: 'index.html', language: 'html', content: '<!DOCTYPE html><html><body>Hi</body></html>', updatedAt: now },
    { path: 'app.js', language: 'javascript', content: 'console.log(1)', updatedAt: now },
  ];
}

describe('preview runtime LurkApp helper', () => {
  it('injects LurkApp and the error reporter into preview HTML', () => {
    const html = '<!DOCTYPE html><html><head><title>Hi</title></head><body><h1>Hi</h1></body></html>';
    const once = injectPreviewRuntime(html);
    expect(once).toContain('data-lurk-preview-runtime');
    expect(once).toContain('window.LurkApp');
    expect(once).toContain('secrets');
    expect(once).toContain('/api/app/');
    expect(injectPreviewRuntime(once)).toBe(once);
  });
});

describe('auto-heal guard', () => {
  const ready = {
    enabled: true,
    agentBusy: false,
    healing: false,
    cancelled: false,
    cycleArmed: true,
    repairsThisCycle: 0,
    issueCount: 2,
  };

  it('allows one automatic repair after a finished build', () => {
    expect(canStartAutoHeal(ready)).toBe(true);
    expect(canStartAutoHeal({ ...ready, repairsThisCycle: AUTO_HEAL_MAX_PER_CYCLE })).toBe(false);
    expect(canStartAutoHeal({ ...ready, enabled: false })).toBe(false);
    expect(canStartAutoHeal({ ...ready, agentBusy: true })).toBe(false);
    expect(canStartAutoHeal({ ...ready, healing: true })).toBe(false);
    expect(canStartAutoHeal({ ...ready, cancelled: true })).toBe(false);
    expect(canStartAutoHeal({ ...ready, cycleArmed: false })).toBe(false);
    expect(canStartAutoHeal({ ...ready, issueCount: 0 })).toBe(false);
  });

  it('resets the cycle after a new build and counts a started repair', () => {
    expect(armAutoHealCycle()).toEqual({ cycleArmed: true, repairsThisCycle: 0, cancelled: false });
    expect(markAutoHealStarted(0)).toBe(1);
    expect(canStartAutoHeal({ ...ready, repairsThisCycle: markAutoHealStarted(0) })).toBe(false);
  });
});

describe('ZIP export README', () => {
  it('adds a README with local and deploy instructions when missing', () => {
    const project = { name: 'Coffee Corner', summary: 'A cafe site', files: sampleFiles() };
    const exported = filesForExport(project);
    expect(exported.some((file) => file.path === 'README.md')).toBe(true);
    const readme = exported.find((file) => file.path === 'README.md')?.content || '';
    expect(readme).toContain('npx --yes serve');
    expect(readme).toContain('Netlify');
    expect(readme).toContain('Vercel');
    const zip = buildZip(exported);
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    const asText = new TextDecoder().decode(zip);
    expect(asText).toContain('README.md');
  });

  it('keeps an existing README instead of replacing it', () => {
    const files = [...sampleFiles(), { path: 'README.md', language: 'markdown' as const, content: '# Keep me', updatedAt: Date.now() }];
    const exported = filesForExport({ name: 'Keep', summary: '', files });
    expect(exported.filter((file) => file.path === 'README.md')).toHaveLength(1);
    expect(exported.find((file) => file.path === 'README.md')?.content).toBe('# Keep me');
    expect(exportReadme({ name: 'Keep', summary: '', files })).toContain('Keep');
  });
});

describe('workspace file actions', () => {
  it('creates, renames, and deletes files while protecting index.html', () => {
    expect(sanitizeProjectFilePath('../secret.js')).toBeNull();
    const created = createProjectFile(sampleFiles(), 'about.html');
    expect(created.path).toBe('about.html');
    const renamed = renameProjectFile(created.files, 'about.html', 'story.html');
    expect(renamed.path).toBe('story.html');
    expect(renameProjectFile(renamed.files, 'index.html', 'home.html').error).toMatch(/entry file/);
    expect(canDeleteProjectFile('index.html')).toBe(false);
    expect(deleteProjectFile(renamed.files, 'index.html').error).toMatch(/cannot be deleted/);
    expect(deleteProjectFile(renamed.files, 'story.html').files.some((file) => file.path === 'story.html')).toBe(false);
  });
});
