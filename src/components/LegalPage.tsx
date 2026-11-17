import React, { useEffect } from 'react';
import { ArrowLeft, ShieldCheck, FileText } from 'lucide-react';

type LegalPageProps = { type: 'privacy' | 'terms' };

const updated = 'November 17, 2026';

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section>
    <h2 className="mb-2 text-lg font-semibold text-white">{title}</h2>
    <div className="space-y-3">{children}</div>
  </section>
);

export const LegalPage: React.FC<LegalPageProps> = ({ type }) => {
  const privacy = type === 'privacy';

  // The main app intentionally locks document scrolling. Legal pages are
  // standalone documents, so temporarily release that lock while mounted.
  useEffect(() => {
    const elements = [document.documentElement, document.body, document.getElementById('root')].filter(Boolean) as HTMLElement[];
    const previous = elements.map((element) => ({
      element,
      overflow: element.style.overflow,
      overflowY: element.style.overflowY,
      height: element.style.height,
    }));

    elements.forEach((element) => {
      element.style.overflow = 'auto';
      element.style.overflowY = 'auto';
      element.style.height = '100%';
    });

    return () => {
      previous.forEach(({ element, overflow, overflowY, height }) => {
        element.style.overflow = overflow;
        element.style.overflowY = overflowY;
        element.style.height = height;
      });
    };
  }, []);
  return (
    <div className="fixed inset-0 z-[120] h-[100dvh] w-full overflow-x-hidden overflow-y-scroll touch-scroll bg-[#09090B] text-white" style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y', overscrollBehaviorY: 'contain' }}>
      <header className="sticky top-0 z-10 border-b border-white/10 bg-[#09090B]/95 px-5 py-4 backdrop-blur sm:px-8">
        <div className="mx-auto flex max-w-3xl items-center justify-between">
          <a href="/" className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white">
            <ArrowLeft className="h-4 w-4" /> Back to Lurk
          </a>
          <span className="text-sm font-semibold tracking-wide">Genex</span>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
        <div className="mb-8 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-zinc-200">
          {privacy ? <ShieldCheck className="h-6 w-6" /> : <FileText className="h-6 w-6" />}
        </div>
        <p className="mb-3 text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">Genex · Lurk</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{privacy ? 'Privacy Policy' : 'Terms of Use'}</h1>
        <p className="mt-3 text-sm text-zinc-500">Last updated: {updated}</p>

        {privacy ? (
          <div className="mt-10 space-y-8 text-[15px] leading-7 text-zinc-300">
            <p>This Privacy Policy describes how Genex ("Genex", "we", "us", or "our") handles information in connection with Lurk, our AI-assisted project creation app, website, and related features (the "Service"). It applies when you visit or use the Service.</p>
            <Section title="1. Information you choose to provide">
              <p>We may process information you submit or provide, such as account and sign-in details, prompts, chat messages, project names and files, code, uploaded assets, settings, feedback, and messages sent to us. Please do not place passwords, payment card details, government identifiers, or other highly sensitive information in prompts or project files.</p>
              <p>Some information is needed for a feature to work. If you choose not to provide it, that feature may not be available.</p>
            </Section>
            <Section title="2. Information handled automatically">
              <p>The Service and the providers that help run it may process technical information such as device and browser type, operating system, approximate network information, diagnostic events, error reports, and basic usage events. The exact information depends on the feature and the technical services active at the time.</p>
            </Section>
            <Section title="3. How information is used">
              <p>Information may be used to provide sign-in, operate the app, create and save projects, respond to prompts, maintain features, troubleshoot errors, protect the Service and its users, prevent misuse, and communicate important service or policy changes.</p>
            </Section>
            <Section title="4. AI features and external model providers">
              <p>When you use an AI feature, the prompt, relevant conversation, and project context needed to fulfil your request may be sent to the AI model provider selected for that request. The provider processes that information under its own terms and privacy policy. Different models may be operated by different providers, and their data practices can differ.</p>
              <p>Do not submit information to an AI feature unless you are comfortable with it being processed by the provider selected for that feature. Review the provider's privacy information before using a third-party model.</p>
            </Section>
            <Section title="5. Hosting and other service providers">
              <p>Genex may use third-party providers for hosting, authentication, storage, diagnostics, and app delivery. Those providers may process information on our behalf to provide their services. Their own privacy terms may also apply to your direct use of their products.</p>
            </Section>
            <Section title="6. How information may be shared">
              <p>We do not sell your personal information. We may share information with providers that help operate the Service, when you ask us to connect to another service, when required by law or valid legal process, or when reasonably necessary to protect the rights, safety, and security of users, Genex, or others.</p>
            </Section>
            <Section title="7. Storage, retention, and security">
              <p>Information may be stored on your device and on systems operated by Genex or its service providers, depending on the feature. We keep information for as long as reasonably needed to provide the Service, maintain security, resolve disputes, and meet applicable legal obligations. Specific retention periods may vary by provider and data type.</p>
              <p>We use reasonable safeguards designed to protect information. No website, app, or storage system can be guaranteed completely secure, so please use care when deciding what to submit.</p>
            </Section>
            <Section title="8. Your choices and requests">
              <p>You can control what you submit and which AI features you choose to use. You can stop using the Service at any time. You may request access to, correction of, or deletion of personal information by contacting Genex through its official support channel. We may need to verify a request and may retain information where the law permits or requires it.</p>
            </Section>
            <Section title="9. Children and age requirements">
              <p>The Service and individual third-party providers may have age limits or require parent or guardian permission. You must follow the age and consent requirements that apply where you live and for each provider you use. Genex does not ask you to submit more personal information than is reasonably needed to use a feature.</p>
            </Section>
            <Section title="10. International processing">
              <p>Genex and its providers may process or store information in countries other than the country where you live. Privacy protections and legal requirements may differ between countries.</p>
            </Section>
            <Section title="11. Changes to this policy">
              <p>We may update this Privacy Policy when the Service or its data practices change. The updated version will be posted on this page with a revised date. If a change is significant, we will take additional steps to notify users when required.</p>
            </Section>
            <Section title="12. Contact">
              <p>For questions or privacy requests, contact the Genex team through the official support channel published with Lurk. We will update this section if a dedicated privacy contact address becomes available.</p>
            </Section>
          </div>
        ) : (
          <div className="mt-10 space-y-8 text-[15px] leading-7 text-zinc-300">
            <p>These Terms of Use ("Terms") govern your access to and use of Lurk, an AI-assisted project creation app and related services (the "Service"), provided by Genex ("Genex", "we", "us", or "our"). By accessing or using Lurk, you agree to these Terms. If you do not agree, do not use the Service.</p>
            <Section title="1. Eligibility">
              <p>You may use the Service only if you are legally able to agree to these Terms and meet the age, consent, and eligibility requirements that apply in your location and to any third-party service you use through Lurk. If parent or guardian permission is required, you must obtain it before using the relevant feature.</p>
            </Section>
            <Section title="2. Your account">
              <p>You are responsible for providing accurate sign-in information where requested, protecting access to your account, and promptly telling us through the official support channel if you believe your account has been accessed without permission. You are responsible for activity carried out through your account, except where applicable law says otherwise.</p>
            </Section>
            <Section title="3. The Service">
              <p>Lurk provides tools to create, edit, organize, and preview software projects with the help of AI models and other integrated services. Features, model availability, usage limits, and integrations may change. We do not promise that every feature or model will always be available, uninterrupted, or error-free.</p>
            </Section>
            <Section title="4. Your content and permissions">
              <p>You retain any rights you hold in the prompts, messages, code, files, images, and other material you submit ("User Content"). You are responsible for User Content and must have the rights and permissions needed to submit it and allow it to be processed to provide the features you request.</p>
              <p>You give Genex and the providers used to operate the features you select permission to host, process, transmit, and display User Content only as reasonably necessary to provide, secure, and maintain the Service and fulfil your requests.</p>
            </Section>
            <Section title="5. AI-generated results">
              <p>AI-generated code, text, designs, and other results may be inaccurate, incomplete, insecure, or similar to material generated for other users. AI output is provided as a starting point, not as professional, legal, financial, security, or other expert advice.</p>
              <p>You must review, test, and secure generated projects before using, sharing, deploying, or relying on them. You are responsible for checking licences, permissions, dependencies, secrets, and security issues in any project you publish.</p>
            </Section>
            <Section title="6. Acceptable use">
              <p>You agree not to use Lurk to violate laws or others' rights; upload content you are not allowed to use; distribute malware or harmful code; attempt unauthorized access to accounts, systems, or data; interfere with or overload the Service; bypass technical limits or security controls; or use the Service to harass, deceive, or harm others.</p>
              <p>We may investigate suspected misuse and take proportionate steps to protect the Service and its users.</p>
            </Section>
            <Section title="7. Third-party services">
              <p>Lurk may connect to third-party AI models, hosting platforms, identity providers, or other integrations. Those services are operated by their respective providers and may have separate terms, privacy policies, availability limits, and charges. Genex does not control third-party services and is not responsible for their independent practices or decisions.</p>
            </Section>
            <Section title="8. Projects, publishing, and backups">
              <p>You are responsible for keeping copies of important User Content and project files. Do not assume that Lurk is your only backup. Before publishing or deploying a project, review its contents, configuration, access permissions, and any costs or obligations created by external platforms.</p>
            </Section>
            <Section title="9. Intellectual property">
              <p>The Service, including its software, branding, interface, and materials supplied by Genex, is owned by Genex or its licensors and is protected by applicable intellectual property laws. These Terms do not transfer ownership of those materials to you. You may use the Service as permitted by these Terms.</p>
            </Section>
            <Section title="10. Suspension and termination">
              <p>You may stop using Lurk at any time. We may restrict, suspend, or discontinue access where reasonably necessary to protect the Service, comply with law, address misuse, or maintain the Service. Where practical and legally permitted, we will provide notice and an opportunity to address the issue.</p>
            </Section>
            <Section title="11. Disclaimers">
              <p>To the fullest extent permitted by applicable law, the Service is provided "as is" and "as available", without warranties that it will be uninterrupted, secure, accurate, or suitable for a particular purpose. Nothing in these Terms limits a consumer right or warranty that cannot legally be excluded.</p>
            </Section>
            <Section title="12. Limitation of liability">
              <p>To the fullest extent permitted by applicable law, Genex will not be liable for indirect, incidental, special, consequential, or punitive loss, or for loss of data, profits, or business opportunities arising from use of the Service. These Terms do not exclude liability that cannot legally be excluded, including liability for fraud or intentional misconduct where applicable.</p>
            </Section>
            <Section title="13. Changes to the Service or Terms">
              <p>We may change the Service and these Terms as Lurk develops. We will post updated Terms on this page and revise the date above. Where required by law, we will notify you of material changes or ask for renewed agreement. Continued use after changes take effect means you accept the updated Terms only to the extent permitted by law.</p>
            </Section>
            <Section title="14. Governing law and contact">
              <p>Mandatory consumer protection rules in your place of residence continue to apply. Any governing-law or dispute-resolution provision will be applied only to the extent permitted by applicable law. For questions about these Terms, contact the Genex team through the official support channel published with Lurk.</p>
            </Section>
          </div>
        )}

        <div className="mt-12 border-t border-white/10 pt-6 text-sm text-zinc-500">
          <a href={privacy ? '/terms-of-use' : '/privacy-policy'} className="text-zinc-300 underline underline-offset-4 hover:text-white">
            {privacy ? 'Read Terms of Use' : 'Read Privacy Policy'}
          </a>
        </div>
      </main>
    </div>
  );
};
