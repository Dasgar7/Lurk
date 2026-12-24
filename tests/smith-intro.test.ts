import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SMITH_STORY_HOLD_MS,
  SMITH_STORY_SLIDE_MS,
  SMITH_STORY_VIDEO_FALLBACK_MS,
  smithStoryCanSyncVideo,
  smithStorySegmentFill,
  smithStoryShouldAutoAdvance,
  smithStoryTimerProgress,
  smithStoryVideoProgress,
} from '../src/utils/smithStoryProgress';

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

  it('uses Instagram Stories progress, auto-advance, and tap-to-pause wiring', () => {
    const modal = fs.readFileSync(path.join(process.cwd(), 'src/components/SmithIntroModal.tsx'), 'utf8');
    const css = fs.readFileSync(path.join(process.cwd(), 'src/index.css'), 'utf8');
    expect(modal).not.toMatch(/<video[\s\S]*?\sloop[\s>]/);
    expect(modal).toContain('video.loop = false');
    expect(modal).toContain('requestAnimationFrame');
    expect(modal).toContain('timeupdate');
    expect(modal).toContain('SMITH_STORY_SLIDE_MS');
    expect(modal).toContain('SMITH_STORY_VIDEO_FALLBACK_MS');
    expect(modal).toContain('smithStoryShouldAutoAdvance');
    expect(modal).toContain('setHoldPaused(true)');
    expect(modal).toContain('toggleUserPaused');
    expect(modal).toContain('smith-story-hit-pause');
    expect(modal).toContain('Pause launch video');
    expect(modal).toContain('Play launch video');
    expect(modal).toContain('Pause or resume launch video');
    expect(modal).toContain('smith-intro-play');
    expect(modal).toContain('video.currentTime = 0');
    expect(css).toMatch(/\.smith-story-progress\s*\{[^}]*left:\s*10px/);
    expect(css).toMatch(/\.smith-story-progress\s*\{[^}]*right:\s*10px/);
    expect(css).toMatch(/\.smith-intro-close\s*\{[^}]*top:\s*22px/);
    expect(css).toMatch(/\.smith-story-segment-fill\s*\{[^}]*background:\s*#2fd178/);
    expect(css).toMatch(/\.smith-story-card\.is-video \.smith-story-hit-prev\s*\{[^}]*width:\s*22%/);
    expect(css).toMatch(/\.smith-story-hit-pause\s*\{[^}]*width:\s*56%/);
  });
});

describe('GNX Smith story progress', () => {
  it('fills past slides, empties future slides, and tracks the active fill', () => {
    expect(smithStorySegmentFill(0, 1, 0.4)).toBe(1);
    expect(smithStorySegmentFill(1, 1, 0.4)).toBe(0.4);
    expect(smithStorySegmentFill(2, 1, 0.4)).toBe(0);
    expect(smithStorySegmentFill(1, 1, 1.8)).toBe(1);
  });

  it('syncs launch-video fill to playback and falls back when duration is missing', () => {
    expect(smithStoryVideoProgress(2.5, 10)).toBe(0.25);
    expect(smithStoryVideoProgress(10, 10)).toBe(1);
    expect(smithStoryVideoProgress(1, Number.NaN)).toBeNull();
    expect(smithStoryVideoProgress(1, 0)).toBeNull();
    expect(SMITH_STORY_VIDEO_FALLBACK_MS).toBe(10_000);
    expect(smithStoryTimerProgress(5_000, SMITH_STORY_VIDEO_FALLBACK_MS)).toBe(0.5);
    expect(
      smithStoryCanSyncVideo({
        duration: 10,
        currentTime: 1.2,
        started: true,
        ended: false,
        paused: false,
        playbackBlocked: false,
      })
    ).toBe(true);
    expect(
      smithStoryCanSyncVideo({
        duration: Number.NaN,
        currentTime: 0,
        started: false,
        ended: false,
        paused: false,
        playbackBlocked: false,
      })
    ).toBe(false);
    expect(
      smithStoryCanSyncVideo({
        duration: 10,
        currentTime: 0,
        started: false,
        ended: false,
        paused: false,
        playbackBlocked: true,
      })
    ).toBe(false);
  });

  it('auto-advances timed slides after 5.5s and holds the last slide at 100%', () => {
    expect(SMITH_STORY_SLIDE_MS).toBe(5_500);
    expect(SMITH_STORY_HOLD_MS).toBeGreaterThan(100);
    expect(smithStoryTimerProgress(2_750, SMITH_STORY_SLIDE_MS)).toBe(0.5);
    expect(smithStoryTimerProgress(5_500, SMITH_STORY_SLIDE_MS)).toBe(1);
    expect(smithStoryShouldAutoAdvance(1, 0, 2)).toBe(true);
    expect(smithStoryShouldAutoAdvance(1, 1, 2)).toBe(true);
    expect(smithStoryShouldAutoAdvance(1, 2, 2)).toBe(false);
    expect(smithStoryShouldAutoAdvance(0.99, 1, 2)).toBe(false);
  });
});
