import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, X } from 'lucide-react';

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
  const [heroState, setHeroState] = useState<'loading' | 'ready' | 'missing'>('loading');
  const [muted, setMuted] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const slide = SMITH_INTRO_SLIDES[index] || SMITH_INTRO_SLIDES[0];
  const lastIndex = SMITH_INTRO_SLIDES.length - 1;
  const hasMedia = slide.media === 'video' || slide.media === 'banner';

  const goTo = useCallback((next: number) => {
    setIndex(Math.max(0, Math.min(lastIndex, next)));
  }, [lastIndex]);

  const goNext = useCallback(() => goTo(index + 1), [goTo, index]);
  const goPrev = useCallback(() => goTo(index - 1), [goTo, index]);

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
    video.setAttribute('playsinline', 'true');
    video.setAttribute('webkit-playsinline', 'true');
    if (slide.media === 'video') {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [muted, slide.media]);

  const onPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    pointerStart.current = { x: event.clientX, y: event.clientY };
    swiped.current = false;
  };

  const onPointerUp = (event: React.PointerEvent<HTMLElement>) => {
    const start = pointerStart.current;
    pointerStart.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < SWIPE_THRESHOLD || Math.abs(dx) < Math.abs(dy)) return;
    swiped.current = true;
    if (dx < 0) goNext();
    else goPrev();
  };

  const onHitClick = (direction: 'prev' | 'next') => {
    if (swiped.current) {
      swiped.current = false;
      return;
    }
    if (direction === 'prev') goPrev();
    else goNext();
  };

  const stopStoryNav = (event: React.SyntheticEvent) => {
    event.stopPropagation();
  };

  const toggleMute = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setMuted((current) => !current);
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
        className={`smith-intro-card smith-story-card ${hasMedia ? 'has-hero' : ''}`}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
      >
        <div className="smith-story-top">
          <div className="smith-story-progress" aria-hidden="true">
            {SMITH_INTRO_SLIDES.map((item, slideIndex) => (
              <span
                key={item.id}
                className={`smith-story-segment ${slideIndex < index ? 'done' : ''} ${slideIndex === index ? 'current' : ''}`}
              />
            ))}
          </div>
          <button type="button" className="smith-intro-close" onClick={onClose} aria-label="Close GNX Smith intro">
            <X size={18} />
          </button>
        </div>

        <button
          type="button"
          className="smith-story-hit smith-story-hit-prev"
          aria-label="Previous slide"
          onClick={() => onHitClick('prev')}
        />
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
              loop
              playsInline
              preload="auto"
              controls={false}
            />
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
            <button type="button" className="btn smith-intro-dismiss" onClick={onStartBuilding}>
              {slide.cta}
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
