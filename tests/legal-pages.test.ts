import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function read(rel: string): string {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

describe('Public legal pages', () => {
  it('renders privacy and terms without requiring login', () => {
    const app = read('src/App.tsx');
    expect(app).toContain('legalPageKind(path)');
    expect(app).toContain('<LegalPage kind={legalKind} />');
    expect(app.indexOf('legalPageKind(path)')).toBeLessThan(app.indexOf("view === 'home'"));
  });

  it('names Genex and Lurk and covers Google Sign-In data on the privacy page', () => {
    const page = read('src/legal/LegalPage.tsx');
    expect(page).toContain('Privacy Policy');
    expect(page).toContain('Genex');
    expect(page).toContain('Lurk');
    expect(page).toContain('Zen');
    expect(page).toContain('Worter');
    expect(page).toContain('https://lurk-vibe.vercel.app');
    expect(page).toContain('Your name');
    expect(page).toContain('Your email address');
    expect(page).toContain('Your profile picture');
    expect(page).toContain('Create your Genex account');
    expect(page).toContain('Authenticate you');
    expect(page).toContain('Display your profile across Genex apps');
    expect(page).toContain('does not sell Google user data');
    expect(page).toContain('account deletion');
    expect(page).toContain('shared Genex account');
    expect(page).toContain('GENEX_CONTACT_EMAIL');
    expect(page).not.toMatch(/Gen X/);
    expect(read('src/legal/copy.ts')).toContain('dasgari769@gmail.com');
  });

  it('names Genex, Lurk, Zen, and Worter on the terms page', () => {
    const page = read('src/legal/LegalPage.tsx');
    expect(page).toContain('Terms of Service');
    expect(page).toContain('These Terms of Service govern your use of <strong>Genex</strong>');
    expect(page).toContain('Genex');
    expect(page).toContain('Lurk');
    expect(page).toContain('Zen');
    expect(page).toContain('Worter');
    expect(page).toContain('https://lurk-vibe.vercel.app');
    expect(page).toContain('shared Genex account');
    expect(page).not.toMatch(/Gen X/);
  });

  it('styles privacy and terms with the Genex green theme', () => {
    const css = read('src/index.css');
    const page = read('src/legal/LegalPage.tsx');
    expect(page).toContain('/genex-swirl.png');
    expect(page).toContain('legal-apps');
    expect(css).toContain('--legal-green: #0db14b');
    expect(css).toContain('--legal-green-bright: #2fd178');
    expect(css).toContain('.legal-apps span');
    expect(css).toContain('.legal-copy a { color: var(--legal-green-bright); }');
  });

  it('shows privacy and terms links only on the login page', () => {
    const home = read('src/components/HomeView.tsx');
    const login = read('src/auth/AuthPage.tsx');
    const footer = read('src/components/SiteFooter.tsx');
    const legal = read('src/legal/LegalPage.tsx');
    const workspace = read('src/components/WorkspaceView.tsx');
    const projects = read('src/components/ProjectsView.tsx');
    expect(home).not.toContain('SiteFooter');
    expect(home).not.toContain('/privacy');
    expect(home).not.toContain('/terms');
    expect(home).toContain('GNX Smith is here');
    expect(legal).not.toContain('SiteFooter');
    expect(workspace).not.toContain('/privacy');
    expect(workspace).not.toContain('/terms');
    expect(projects).not.toContain('/privacy');
    expect(projects).not.toContain('/terms');
    expect(login).toContain('<SiteFooter className="auth-footer" />');
    expect(footer).toContain('href="/privacy"');
    expect(footer).toContain('href="/terms"');
  });

  it('keeps the homepage public and does not send signed-out visitors to login', () => {
    const app = read('src/App.tsx');
    expect(app).toContain("onSignIn={() => openAuthPage('/')}");
    expect(app).not.toMatch(/if \(!user\)[^{]*openAuthPage/);
    expect(app).not.toContain("navigateTo('/login')");
    const home = read('src/components/HomeView.tsx');
    expect(home).toContain('What are we building today?');
    expect(home).toContain('What are we building today, ${username}?');
    expect(home).toContain('user?.displayName?.trim()');
    expect(home).not.toContain('The best AI for your work');
    expect(home).not.toContain('HOME_PUBLIC_DESCRIPTION');
    expect(home).not.toContain('Lurk is a Genex app published at');
    expect(home).toContain('placeholder="Describe your app..."');
    expect(home).not.toContain('Describe your app idea');
  });
});

describe('Google Search Console verification', () => {
  it('puts the exact verification meta tag in the initial HTML', () => {
    const tag =
      '<meta name="google-site-verification" content="Pc00V9G5eHKpqfe6Ki0GClrCkpQGBxHT2rSAVHSTnas" />';
    const html = read('index.html');
    expect(html).toContain(tag);
    expect(html.indexOf(tag)).toBeGreaterThan(html.indexOf('<head>'));
    expect(html.indexOf(tag)).toBeLessThan(html.indexOf('</head>'));
  });
});

describe('Search engine indexing files', () => {
  it('allows crawlers and points robots.txt at the public sitemap', () => {
    const robots = read('public/robots.txt');
    expect(robots).toContain('User-agent: *');
    expect(robots).toContain('Allow: /');
    expect(robots).toContain('Sitemap: https://lurk-vibe.vercel.app/sitemap.xml');
  });

  it('lists the homepage, privacy, and terms in the sitemap', () => {
    const sitemap = read('public/sitemap.xml');
    expect(sitemap).toContain('<loc>https://lurk-vibe.vercel.app/</loc>');
    expect(sitemap).toContain('<loc>https://lurk-vibe.vercel.app/privacy</loc>');
    expect(sitemap).toContain('<loc>https://lurk-vibe.vercel.app/terms</loc>');
  });

  it('sets a clean description, canonical URL, and Open Graph tags', () => {
    const html = read('index.html');
    expect(html).toContain(
      '<meta name="description" content="Lurk is a Genex app. Describe an app, site, tool, or game and Lurk builds it, tests it in a real browser, and helps you keep going." />'
    );
    expect(html).toContain('<link rel="canonical" href="https://lurk-vibe.vercel.app/" />');
    expect(html).toContain('<meta property="og:title" content="Lurk - Build apps, sites, tools and games" />');
    expect(html).toContain(
      '<meta property="og:description" content="Lurk is a Genex app. Describe an app, site, tool, or game and Lurk builds it, tests it in a real browser, and helps you keep going." />'
    );
    expect(html).toContain(
      '<meta name="google-site-verification" content="Pc00V9G5eHKpqfe6Ki0GClrCkpQGBxHT2rSAVHSTnas" />'
    );
  });
});

describe('Google OAuth proxy', () => {
  it('forwards the Vercel Google callback to the Render backend', () => {
    const vercel = JSON.parse(read('vercel.json')) as {
      rewrites: Array<{ source: string; destination: string }>;
    };
    expect(vercel.rewrites).toEqual(
      expect.arrayContaining([
        {
          source: '/api/genex/auth/google/callback',
          destination: 'https://lurk-backend-od55.onrender.com/api/genex/auth/google/callback',
        },
        {
          source: '/api/:path*',
          destination: 'https://lurk-backend-od55.onrender.com/api/:path*',
        },
      ])
    );
  });
});
