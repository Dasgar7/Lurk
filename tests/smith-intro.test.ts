import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const INTRO_COPY =
  'We are introducing GNX Smith, our first, fastest and cheapest model. Good for everyday tasks and questions.';

describe('GNX Smith intro modal', () => {
  it('uses the requested intro copy and a drop-in hero asset path', () => {
    const modal = fs.readFileSync(path.join(process.cwd(), 'src/components/SmithIntroModal.tsx'), 'utf8');
    expect(modal).toContain(INTRO_COPY);
    expect(modal).toContain("'/gnx-smith-hero.png'");
    expect(modal).toContain("'/gnx-smith-launch.mp4'");
    expect(modal).toContain('autoPlay');
    expect(modal).toContain('playsInline');
    expect(modal).toContain('poster={SMITH_HERO_SRC}');
    expect(fs.existsSync(path.join(process.cwd(), 'public/gnx-smith-launch.mp4'))).toBe(true);
    expect(fs.statSync(path.join(process.cwd(), 'public/gnx-smith-launch.mp4')).size).toBeGreaterThan(1_000_000);
    const hero = fs.readFileSync(path.join(process.cwd(), 'public/gnx-smith-hero.png'));
    expect(hero.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect(hero.readUInt32BE(16)).toBe(1672);
    expect(hero.readUInt32BE(20)).toBe(941);
    const css = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toMatch(/\.smith-intro-hero-image\s*\{[^}]*width:\s*100%/);
    expect(css).toMatch(/\.smith-intro-hero-image\s*\{[^}]*height:\s*auto/);
    expect(css).toMatch(/\.smith-intro-hero-image\s*\{[^}]*aspect-ratio:\s*16\s*\/\s*9/);
    expect(css).toMatch(/\.smith-intro-hero-image\s*\{[^}]*object-fit:\s*contain/);
    expect(css).toMatch(/\.smith-intro-video\s*\{[^}]*width:\s*100%/);
    expect(css).toMatch(/\.smith-intro-video\s*\{[^}]*aspect-ratio:\s*16\s*\/\s*9/);
    expect(css).toMatch(/\.smith-intro-video\s*\{[^}]*object-fit:\s*cover/);
  });

  it('opens from the Home pill and removes the old ready animation', () => {
    const home = fs.readFileSync(path.join(process.cwd(), 'src/components/HomeView.tsx'), 'utf8');
    const modal = fs.readFileSync(path.join(process.cwd(), 'src/components/SmithIntroModal.tsx'), 'utf8');
    expect(home).toContain('SmithIntroModal');
    expect(home).toContain('setSmithIntroOpen(true)');
    expect(home).toContain('textareaRef.current?.focus()');
    expect(home).not.toContain('You are all set');
    expect(home).not.toContain('ready-note');
    expect(modal).toContain('SMITH_INTRO_SLIDES');
    expect(modal).toContain('SMITH_INTRO_COPY');
    expect(modal).toContain('Think. Create. Build.');
    expect(modal).toContain('Fastest & cheapest model for everyday tasks and questions');
    expect(modal).toContain('Ready inside Lurk');
    expect(modal).toContain('Start building');
    expect(modal).toContain('Unmute launch video');
    expect(modal).toContain('stopPropagation');
    expect(modal).toContain('aria-label="Close GNX Smith intro"');
    expect(modal).toContain('ArrowRight');
    expect(modal).toContain('ArrowLeft');
    expect(modal).toContain('Previous slide');
    expect(modal).toContain('Next slide');
  });
});
