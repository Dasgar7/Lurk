import React from 'react';

export const GnxPalGenerationCard: React.FC = () => (
  <div className="gnx-pal-generation-card" role="status" aria-label="GNX PAL is generating your image">
    <svg className="gnx-pal-scene" viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <circle className="gnx-pal-star" cx="60" cy="70" r="2" /><circle className="gnx-pal-star" cx="140" cy="40" r="1.6" />
      <circle className="gnx-pal-star" cx="230" cy="90" r="2" /><circle className="gnx-pal-star" cx="350" cy="60" r="1.8" />
      <circle className="gnx-pal-star" cx="30" cy="150" r="1.6" /><circle className="gnx-pal-star" cx="320" cy="150" r="1.4" />
      <circle className="gnx-pal-sun" cx="285" cy="190" r="32" /><path d="M70 130h54M88 144h64" />
      <path className="gnx-pal-fill" d="M-20 380L80 250L145 330L235 210L335 360L420 290V500H-20Z" />
      <path className="gnx-pal-fill" d="M-20 430C60 385 150 420 230 400S350 380 420 415V500H-20Z" />
      <path d="M40 450h80M160 444h100M290 456h70M70 470h60" opacity=".5" />
    </svg>
    <div className="gnx-pal-noise" /><div className="gnx-pal-scan" />
    <div className="gnx-pal-caption"><span className="gnx-pal-pulse" /> GNX PAL · Creating image</div>
    <style>{`
      .gnx-pal-generation-card{position:relative;width:min(100%,440px);aspect-ratio:4/5;overflow:hidden;border-radius:24px;background:#17171a;border:1px solid rgba(255,255,255,.1);isolation:isolate}
      .gnx-pal-scene{position:absolute;inset:0;width:100%;height:100%;stroke:#f5f5f5;fill:none;stroke-width:2;stroke-linejoin:round;stroke-linecap:round;filter:blur(12px);opacity:.35;transform:scale(1.07);animation:gnx-pal-focus 4.2s ease-in-out infinite}
      .gnx-pal-fill{fill:#f5f5f5;fill-opacity:.07}.gnx-pal-sun{fill:#f5f5f5;stroke:none;filter:drop-shadow(0 0 14px rgba(255,255,255,.3))}.gnx-pal-star{fill:#f5f5f5;stroke:none;opacity:.55}
      .gnx-pal-noise{position:absolute;inset:0;pointer-events:none;opacity:.28;background-image:url("data:image/svg+xml,%3Csvg viewBox='0 0 180 180' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.45'/%3E%3C/svg%3E");animation:gnx-pal-grain .35s steps(3) infinite}
      .gnx-pal-scan{position:absolute;left:0;right:0;height:2px;top:0;background:linear-gradient(90deg,transparent,#fff,transparent);box-shadow:0 0 24px 6px rgba(255,255,255,.28);animation:gnx-pal-scan 4.2s ease-in-out infinite}
      .gnx-pal-caption{position:absolute;left:16px;right:16px;bottom:16px;display:flex;align-items:center;gap:9px;color:rgba(255,255,255,.82);font:500 11px/1.2 ui-sans-serif,system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase}
      .gnx-pal-pulse{width:6px;height:6px;border-radius:50%;background:#fff;box-shadow:0 0 12px #fff;animation:gnx-pal-pulse 1.1s ease-in-out infinite}
      @keyframes gnx-pal-focus{0%,100%{filter:blur(14px);opacity:.25;transform:scale(1.07)}65%,85%{filter:blur(0);opacity:1;transform:scale(1)}}
      @keyframes gnx-pal-scan{0%{top:0;opacity:0}8%{opacity:1}88%{top:100%;opacity:.9}100%{top:100%;opacity:0}}
      @keyframes gnx-pal-grain{to{background-position:47px 31px}}@keyframes gnx-pal-pulse{50%{opacity:.25;transform:scale(.7)}}
      @media(prefers-reduced-motion:reduce){.gnx-pal-scene,.gnx-pal-noise,.gnx-pal-scan,.gnx-pal-pulse{animation:none}.gnx-pal-scene{filter:none;opacity:1;transform:none}}
    `}</style>
  </div>
);
