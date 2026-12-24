import React, { useEffect } from 'react';
import { SiteFooter } from '../components/SiteFooter';
import { navigateTo } from '../auth/routing';
import {
  GENEX_CONTACT_EMAIL,
  GENEX_CONTACT_GITHUB,
  GENEX_PUBLIC_SITE,
  PRIVACY_TITLE,
  TERMS_TITLE,
} from './copy';

export type LegalPageKind = 'privacy' | 'terms';

interface LegalPageProps {
  kind: LegalPageKind;
}

function goHome(event: React.MouseEvent<HTMLAnchorElement>): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  navigateTo('/');
}

const PrivacyBody: React.FC = () => (
  <>
    <p>
      This Privacy Policy explains how <strong>Genex</strong> and <strong>Lurk</strong> collect, use, and
      protect information when you use Lurk, published at{' '}
      <a href={GENEX_PUBLIC_SITE}>https://lurk-vibe.vercel.app</a>.
    </p>

    <h2>Who we are</h2>
    <p>
      Lurk is a Genex application. Genex provides the shared account system used to sign in to Lurk and
      other Genex apps. This policy covers the Lurk website and the Genex sign-in flow that Lurk uses.
    </p>

    <h2>Google user data we collect</h2>
    <p>
      When you choose Google Sign-In, Genex and Lurk receive the Google account details needed to create
      and keep your account:
    </p>
    <ul>
      <li>Your name</li>
      <li>Your email address</li>
      <li>Your profile picture</li>
    </ul>
    <p>
      We request only the Google scopes for OpenID, email, and profile. We do not ask for access to Gmail,
      Google Drive, Calendar, Contacts, or other Google services.
    </p>

    <h2>How we use Google user data</h2>
    <p>We use the Google name, email address, and profile picture to:</p>
    <ul>
      <li>Create your Genex account</li>
      <li>Authenticate you when you sign in to Lurk or another Genex app</li>
      <li>Display your profile across Genex apps, including your name and profile picture</li>
    </ul>
    <p>
      We use this information only to provide sign-in and your Genex profile. We do not use Google user
      data for advertising.
    </p>

    <h2>We do not sell your data</h2>
    <p>
      Genex and Lurk do not sell Google user data or other personal information to third parties. We do
      not share it with data brokers. We share information only with the service providers required to
      run sign-in and hosting, such as Google for authentication and our hosting providers, and only as
      needed to operate the service.
    </p>

    <h2>Other information</h2>
    <p>
      If you use Lurk after signing in, we also store the projects and app data you create so you can
      open them later. Session cookies keep you signed in. You can browse the public Lurk homepage
      without creating an account.
    </p>

    <h2>Account and data deletion</h2>
    <p>
      You can ask us to delete your Genex / Lurk account and the personal data tied to it, including the
      Google name, email address, and profile picture stored for sign-in. Email{' '}
      <a href={`mailto:${GENEX_CONTACT_EMAIL}`}>{GENEX_CONTACT_EMAIL}</a> from the address on the account
      and ask for account deletion. We will delete the account data we control after we confirm the
      request.
    </p>

    <h2>Contact</h2>
    <p>
      For privacy questions, account deletion, or other requests, contact Genex and Lurk at{' '}
      <a href={`mailto:${GENEX_CONTACT_EMAIL}`}>{GENEX_CONTACT_EMAIL}</a> or through{' '}
      <a href={GENEX_CONTACT_GITHUB}>{GENEX_CONTACT_GITHUB}</a>.
    </p>
  </>
);

const TermsBody: React.FC = () => (
  <>
    <p>
      These Terms of Service govern your use of <strong>Lurk</strong>, a <strong>Genex</strong> app
      published at <a href={GENEX_PUBLIC_SITE}>https://lurk-vibe.vercel.app</a>. By using Lurk or signing in with
      a Genex account, you agree to these terms.
    </p>

    <h2>The service</h2>
    <p>
      Lurk lets you describe apps, sites, tools, and games and helps you build, preview, and keep those
      projects. Genex provides the shared sign-in used by Lurk and other Genex apps. Some features need
      an account. The public homepage, Privacy Policy, and these Terms stay available without signing in.
    </p>

    <h2>Accounts</h2>
    <p>
      You are responsible for the activity on your Genex account and for keeping access to the sign-in
      method you use, such as Google. Provide accurate account information and do not share your session
      with others.
    </p>

    <h2>Acceptable use</h2>
    <p>Use Lurk and Genex only in a lawful way. Do not:</p>
    <ul>
      <li>Break the law or harm other people</li>
      <li>Try to access accounts, projects, or systems that are not yours</li>
      <li>Disrupt, overload, or reverse engineer the service except as allowed by law</li>
      <li>Upload malware or use Lurk to build harmful or abusive software</li>
    </ul>

    <h2>Your projects</h2>
    <p>
      You keep the rights to the prompts and projects you create. You give Genex and Lurk permission to
      host, process, and display that content so the service can run. Do not submit content you do not
      have the right to use.
    </p>

    <h2>Availability</h2>
    <p>
      Lurk is provided as a free service. Features may change, pause, or stop. We work to keep the
      service available, but we do not promise uninterrupted or error-free operation.
    </p>

    <h2>Disclaimer</h2>
    <p>
      Lurk and Genex are provided as is. Generated code and previews can contain mistakes. Review
      anything you publish or rely on. To the extent allowed by law, Genex and Lurk are not liable for
      indirect or consequential damages from using the service.
    </p>

    <h2>Privacy</h2>
    <p>
      Our <a href="/privacy">Privacy Policy</a> explains how Genex and Lurk handle personal information,
      including Google user data used for sign-in.
    </p>

    <h2>Contact</h2>
    <p>
      Questions about these terms can be sent to{' '}
      <a href={`mailto:${GENEX_CONTACT_EMAIL}`}>{GENEX_CONTACT_EMAIL}</a> or{' '}
      <a href={GENEX_CONTACT_GITHUB}>{GENEX_CONTACT_GITHUB}</a>.
    </p>
  </>
);

export const LegalPage: React.FC<LegalPageProps> = ({ kind }) => {
  const title = kind === 'privacy' ? PRIVACY_TITLE : TERMS_TITLE;

  useEffect(() => {
    document.title = `${title} · Lurk / Genex`;
    window.scrollTo(0, 0);
    return () => {
      document.title = 'Lurk - Build apps, sites, tools and games';
    };
  }, [title]);

  return (
    <div className="legal-page">
      <header className="legal-topbar">
        <a href="/" className="legal-brand" onClick={goHome}>
          <img src="/lurk-icon.svg?v=4" alt="" width="28" height="28" />
          <span>Lurk</span>
        </a>
        <a href="/" className="legal-home-link" onClick={goHome}>
          Back to Lurk
        </a>
      </header>
      <main className="legal-main">
        <p className="legal-kicker">Genex · Lurk</p>
        <h1>{title}</h1>
        <p className="legal-updated">Last updated: 24 December 2026</p>
        <article className="legal-copy">{kind === 'privacy' ? <PrivacyBody /> : <TermsBody />}</article>
      </main>
      <SiteFooter className="legal-footer" />
    </div>
  );
};

export default LegalPage;
