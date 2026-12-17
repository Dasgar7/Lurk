import type { ProjectSpec } from '../projects';
import { appCss, esc, htmlDoc, jsPrelude, topbar, type TemplateParts } from './shared';

function landingSite(spec: ProjectSpec): TemplateParts {
  const features = spec.features.slice(0, 4);
  const icons = ['✦', '◈', '◎', '↗'];
  const heroCopy = (() => {
    const p = spec.prompt.toLowerCase();
    if (/coffee|cafe|bakery|restaurant|food/.test(p)) return 'Freshly made, every single day.';
    if (/gym|fitness|yoga|training/.test(p)) return 'Stronger habits. Stronger you.';
    if (/salon|barber|spa|beauty/.test(p)) return 'Look good. Feel even better.';
    if (/clinic|dental|doctor|health/.test(p)) return 'Care that listens first.';
    if (/real estate|property|home/.test(p)) return 'Find a place that feels like yours.';
    return spec.tagline;
  })();
  const cta = (() => {
    const p = spec.prompt.toLowerCase();
    if (/coffee|cafe|bakery|restaurant|food/.test(p)) return 'Book a table';
    if (/gym|fitness|yoga/.test(p)) return 'Start your trial';
    if (/shop|store|product/.test(p)) return 'Shop now';
    return 'Get started';
  })();
  const html = htmlDoc(
    spec,
`<div class="site-wrap">
  <header class="site-nav">
    <a class="brand" href="#top" aria-label="${esc(spec.name)} home"><span class="brand-mark">${esc(spec.name.charAt(0).toUpperCase())}</span><span>${esc(spec.name)}</span></a>
    <nav class="site-links" aria-label="Main navigation">
      <a href="#features">Why us</a>
      <a href="#about">About</a>
      <a href="#contact">Contact</a>
    </nav>
    <div class="row">
      <button class="icon-btn" id="themeToggle" type="button" aria-label="Switch color theme">◐</button>
      <a class="btn btn-primary btn-sm nav-cta" href="#contact">${esc(cta)}</a>
    </div>
  </header>
  <main id="top">
    <section class="hero">
      <div class="hero-copy">
        <span class="pill">${esc(spec.name)} · ${esc(spec.features[0] || 'Made for people')}</span>
        <h1>${esc(heroCopy)}</h1>
        <p>${esc(spec.tagline)} Discover a simpler way to get what you need, with thoughtful details at every step.</p>
        <div class="row wrap hero-actions">
          <a class="btn btn-primary" href="#contact">${esc(cta)}</a>
          <a class="btn" href="#features">See what we offer</a>
        </div>
        <div class="trust-row"><span class="stars">★★★★★</span><span class="muted">Loved by early customers</span></div>
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="orb orb-a"></div><div class="orb orb-b"></div>
        <div class="glass-card main-card"><span class="glass-icon">${esc(spec.name.charAt(0).toUpperCase())}</span><b>${esc(spec.name)}</b><span>Made with care</span><div class="mini-line"></div><div class="mini-line short"></div></div>
        <div class="glass-card float-card"><b>4.9</b><span>Average rating</span></div>
        <div class="glass-card float-card second"><b>2 min</b><span>To get started</span></div>
      </div>
    </section>
    <section id="features" class="section">
      <div class="section-head"><span class="pill">Why ${esc(spec.name)}</span><h2>Everything you need, nothing you don't.</h2></div>
      <div class="feature-grid">
        ${features.map((f, i) => `<article class="feature-card"><div class="feature-icon">${icons[i % icons.length]}</div><h3>${esc(f)}</h3><p>${['Clear and simple from the first click, so you can move fast without guessing.', 'Works beautifully on your phone, tablet, and computer.', 'Thoughtful details that make every visit feel effortless.', 'Built to help you get real results without extra hassle.'][i % 4]}</p></article>`).join('')}
      </div>
    </section>
    <section id="about" class="section about-grid">
      <div>
        <span class="pill">Our story</span>
        <h2>Built around one idea: make it feel easy.</h2>
        <p class="muted">${esc(spec.name)} started with a simple goal — ${esc(spec.tagline.toLowerCase())} We believe great experiences should be clear, welcoming, and available to everyone.</p>
        <div class="stats-row">
          <div><b>250+</b><span>Happy customers</span></div>
          <div><b>4.9/5</b><span>Average rating</span></div>
          <div><b>24h</b><span>Reply time</span></div>
        </div>
      </div>
      <div class="quote-card card"><div class="quote-mark">“</div><p>${esc(quoteFor(spec))}</p><div class="row"><span class="avatar">${esc((spec.seed[0] || 'A').charAt(0).toUpperCase())}</span><div><b>${esc(spec.seed[0] || 'A happy customer')}</b><br><span class="muted">Verified customer</span></div></div></div>
    </section>
    <section id="contact" class="section contact-card card">
      <div>
        <span class="pill">Get in touch</span>
        <h2>Ready to ${esc(cta.toLowerCase())}?</h2>
        <p class="muted">Send a message and we will get back to you within one business day.</p>
        <div class="contact-points"><span>✉ hello@${esc(spec.name.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'lurkapp')}.example</span><span>◷ Mon–Sat, 9:00–18:00</span></div>
      </div>
      <form id="contactForm" class="contact-form">
        <input class="input" id="contactName" data-testid="contact-name" placeholder="Your name" required autocomplete="name">
        <input class="input" id="contactEmail" data-testid="contact-email" type="email" placeholder="Email address" required autocomplete="email">
        <textarea class="input" id="contactMessage" data-testid="contact-message" rows="4" placeholder="How can we help?" required></textarea>
        <button class="btn btn-primary" id="contactSubmit" type="submit">Send message</button>
        <p class="form-status muted" id="contactStatus" role="status"></p>
      </form>
    </section>
  </main>
  <footer class="site-footer"><span>© <span id="year"></span> ${esc(spec.name)}. All rights reserved.</span><span>Built with Lurk</span></footer>
</div>`,
    ''
  );
  const css = appCss(spec, `
.site-wrap { max-width: 1120px; margin: 0 auto; padding: 0 22px; }
.site-nav { position: sticky; top: 0; z-index: 30; display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 14px 0; background: var(--header); backdrop-filter: blur(16px); }
.site-links { display: flex; gap: 26px; font-size: 14px; font-weight: 600; }
.site-links a { color: var(--muted); text-decoration: none; }
.site-links a:hover { color: var(--text); }
.hero { display: grid; grid-template-columns: 1.05fr .95fr; align-items: center; gap: 40px; padding: 56px 0 72px; min-height: 560px; }
.hero-copy h1 { font-size: clamp(40px, 6.2vw, 72px); line-height: 1.02; letter-spacing: -0.055em; margin: 18px 0 18px; }
.hero-copy p { color: var(--muted); font-size: clamp(16px, 2vw, 19px); max-width: 52ch; margin: 0 0 26px; }
.hero-actions { margin-bottom: 24px; }
.hero-actions .btn { min-height: 50px; padding: 0 24px; font-size: 15px; }
.trust-row { display: flex; align-items: center; gap: 10px; font-size: 13px; }
.stars { color: #f59e0b; letter-spacing: 2px; }
.hero-art { position: relative; min-height: 400px; display: grid; place-items: center; }
.orb { position: absolute; border-radius: 50%; filter: blur(12px); opacity: .75; }
.orb-a { width: 250px; height: 250px; background: color-mix(in srgb, var(--primary) 55%, transparent); top: 10%; right: 6%; animation: drift 7s ease-in-out infinite alternate; }
.orb-b { width: 210px; height: 210px; background: color-mix(in srgb, var(--accent) 55%, transparent); bottom: 4%; left: 8%; animation: drift 8s ease-in-out infinite alternate-reverse; }
@keyframes drift { to { transform: translate(14px, -16px) scale(1.08); } }
.glass-card { position: relative; z-index: 2; background: color-mix(in srgb, var(--surface) 88%, transparent); border: 1px solid var(--border); border-radius: 24px; box-shadow: 0 34px 80px -36px rgba(0,0,0,.5); backdrop-filter: blur(16px); }
.main-card { width: min(300px, 80%); padding: 26px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 7px; }
.main-card .glass-icon { width: 64px; height: 64px; border-radius: 20px; display: grid; place-items: center; background: linear-gradient(135deg, var(--primary), var(--accent)); color: #fff; font-size: 28px; font-weight: 800; margin-bottom: 8px; }
.main-card b { font-size: 22px; letter-spacing: -0.03em; }
.main-card span { color: var(--muted); font-size: 13px; }
.mini-line { width: 82%; height: 9px; border-radius: 99px; background: var(--surface-2); margin-top: 12px; }
.mini-line.short { width: 55%; margin-top: 0; }
.float-card { position: absolute; z-index: 3; padding: 13px 16px; border-radius: 16px; display: flex; flex-direction: column; }
.float-card b { font-size: 20px; letter-spacing: -0.03em; }
.float-card span { color: var(--muted); font-size: 11px; font-weight: 600; }
.float-card:not(.second) { top: 12%; left: 0; }
.float-card.second { bottom: 9%; right: 0; }
.section { padding: 66px 0; }
.section-head { max-width: 620px; margin-bottom: 28px; }
.section-head h2, .about-grid h2, .contact-card h2 { font-size: clamp(28px, 4vw, 42px); line-height: 1.1; letter-spacing: -0.045em; margin: 14px 0 12px; }
.feature-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
.feature-card { padding: 20px; border-radius: 20px; background: var(--surface); border: 1px solid var(--border); transition: transform .18s ease, border-color .18s ease; }
.feature-card:hover { transform: translateY(-4px); border-color: color-mix(in srgb, var(--primary) 45%, var(--border)); }
.feature-icon { width: 44px; height: 44px; border-radius: 14px; display: grid; place-items: center; background: color-mix(in srgb, var(--primary) 13%, transparent); color: var(--primary); font-size: 21px; font-weight: 800; margin-bottom: 14px; }
.feature-card h3 { font-size: 16px; margin: 0 0 7px; letter-spacing: -0.02em; }
.feature-card p { color: var(--muted); font-size: 13.5px; margin: 0; }
.about-grid { display: grid; grid-template-columns: 1.1fr .9fr; gap: 40px; align-items: center; }
.about-grid p { font-size: 16px; }
.stats-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-top: 26px; }
.stats-row b { display: block; font-size: clamp(24px, 4vw, 34px); letter-spacing: -0.04em; }
.stats-row span { color: var(--muted); font-size: 12px; font-weight: 600; }
.quote-card { padding: 26px; position: relative; }
.quote-mark { font-size: 68px; line-height: .7; color: var(--primary); font-family: Georgia, serif; opacity: .5; margin-bottom: 6px; }
.quote-card p { font-size: 17px; line-height: 1.6; margin: 0 0 20px; }
.contact-card { display: grid; grid-template-columns: 1fr 1fr; gap: 36px; padding: clamp(22px, 4vw, 42px); margin-bottom: 48px; }
.contact-form { display: grid; gap: 10px; align-content: start; }
.contact-form textarea { resize: vertical; min-height: 116px; }
.contact-points { display: grid; gap: 8px; margin-top: 20px; font-size: 14px; color: var(--muted); }
.form-status { min-height: 22px; font-size: 13px; margin: 2px 0 0; color: var(--ok); font-weight: 600; }
.site-footer { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 22px 0 34px; border-top: 1px solid var(--border); color: var(--muted); font-size: 13px; }
@media (max-width: 900px) {
  .feature-grid { grid-template-columns: 1fr 1fr; }
  .hero { grid-template-columns: 1fr; padding-top: 34px; gap: 24px; min-height: 0; }
  .hero-art { min-height: 300px; }
  .about-grid { grid-template-columns: 1fr; gap: 24px; }
}
@media (max-width: 700px) {
  .site-wrap { padding: 0 16px; }
  .site-links { display: none; }
  .site-nav .nav-cta { display: none; }
  .hero { padding: 30px 0 46px; }
  .hero-art { min-height: 250px; }
  .main-card { width: 72%; padding: 20px; }
  .section { padding: 44px 0; }
  .feature-grid { grid-template-columns: 1fr; }
  .contact-card { grid-template-columns: 1fr; gap: 22px; }
  .stats-row { gap: 8px; }
}
`);
  const js = `${jsPrelude(spec)}
  $('#year').textContent = new Date().getFullYear();
  var form = $('#contactForm');
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var name = $('#contactName').value.trim();
    var email = $('#contactEmail').value.trim();
    var message = $('#contactMessage').value.trim();
    var status = $('#contactStatus');
    if (!name || !email || !message) { status.textContent = 'Please fill in all three fields.'; status.style.color = 'var(--danger)'; return; }
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) { status.textContent = 'Please enter a valid email address.'; status.style.color = 'var(--danger)'; return; }
    var saved = readStore('messages', []);
    saved.push({ id: uid(), name: name, email: email, message: message, at: Date.now() });
    writeStore('messages', saved);
    status.textContent = 'Thanks, ' + name + '! Your message was saved. We will get back to you soon.';
    status.style.color = 'var(--ok)';
    form.reset();
    toast('Message sent');
  });
  $$('.site-links a, .hero a[href^="#"]').forEach(function (link) {
    link.addEventListener('click', function (event) {
      var id = link.getAttribute('href').slice(1);
      var target = document.getElementById(id);
      if (target) { event.preventDefault(); target.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    });
  });
})();
`;
  return { html, css, js };
}

function quoteFor(spec: ProjectSpec): string {
  const p = spec.prompt.toLowerCase();
  if (/coffee|cafe|bakery|restaurant|food/.test(p)) return 'The atmosphere is warm, the food is fresh, and the service makes you feel at home. I will definitely be back.';
  if (/gym|fitness|yoga/.test(p)) return 'The plan is simple to follow and the progress is real. I feel stronger after just a few weeks.';
  if (/shop|store|product/.test(p)) return 'Ordering was easy, delivery was quick, and the quality was even better than I expected.';
  return 'Everything feels simple and thoughtful. It took minutes to get started, and the results speak for themselves.';
}

function portfolioSite(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="site-wrap">
  <header class="site-nav">
    <a class="brand" href="#top"><span class="brand-mark">${esc(spec.name.charAt(0).toUpperCase())}</span><span>${esc(spec.name)}</span></a>
    <nav class="site-links" aria-label="Portfolio navigation"><a href="#work">Work</a><a href="#about">About</a><a href="#contact">Contact</a></nav>
    <button class="icon-btn" id="themeToggle" type="button" aria-label="Switch color theme">◐</button>
  </header>
  <main id="top">
    <section class="hero">
      <span class="pill">Available for projects</span>
      <h1>Design that feels <span class="grad">human</span>, built to work.</h1>
      <p>${esc(spec.tagline)}</p>
      <div class="row wrap">
        <a class="btn btn-primary" href="#work">View my work</a>
        <a class="btn" href="#contact">Let's talk</a>
      </div>
    </section>
    <section id="work" class="section">
      <div class="section-head"><span class="pill">Selected work</span><h2>Projects I'm proud of</h2></div>
      <div class="work-grid" id="workGrid"></div>
    </section>
    <section id="about" class="section about-grid">
      <div class="card about-card">
        <span class="pill">About me</span>
        <h2>I turn ideas into clear, useful experiences.</h2>
        <p class="muted">I work with founders and small teams to shape products from the first sketch to the final launch. My focus is simple: make it easy to use, beautiful to look at, and ready to grow.</p>
        <div class="skills">
          <div class="skill"><div class="row"><span>Product design</span><span>95%</span></div><div class="bar"><div style="width:95%"></div></div></div>
          <div class="skill"><div class="row"><span>Web development</span><span>90%</span></div><div class="bar"><div style="width:90%"></div></div></div>
          <div class="skill"><div class="row"><span>Brand & motion</span><span>82%</span></div><div class="bar"><div style="width:82%"></div></div></div>
        </div>
      </div>
      <div class="card contact-card">
        <h2>Have a project in mind?</h2>
        <p class="muted">Tell me a little about it and I will reply within two working days.</p>
        <form id="contactForm">
          <input class="input" id="contactName" data-testid="contact-name" placeholder="Your name" required>
          <input class="input" id="contactEmail" data-testid="contact-email" type="email" placeholder="Email address" required>
          <textarea class="input" id="contactMessage" data-testid="contact-message" rows="4" placeholder="Project details" required></textarea>
          <button class="btn btn-primary" type="submit">Send inquiry</button>
          <p class="form-status muted" id="contactStatus" role="status"></p>
        </form>
      </div>
    </section>
  </main>
  <footer class="site-footer"><span>© <span id="year"></span> ${esc(spec.name)}</span><span>Built with Lurk</span></footer>
</div>`,
    ''
  );
  const css = appCss(spec, `
.site-wrap { max-width: 1080px; margin: 0 auto; padding: 0 22px; }
.site-nav { position: sticky; top: 0; z-index: 30; display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 14px 0; background: var(--header); backdrop-filter: blur(16px); }
.site-links { display: flex; gap: 24px; font-size: 14px; font-weight: 600; }
.site-links a { color: var(--muted); text-decoration: none; }
.hero { padding: 72px 0 64px; max-width: 850px; }
.hero h1 { font-size: clamp(42px, 7vw, 78px); line-height: 1.02; letter-spacing: -0.06em; margin: 18px 0; }
.grad { background: linear-gradient(120deg, var(--primary), var(--accent)); -webkit-background-clip: text; background-clip: text; color: transparent; }
.hero p { color: var(--muted); font-size: clamp(16px, 2vw, 19px); max-width: 55ch; margin-bottom: 26px; }
.hero .btn { min-height: 50px; padding: 0 24px; }
.section { padding: 52px 0; }
.section-head { margin-bottom: 24px; }
.section-head h2, .about-card h2, .contact-card h2 { font-size: clamp(26px, 4vw, 38px); letter-spacing: -0.04em; margin: 14px 0 10px; line-height: 1.12; }
.work-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
.work-card { overflow: hidden; padding: 0; text-align: left; border: 1px solid var(--border); display: flex; flex-direction: column; transition: transform .18s ease; }
.work-card:hover { transform: translateY(-4px); }
.work-art { height: 170px; display: grid; place-items: center; font-size: 54px; background: linear-gradient(135deg, color-mix(in srgb, var(--primary) 26%, var(--surface-2)), color-mix(in srgb, var(--accent) 22%, var(--surface-2))); }
.work-body { padding: 16px; }
.work-body h3 { margin: 0 0 5px; font-size: 18px; letter-spacing: -0.02em; }
.work-body p { margin: 0 0 10px; color: var(--muted); font-size: 13px; }
.work-tag { font-size: 11px; font-weight: 700; color: var(--primary); text-transform: uppercase; letter-spacing: .08em; }
.about-grid { display: grid; grid-template-columns: 1.1fr .9fr; gap: 16px; align-items: start; }
.about-card, .contact-card { padding: 26px; }
.about-card p { font-size: 15px; line-height: 1.7; }
.skills { display: grid; gap: 14px; margin-top: 24px; }
.skill .row { justify-content: space-between; font-size: 13px; font-weight: 650; margin-bottom: 6px; }
.bar { height: 8px; border-radius: 99px; background: var(--surface-2); overflow: hidden; }
.bar div { height: 100%; border-radius: 99px; background: linear-gradient(90deg, var(--primary), var(--accent)); }
.contact-card form { display: grid; gap: 10px; }
.contact-card textarea { resize: vertical; }
.form-status { min-height: 20px; font-size: 13px; margin: 0; color: var(--ok); font-weight: 600; }
.site-footer { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 22px 0 34px; border-top: 1px solid var(--border); color: var(--muted); font-size: 13px; margin-top: 30px; }
@media (max-width: 820px) {
  .work-grid { grid-template-columns: 1fr 1fr; }
  .about-grid { grid-template-columns: 1fr; }
}
@media (max-width: 620px) {
  .site-wrap { padding: 0 16px; }
  .site-links { display: none; }
  .hero { padding: 44px 0 36px; }
  .work-grid { grid-template-columns: 1fr; }
  .about-card, .contact-card { padding: 20px; }
}
`);
  const js = `${jsPrelude(spec)}
  $('#year').textContent = new Date().getFullYear();
  var projects = ${JSON.stringify(spec.seed)};
  var icons = ['✦', '◈', '◎', '↗', '❖', '◇'];
  var categories = ['Product', 'Brand', 'Web'];
  $('#workGrid').innerHTML = projects.concat(['Lumen Dashboard', 'North Studio']).slice(0, 6).map(function (name, i) {
    return '<article class="card work-card" data-testid="work-item"><div class="work-art" aria-hidden="true">' + icons[i % icons.length] + '</div><div class="work-body"><span class="work-tag">' + categories[i % 3] + '</span><h3>' + esc(name) + '</h3><p>' + esc(['A calm, focused experience built for daily use.', 'A bold identity that stays clear on every screen.', 'A fast site that turns visitors into customers.'][i % 3]) + '</p></div></article>';
  }).join('');
  $('#contactForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var name = $('#contactName').value.trim();
    var email = $('#contactEmail').value.trim();
    var message = $('#contactMessage').value.trim();
    var status = $('#contactStatus');
    if (!name || !email || !message) { status.textContent = 'Please fill in every field.'; status.style.color = 'var(--danger)'; return; }
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) { status.textContent = 'Please enter a valid email.'; status.style.color = 'var(--danger)'; return; }
    var saved = readStore('inquiries', []);
    saved.push({ id: uid(), name: name, email: email, message: message, at: Date.now() });
    writeStore('inquiries', saved);
    status.textContent = 'Thanks, ' + name + '! Your inquiry was saved and I will reply soon.';
    status.style.color = 'var(--ok)';
    event.target.reset();
    toast('Inquiry sent');
  });
})();
`;
  return { html, css, js };
}

function storeSite(spec: ProjectSpec): TemplateParts {
  const html = htmlDoc(
    spec,
`<div class="site-wrap">
  <header class="site-nav">
    <a class="brand" href="#top"><span class="brand-mark">${esc(spec.name.charAt(0).toUpperCase())}</span><span>${esc(spec.name)}</span></a>
    <div class="row">
      <button class="icon-btn" id="themeToggle" type="button" aria-label="Switch color theme">◐</button>
      <button class="btn btn-primary btn-sm cart-btn" id="cartOpen" data-testid="cart-open" type="button">Cart <span class="cart-count" id="cartCount" data-testid="cart-count">0</span></button>
    </div>
  </header>
  <main id="top">
    <section class="store-hero">
      <div>
        <span class="pill">Free shipping over $50</span>
        <h1>Everyday things you will actually love.</h1>
        <p>${esc(spec.tagline)} Small-batch quality, fair prices, and an order flow that takes seconds.</p>
        <a class="btn btn-primary" href="#shop">Shop the collection</a>
      </div>
      <div class="hero-banner" aria-hidden="true"><span>${esc(spec.seed[0] || 'New arrivals')}</span><b>New season</b><i>Fresh picks, made to last.</i></div>
    </section>
    <section id="shop" class="section">
      <div class="shop-head"><div><span class="pill">Shop</span><h2>Featured products</h2></div><div class="row wrap" id="categoryRow"></div></div>
      <div class="product-grid" id="productGrid"></div>
    </section>
  </main>
  <aside class="cart-drawer" id="cartDrawer" aria-label="Shopping cart" hidden>
    <div class="cart-backdrop" data-close-cart="1"></div>
    <section class="cart-panel card">
      <div class="row cart-top"><h2>Your cart</h2><button class="icon-btn" id="cartClose" type="button" aria-label="Close cart">×</button></div>
      <div id="cartItems" class="cart-items"></div>
      <div class="cart-summary"><div class="row"><span>Subtotal</span><b id="cartSubtotal">$0.00</b></div><p class="muted">Shipping is free on orders over $50.</p><button class="btn btn-primary cart-checkout" id="orderBtn" data-testid="order" type="button">Place order</button></div>
    </section>
  </aside>
  <div class="checkout-success" id="orderSuccess" hidden>
    <div class="card success-card"><div class="success-icon">✓</div><h2>Order received!</h2><p class="muted" id="successText">Thank you for your order.</p><button class="btn btn-primary" id="successDone" type="button">Keep shopping</button></div>
  </div>
  <footer class="site-footer"><span>© <span id="year"></span> ${esc(spec.name)}</span><span>Built with Lurk</span></footer>
</div>`,
    ''
  );
  const css = appCss(spec, `
.site-wrap { max-width: 1120px; margin: 0 auto; padding: 0 22px; }
.site-nav { position: sticky; top: 0; z-index: 30; display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 14px 0; background: var(--header); backdrop-filter: blur(16px); }
.cart-btn { min-height: 40px; }
.cart-count { display: inline-grid; place-items: center; min-width: 22px; height: 22px; padding: 0 5px; border-radius: 999px; background: rgba(255,255,255,.24); font-size: 12px; font-weight: 800; }
.store-hero { display: grid; grid-template-columns: 1.1fr .9fr; gap: 34px; align-items: center; padding: 48px 0 56px; }
.store-hero h1 { font-size: clamp(38px, 6vw, 66px); line-height: 1.03; letter-spacing: -0.055em; margin: 16px 0; }
.store-hero p { color: var(--muted); font-size: 17px; max-width: 48ch; margin-bottom: 24px; }
.store-hero .btn { min-height: 50px; padding: 0 24px; }
.hero-banner { min-height: 300px; border-radius: 28px; background: linear-gradient(140deg, var(--primary), var(--accent)); color: #fff; padding: 28px; display: flex; flex-direction: column; justify-content: flex-end; box-shadow: 0 36px 80px -36px var(--primary); position: relative; overflow: hidden; }
.hero-banner::before { content: ''; position: absolute; width: 220px; height: 220px; border-radius: 50%; background: rgba(255,255,255,.16); top: -60px; right: -50px; }
.hero-banner b { font-size: 34px; letter-spacing: -0.04em; line-height: 1.05; margin: 6px 0; }
.hero-banner span { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .12em; opacity: .85; }
.hero-banner i { font-style: normal; opacity: .88; font-size: 14px; }
.section { padding: 40px 0 60px; }
.shop-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-bottom: 20px; flex-wrap: wrap; }
.shop-head h2 { margin: 10px 0 0; font-size: clamp(26px, 4vw, 36px); letter-spacing: -0.04em; }
.cat-btn { min-height: 36px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface); font-size: 13px; font-weight: 650; }
.cat-btn.active { background: var(--primary); border-color: transparent; color: #fff; }
.product-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
.product-card { display: flex; flex-direction: column; overflow: hidden; transition: transform .18s ease; }
.product-card:hover { transform: translateY(-3px); }
.product-art { height: 160px; display: grid; place-items: center; font-size: 58px; background: linear-gradient(135deg, color-mix(in srgb, var(--primary) 18%, var(--surface-2)), color-mix(in srgb, var(--accent) 16%, var(--surface-2))); position: relative; }
.product-badge { position: absolute; top: 10px; left: 10px; background: var(--surface); color: var(--primary); font-size: 10px; font-weight: 800; padding: 4px 8px; border-radius: 999px; text-transform: uppercase; letter-spacing: .06em; }
.product-body { padding: 14px; display: flex; flex-direction: column; gap: 6px; flex: 1; }
.product-body h3 { margin: 0; font-size: 16px; letter-spacing: -0.015em; }
.product-body p { margin: 0; color: var(--muted); font-size: 12.5px; flex: 1; }
.product-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 8px; }
.product-price { font-size: 18px; font-weight: 800; letter-spacing: -0.03em; }
.cart-drawer[hidden], .checkout-success[hidden] { display: none; }
.cart-drawer { position: fixed; inset: 0; z-index: 80; }
.cart-backdrop { position: absolute; inset: 0; background: rgba(0,0,0,.45); }
.cart-panel { position: absolute; top: 0; right: 0; height: 100%; width: min(400px, 92vw); border-radius: 22px 0 0 22px; padding: 18px; display: flex; flex-direction: column; background: var(--surface); }
.cart-top { justify-content: space-between; margin-bottom: 12px; }
.cart-top h2 { margin: 0; font-size: 20px; }
.cart-items { flex: 1; overflow: auto; display: grid; gap: 8px; align-content: start; }
.cart-item { display: flex; align-items: center; gap: 10px; padding: 10px; border-radius: 13px; background: var(--surface-2); }
.cart-item .thumb { width: 42px; height: 42px; border-radius: 11px; background: var(--surface); display: grid; place-items: center; font-size: 22px; flex: none; }
.cart-item .info { flex: 1; min-width: 0; }
.cart-item b { display: block; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cart-item span { font-size: 12px; color: var(--muted); }
.qty { display: inline-flex; align-items: center; gap: 4px; }
.qty button { width: 28px; height: 28px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface); font-weight: 800; }
.qty b { min-width: 16px; text-align: center; font-size: 13px; }
.cart-summary { border-top: 1px solid var(--border); padding-top: 14px; margin-top: 10px; }
.cart-summary .row { justify-content: space-between; font-size: 16px; }
.cart-summary p { font-size: 12px; margin: 6px 0 12px; }
.cart-checkout { width: 100%; }
.checkout-success { position: fixed; inset: 0; z-index: 90; background: rgba(0,0,0,.5); display: grid; place-items: center; padding: 16px; }
.success-card { padding: 30px; text-align: center; max-width: 390px; width: 100%; }
.success-icon { width: 58px; height: 58px; border-radius: 50%; background: color-mix(in srgb, var(--ok) 16%, transparent); color: var(--ok); display: grid; place-items: center; font-size: 28px; font-weight: 800; margin: 0 auto 12px; }
.success-card h2 { margin: 0 0 8px; }
.site-footer { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 22px 0 34px; border-top: 1px solid var(--border); color: var(--muted); font-size: 13px; }
@media (max-width: 820px) { .product-grid { grid-template-columns: 1fr 1fr; } .store-hero { grid-template-columns: 1fr; gap: 22px; } .hero-banner { min-height: 220px; } }
@media (max-width: 560px) {
  .site-wrap { padding: 0 16px; }
  .product-grid { grid-template-columns: 1fr; }
  .store-hero { padding: 30px 0 36px; }
  .product-art { height: 130px; }
}
`);
  const js = `${jsPrelude(spec)}
  $('#year').textContent = new Date().getFullYear();
  var seed = ${JSON.stringify(spec.seed)};
  var productNames = seed.concat(['Canvas Backpack', 'Glass Bottle', 'Notebook Set', 'Wool Blanket', 'Ceramic Vase', 'Travel Cup']).slice(0, 6);
  var emojis = ['👜', '☕', '💡', '🎒', '🫙', '📒'];
  var productCats = ['Home', 'Office', 'Favorites'];
  var products = productNames.map(function (name, i) {
    return { id: 'p' + i, name: name, price: [24, 18, 36, 42, 16, 28][i % 6], emoji: emojis[i % emojis.length], category: productCats[i % 3], desc: ['Made from durable, everyday materials.', 'A simple addition to your daily routine.', 'Designed to look good and last.', 'Small-batch quality with a clean finish.', 'Easy to carry, easy to love.', 'A thoughtful gift for someone special.'][i % 6], badge: i === 0 ? 'Popular' : (i === 3 ? 'New' : '') };
  });
  var cart = readStore('cart', {});
  var activeCat = 'All';
  function saveCart() { writeStore('cart', cart); }
  function cartCount() { return Object.keys(cart).reduce(function (s, id) { return s + cart[id]; }, 0); }
  function cartTotal() { return Object.keys(cart).reduce(function (s, id) { var p = products.find(function (x) { return x.id === id; }); return s + (p ? p.price * cart[id] : 0); }, 0); }
  function renderCart() {
    $('#cartCount').textContent = cartCount();
    var ids = Object.keys(cart).filter(function (id) { return cart[id] > 0; });
    var items = $('#cartItems');
    if (!ids.length) {
      items.innerHTML = '<div class="empty">Your cart is empty. Add something you like!</div>';
    } else {
      items.innerHTML = ids.map(function (id) {
        var p = products.find(function (x) { return x.id === id; });
        if (!p) return '';
        return '<div class="cart-item"><div class="thumb">' + p.emoji + '</div><div class="info"><b>' + esc(p.name) + '</b><span>$' + p.price.toFixed(2) + '</span></div><div class="qty"><button type="button" data-dec="' + p.id + '" aria-label="Decrease quantity">−</button><b>' + cart[id] + '</b><button type="button" data-inc="' + p.id + '" aria-label="Increase quantity">+</button></div></div>';
      }).join('');
    }
    $('#cartSubtotal').textContent = '$' + cartTotal().toFixed(2);
  }
  function renderProducts() {
    var visible = products.filter(function (p) { return activeCat === 'All' || p.category === activeCat; });
    $('#productGrid').innerHTML = visible.map(function (p) {
      return '<article class="card product-card" data-testid="product-card"><div class="product-art" aria-hidden="true">' + p.emoji + (p.badge ? '<span class="product-badge">' + esc(p.badge) + '</span>' : '') + '</div><div class="product-body"><span class="work-tag" style="color:var(--primary);font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.08em">' + esc(p.category) + '</span><h3>' + esc(p.name) + '</h3><p>' + esc(p.desc) + '</p><div class="product-foot"><span class="product-price">$' + p.price.toFixed(2) + '</span><button class="btn btn-primary btn-sm" type="button" data-testid="product-add" data-add="' + p.id + '">Add</button></div></div></article>';
    }).join('');
  }
  $('#categoryRow').innerHTML = ['All'].concat(productCats).map(function (c) { return '<button type="button" class="cat-btn' + (c === 'All' ? ' active' : '') + '" data-cat="' + c + '">' + c + '</button>'; }).join('');
  function openCart() { $('#cartDrawer').hidden = false; }
  function closeCart() { $('#cartDrawer').hidden = true; }
  function addToCart(id) {
    cart[id] = (cart[id] || 0) + 1;
    saveCart();
    renderCart();
    toast('Added to cart');
  }
  $('#productGrid').addEventListener('click', function (event) {
    var btn = event.target.closest('[data-add]');
    if (btn) addToCart(btn.getAttribute('data-add'));
  });
  $('#categoryRow').addEventListener('click', function (event) {
    var btn = event.target.closest('.cat-btn');
    if (!btn) return;
    activeCat = btn.getAttribute('data-cat');
    $$('.cat-btn').forEach(function (b) { b.classList.toggle('active', b === btn); });
    renderProducts();
  });
  $('#cartOpen').addEventListener('click', openCart);
  $('#cartClose').addEventListener('click', closeCart);
  $('#cartDrawer').addEventListener('click', function (event) {
    if (event.target.closest('[data-close-cart]')) { closeCart(); return; }
    var inc = event.target.closest('[data-inc]');
    var dec = event.target.closest('[data-dec]');
    if (inc) { var iid = inc.getAttribute('data-inc'); cart[iid] = (cart[iid] || 0) + 1; saveCart(); renderCart(); }
    if (dec) { var did = dec.getAttribute('data-dec'); cart[did] = (cart[did] || 1) - 1; if (cart[did] <= 0) delete cart[did]; saveCart(); renderCart(); }
  });
  $('#orderBtn').addEventListener('click', function () {
    if (!cartCount()) { toast('Your cart is empty'); return; }
    var total = cartTotal();
    $('#successText').textContent = 'Thank you for your order of $' + total.toFixed(2) + '. This demo store saved your order locally.';
    cart = {};
    saveCart();
    renderCart();
    closeCart();
    $('#orderSuccess').hidden = false;
  });
  $('#successDone').addEventListener('click', function () { $('#orderSuccess').hidden = true; });
  renderProducts();
  renderCart();
})();
`;
  return { html, css, js };
}

export function buildSiteTemplate(spec: ProjectSpec): TemplateParts {
  switch (spec.archetype) {
    case 'portfolio': return portfolioSite(spec);
    case 'store': return storeSite(spec);
    default: return landingSite(spec);
  }
}
