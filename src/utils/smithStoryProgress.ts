/** Timed image/CTA slides fill over 5.5 seconds. */
export const SMITH_STORY_SLIDE_MS = 5_500;

/** Used when the launch video duration is unknown or playback is blocked. */
export const SMITH_STORY_VIDEO_FALLBACK_MS = 10_000;

/** Press-and-hold delay before a story pauses, matching Instagram Stories. */
export const SMITH_STORY_HOLD_MS = 180;

export function clampStoryProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/** Past slides stay full, future slides stay empty, and the active slide uses live fill. */
export function smithStorySegmentFill(segmentIndex: number, activeIndex: number, activeProgress: number): number {
  if (segmentIndex < activeIndex) return 1;
  if (segmentIndex > activeIndex) return 0;
  return clampStoryProgress(activeProgress);
}

/** Returns null until the video duration is a usable positive number. */
export function smithStoryVideoProgress(currentTime: number, duration: number): number | null {
  if (!Number.isFinite(duration) || duration <= 0) return null;
  if (!Number.isFinite(currentTime) || currentTime <= 0) return 0;
  return clampStoryProgress(currentTime / duration);
}

export function smithStoryTimerProgress(elapsedMs: number, durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  return clampStoryProgress(elapsedMs / durationMs);
}

/** Slide 3 holds at 100% so the Start building CTA stays on screen. */
export function smithStoryShouldAutoAdvance(progress: number, slideIndex: number, lastIndex: number): boolean {
  return clampStoryProgress(progress) >= 1 && slideIndex < lastIndex;
}

export function smithStoryCanSyncVideo(options: {
  duration: number;
  currentTime: number;
  started: boolean;
  ended: boolean;
  paused: boolean;
  playbackBlocked: boolean;
}): boolean {
  if (options.playbackBlocked) return false;
  if (!Number.isFinite(options.duration) || options.duration <= 0) return false;
  if (options.ended || options.started) return true;
  if (options.paused && options.currentTime > 0) return true;
  return options.currentTime > 0;
}
