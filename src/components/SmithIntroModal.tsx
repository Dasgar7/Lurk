import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import {
  SMITH_STORY_HOLD_MS,
  SMITH_STORY_SLIDE_MS,
  SMITH_STORY_VIDEO_FALLBACK_MS,
  smithStoryCanSyncVideo,
  smithStorySegmentFill,
  smithStoryShouldAutoAdvance,
  smithStoryTimerProgress,
  smithStoryVideoProgress,
} from '../utils/smithStoryProgress';

interface SmithIntroModalProps {
  onClose: () => void;
  onStartBuilding: () => void;
}

export interface SmithIntroSlide {
  id: string;
  kicker: string;
  title: string;
  copy: string;
  media: 'video' | 'banner' | 'emblem';
  cta?: string;
}

/** Official 16:9 GNX Smith banner served from public/gnx-smith-hero.png. */
export const SMITH_HERO_SRC = '/gnx-smith-hero.png';
export const SMITH_LAUNCH_SRC = '/gnx-smith-launch.mp4';

export const SMITH_INTRO_COPY =
  'We are introducing GNX Smith, our first, fastest and cheapest model. Good for everyday tasks and questions.';

export const SMITH_INTRO_SLIDES: SmithIntroSlide[] = [
  {
    id: 'launch',
    kicker: 'Introducing',
    title: 'GNX Smith',
    copy: SMITH_INTRO_COPY,
    media: 'video',
  },
  {
    id: 'banner',
    kicker: 'Everyday AI',
    title: 'Think. Create. Build.',
    copy: 'Fastest & cheapest model for everyday tasks and questions — Think. Create. Build.',
    media: 'banner',
  },
  {
    id: 'ready',
    kicker: 'Inside Lurk',
    title: 'Ready inside Lurk',
    copy: 'GNX Smith is ready when you are. Describe an idea and start building.',
    media: 'emblem',
    cta: 'Start building',
  },
];

const SWIPE_THRESHOLD = 42;

export const SmithIntroModal: React.FC<SmithIntroModalProps> = ({ onClose, onStartBuilding }) => {
  const [index, setIndex] = useState(0);
  const [slideEpoch, setSlideEpoch] = useState(0);
  const [heroState, setHeroState] = useState<'loading' | 'ready' | 'missing'>('loading');
  const [muted, setMuted] = useState(true);
  const [progress, setProgress] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  const [holdPaused, setHoldPaused] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const held = useRef(false);
  const holdTimer = useRef<number | null>(null);
  const pausedRef = useRef(false);
  const videoStartedRef = useRef(false);
  const playbackBlockedRef = useRef(false);
  const goNextRef = useRef<() => void>(() => undefined);
  const slide = SMITH_INTRO_SLIDES[index] || SMITH_INTRO_SLIDES[0];
  const lastIndex = SMITH_INTRO_SLIDES.length - 1;
  const hasMedia = slide.media === 'video' || slide.media === 'banner';
  const isVideoSlide = slide.media === 'video';
  const paused = userPaused || holdPaused;
  pausedRef.current = paused;

  const clearHoldTimer = () => {
    if (holdTimer.current != null) {
      window.clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  };

  const goTo = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(lastIndex, next));
    if (clamped === index) return;
    setIndex(clamped);
    setSlideEpoch((epoch) => epoch + 1);
    setProgress(0);
    setUserPaused(false);
    setHoldPaused(false);
    videoStartedRef.current = false;
    playbackBlockedRef.current = false;
  }, [index, lastIndex]);

  const goNext = useCallback(() => goTo(index + 1), [goTo, index]);
  const goPrev = useCallback(() => goTo(index - 1), [goTo, index]);
  goNextRef.current = goNext;

  const toggleUserPaused = useCallback(() => {
    setUserPaused((current) => !current);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowRight') goNext();
      if (event.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goNext, goPrev, onClose]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = muted;
    video.defaultMuted = true;
    video.playsInline = true;
    video.loop = false;
    video.setAttribute('playsinline', 'true');
    video.setAttribute('webkit-playsinline', 'true');
    if (slide.media === 'video') {
      if (paused) {
        video.pause();
      } else {
        void video.play().catch(() => {
          playbackBlockedRef.current = true;
        });
      }
    } else {
      video.pause();
    }
  }, [muted, paused, slide.media, slideEpoch]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || slide.media !== 'video') return;
    try {
      video.currentTime = 0;
    } catch {
      // Ignore seek errors before metadata is ready.
    }
  }, [slide.media, slideEpoch]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let elapsed = 0;
    let advanced = false;
    let latestProgress = 0;
    videoStartedRef.current = false;
    playbackBlockedRef.current = false;
    setProgress(0);

    const video = videoRef.current;
    const onPlaying = () => {
      videoStartedRef.current = true;
      playbackBlockedRef.current = false;
    };
    const onTimeUpdate = () => {
      const node = videoRef.current;
      if (!node || pausedRef.current) return;
      const synced = smithStoryVideoProgress(node.currentTime, node.duration);
      if (synced == null) return;
      latestProgress = node.ended ? 1 : synced;
      setProgress(latestProgress);
    };
    const onEnded = () => {
      latestProgress = 1;
      setProgress(1);
      if (!advanced && smithStoryShouldAutoAdvance(1, index, lastIndex)) {
        advanced = true;
        goNextRef.current();
      }
    };

    if (video && slide.media === 'video') {
      video.addEventListener('playing', onPlaying);
      video.addEventListener('timeupdate', onTimeUpdate);
      video.addEventListener('ended', onEnded);
    }

    const tick = (now: number) => {
      const dt = Math.max(0, now - last);
      last = now;
      const isPaused = pausedRef.current;
      if (!isPaused) elapsed += dt;

      let nextProgress = latestProgress;
      if (slide.media === 'video') {
        const node = videoRef.current;
        const duration = node?.duration ?? Number.NaN;
        const currentTime = node?.currentTime ?? 0;
        const canSync = Boolean(
          node &&
            smithStoryCanSyncVideo({
              duration,
              currentTime,
              started: videoStartedRef.current,
              ended: node.ended,
              paused: isPaused,
              playbackBlocked: playbackBlockedRef.current,
            })
        );
        if (canSync && node) {
          nextProgress = node.ended ? 1 : (smithStoryVideoProgress(currentTime, duration) ?? 0);
        } else {
          nextProgress = smithStoryTimerProgress(elapsed, SMITH_STORY_VIDEO_FALLBACK_MS);
        }
      } else {
        nextProgress = smithStoryTimerProgress(elapsed, SMITH_STORY_SLIDE_MS);
      }

      latestProgress = nextProgress;
      setProgress(nextProgress);

      if (!isPaused && smithStoryShouldAutoAdvance(nextProgress, index, lastIndex) && !advanced) {
        advanced = true;
        goNextRef.current();
        return;
      }

      if (!(index === lastIndex && nextProgress >= 1 && !isPaused)) {
        raf = window.requestAnimationFrame(tick);
      }
    };

    raf = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(raf);
      if (video) {
        video.removeEventListener('playing', onPlaying);
        video.removeEventListener('timeupdate', onTimeUpdate);
        video.removeEventListener('ended', onEnded);
      }
    };
  }, [index, lastIndex, slide.media, slideEpoch]);

  useEffect(() => {
    const releaseIfNeeded = () => {
      if (holdTimer.current == null && !held.current) return;
      if (held.current) swiped.current = true;
      releaseHold();
    };
    window.addEventListener('pointerup', releaseIfNeeded);
    window.addEventListener('pointercancel', releaseIfNeeded);
    return () => {
      window.removeEventListener('pointerup', releaseIfNeeded);
      window.removeEventListener('pointercancel', releaseIfNeeded);
      clearHoldTimer();
    };
  }, []);

  const releaseHold = () => {
    clearHoldTimer();
    if (held.current) {
      held.current = false;
      setHoldPaused(false);
    }
  };

  const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    pointerStart.current = { x: event.clientX, y: event.clientY };
    swiped.current = false;
    held.current = false;
    clearHoldTimer();
    event.currentTarget.setPointerCapture(event.pointerId);
    holdTimer.current = window.setTimeout(() => {
      held.current = true;
      setHoldPaused(true);
    }, SMITH_STORY_HOLD_MS);
  };

  const onPointerUp = (event: React.PointerEvent<HTMLElement>) => {
    const start = pointerStart.current;
    const wasHeld = held.current;
    pointerStart.current = null;
    releaseHold();
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) >= SWIPE_THRESHOLD && Math.abs(dx) >= Math.abs(dy)) {
      swiped.current = true;
      if (dx < 0) goNext();
      else goPrev();
      return;
    }
    if (wasHeld) {
      swiped.current = true;
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target?.closest('.smith-intro-close, .smith-intro-mute, .smith-intro-play, .smith-intro-dismiss')) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
    swiped.current = true;
    if (isVideoSlide) {
      if (ratio < 0.22) goPrev();
      else if (ratio > 0.78) goNext();
      else toggleUserPaused();
      return;
    }
    if (ratio < 0.34) goPrev();
    else goNext();
  };

  const onPointerCancel = () => {
    pointerStart.current = null;
    releaseHold();
  };

  const consumeStoryGesture = () => {
    if (swiped.current || held.current) {
      swiped.current = false;
      held.current = false;
      return true;
    }
    return false;
  };

  const onHitClick = (direction: 'prev' | 'next') => {
    if (consumeStoryGesture()) return;
    if (direction === 'prev') goPrev();
    else goNext();
  };

  const onCenterTap = () => {
    if (consumeStoryGesture()) return;
    if (isVideoSlide) toggleUserPaused();
  };

  const stopStoryNav = (event: React.SyntheticEvent) => {
    event.stopPropagation();
  };

  const toggleMute = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setMuted((current) => !current);
  };

  const togglePlayback = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    toggleUserPaused();
  };

  return (
    <div
      className="modal-layer smith-intro-layer"
      role="dialog"
      aria-modal="true"
      aria-labelledby="smith-intro-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className={`smith-intro-card smith-story-card ${hasMedia ? 'has-hero' : ''} ${isVideoSlide ? 'is-video' : ''} ${paused ? 'is-paused' : ''}`}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <div className="smith-story-progress" aria-hidden="true">
          {SMITH_INTRO_SLIDES.map((item, slideIndex) => {
            const fill = smithStorySegmentFill(slideIndex, index, progress);
            return (
              <span key={item.id} className="smith-story-segment">
                <span className="smith-story-segment-fill" style={{ width: `${fill * 100}%` }} />
              </span>
            );
          })}
        </div>
        <button
          type="button"
          className="smith-intro-close"
          onPointerDown={stopStoryNav}
          onPointerUp={stopStoryNav}
          onClick={onClose}
          aria-label="Close GNX Smith intro"
        >
          <X size={18} />
        </button>

        <button
          type="button"
          className="smith-story-hit smith-story-hit-prev"
          aria-label="Previous slide"
          onClick={() => onHitClick('prev')}
        />
        {isVideoSlide && (
          <button
            type="button"
            className="smith-story-hit smith-story-hit-pause"
            aria-label={paused ? 'Resume launch video' : 'Pause or resume launch video'}
            onClick={onCenterTap}
          />
        )}
        <button
          type="button"
          className="smith-story-hit smith-story-hit-next"
          aria-label="Next slide"
          onClick={() => onHitClick('next')}
        />

        {slide.media === 'video' && (
          <div className="smith-intro-hero smith-intro-video-wrap">
            <video
              ref={videoRef}
              className="smith-intro-video"
              src={SMITH_LAUNCH_SRC}
              poster={SMITH_HERO_SRC}
              autoPlay
              muted={muted}
              playsInline
              preload="auto"
              controls={false}
            />
            {paused && (
              <div className="smith-intro-paused-badge" aria-hidden="true">
                <Play size={22} />
              </div>
            )}
            <div className="smith-intro-video-controls">
              <button
                type="button"
                className="smith-intro-play"
                aria-label={paused ? 'Play launch video' : 'Pause launch video'}
                onPointerDown={stopStoryNav}
                onPointerUp={stopStoryNav}
                onClick={togglePlayback}
              >
                {userPaused || holdPaused ? <Play size={16} /> : <Pause size={16} />}
              </button>
              <button
                type="button"
                className="smith-intro-mute"
                aria-label={muted ? 'Unmute launch video' : 'Mute launch video'}
                onPointerDown={stopStoryNav}
                onPointerUp={stopStoryNav}
                onClick={toggleMute}
              >
                {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
            </div>
          </div>
        )}

        {slide.media === 'banner' && (
          <div className="smith-intro-hero">
            {heroState !== 'missing' && (
              <img
                src={SMITH_HERO_SRC}
                alt="GNX Smith, your AI assistant"
                width={1672}
                height={941}
                className={`smith-intro-hero-image ${heroState === 'ready' ? '' : 'is-pending'}`}
                onLoad={() => setHeroState('ready')}
                onError={() => setHeroState('missing')}
              />
            )}
            {heroState !== 'ready' && (
              <div className="smith-intro-hero-fallback" aria-hidden="true">
                <img src="/genex-swirl.png" alt="" width={72} height={72} className="smith-intro-emblem" />
              </div>
            )}
          </div>
        )}

        {slide.media === 'emblem' && (
          <div className="smith-story-emblem-wrap" aria-hidden="true">
            <img src="/genex-swirl.png" alt="" width={72} height={72} className="smith-intro-emblem" />
          </div>
        )}

        <div className="smith-intro-body">
          <p className="smith-intro-kicker">{slide.kicker}</p>
          <h2 id="smith-intro-title">{slide.title}</h2>
          <p className="smith-intro-copy">{slide.copy}</p>
          {slide.cta && (
            <button
              type="button"
              className="btn smith-intro-dismiss"
              onPointerDown={stopStoryNav}
              onPointerUp={stopStoryNav}
              onClick={onStartBuilding}
            >
              {slide.cta}
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
