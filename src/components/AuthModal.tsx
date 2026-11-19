import React, { useEffect, useState } from 'react';
import { ArrowLeft, AlertCircle, Loader2, Mail, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const GoogleLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"/>
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"/>
    <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"/>
    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"/>
  </svg>
);

export const GitHubLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"/>
  </svg>
);

export const AuthModal: React.FC = () => {
  const { isAuthModalOpen, closeAuthModal, signInWithGoogle, signInWithGithub, sendEmailSignIn, authActionLoading, error } = useAuth();
  const [showPage, setShowPage] = useState(false);
  const [email, setEmail] = useState('');
  const [emailSent, setEmailSent] = useState(false);

  useEffect(() => {
    if (!isAuthModalOpen) {
      setShowPage(false);
      setEmailSent(false);
      return;
    }
    setShowPage(false);
    const timer = window.setTimeout(() => setShowPage(true), 900);
    return () => window.clearTimeout(timer);
  }, [isAuthModalOpen]);

  useEffect(() => {
    if (!isAuthModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAuthModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAuthModalOpen, closeAuthModal]);

  if (!isAuthModalOpen) return null;

  const handleEmailSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email.trim() || authActionLoading) return;
    try {
      await sendEmailSignIn(email.trim());
      setEmailSent(true);
    } catch {
      setEmailSent(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] min-h-[100dvh] w-full overflow-y-auto bg-[#09090B] text-white" role="dialog" aria-modal="true" aria-labelledby="lurk-auth-title">
      {!showPage ? (
        <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-[#0f0f11]">
          <style>{`
            @keyframes lurk-loader-spin {
              to { transform: rotate(360deg); }
            }
            @keyframes lurk-loader-pulse {
              0%, 100% { transform: translate(-50%, -50%) scale(0.85); opacity: 0.6; }
              50% { transform: translate(-50%, -50%) scale(1.15); opacity: 1; }
            }
            @keyframes lurk-loader-fade {
              0%, 100% { opacity: 0.45; }
              50% { opacity: 1; }
            }
            @media (prefers-reduced-motion: reduce) {
              .lurk-loader-ring, .lurk-loader-dot, .lurk-loader-text { animation-duration: 3s !important; }
            }
          `}</style>
          <div className="flex flex-col items-center gap-7">
            <div className="relative h-14 w-14">
              <span
                className="lurk-loader-ring absolute inset-0 rounded-full border-[3px] border-transparent"
                style={{
                  borderTopColor: '#6366f1',
                  borderRightColor: '#818cf8',
                  animation: 'lurk-loader-spin 0.9s cubic-bezier(0.5, 0.1, 0.4, 0.9) infinite'
                }}
              />
              <span
                className="lurk-loader-ring absolute inset-2 rounded-full border-2"
                style={{
                  borderColor: 'rgba(99, 102, 241, 0.15)',
                  borderTopColor: 'rgba(99, 102, 241, 0.45)',
                  animation: 'lurk-loader-spin 1.4s cubic-bezier(0.5, 0.15, 0.4, 0.85) infinite reverse'
                }}
              />
              <span
                className="lurk-loader-dot absolute left-1/2 top-1/2 h-2.5 w-2.5 rounded-full"
                style={{
                  background: '#818cf8',
                  animation: 'lurk-loader-pulse 1.6s ease-in-out infinite'
                }}
              />
            </div>
            <span
              className="lurk-loader-text text-[14px] font-medium uppercase tracking-[0.08em] text-zinc-400"
              style={{ animation: 'lurk-loader-fade 1.8s ease-in-out infinite' }}
            >
              Loading
            </span>
          </div>
        </div>

      ) : (
        <div className="relative flex min-h-[100dvh] flex-col">
          <header className="relative flex items-center justify-between px-5 py-5 sm:px-8">
            <button type="button" onClick={closeAuthModal} className="relative z-10 inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white">
              <ArrowLeft className="h-4 w-4" /> Back
            </button>
            <span className="absolute left-1/2 -translate-x-1/2 text-base font-semibold tracking-tight text-white sm:text-lg">Lurk</span>
            <span className="w-[68px]" aria-hidden="true" />
          </header>

          <main className="flex flex-1 items-center justify-center px-5 pb-12 pt-4">
            <section className="w-full max-w-[400px]">
              <div className="mb-8 text-center">
                <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center"><img src="/lurk-icon.svg" alt="Lurk" className="h-16 w-16 object-contain" /></div>
                <h1 id="lurk-auth-title" className="text-2xl font-semibold tracking-tight">Welcome to Lurk</h1>
                <p className="mt-2 text-sm text-zinc-400">Sign in or create an account to continue</p>
              </div>

              {error && <div role="alert" className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-900/60 bg-red-950/40 p-3 text-xs leading-relaxed text-red-300"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{error}</span></div>}

              {emailSent ? (
                <div className="rounded-2xl border border-emerald-900/50 bg-emerald-950/20 p-5 text-center">
                  <CheckCircle2 className="mx-auto mb-3 h-7 w-7 text-emerald-400" />
                  <h2 className="font-medium text-white">Check your email</h2>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-400">We sent a secure sign-in link to <span className="text-zinc-200">{email}</span>. Open it on this device to finish signing in.</p>
                  <button type="button" onClick={() => setEmailSent(false)} className="mt-4 text-sm text-zinc-300 underline underline-offset-4 hover:text-white">Use a different email</button>
                </div>
              ) : (
                <>
                  <div className="space-y-3">
                    <button type="button" onClick={() => void signInWithGoogle()} disabled={authActionLoading !== null} className="flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-zinc-700/80 bg-[#18181F] px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50">
                      {authActionLoading === 'google' ? <span className="lurk-purple-loader lurk-purple-loader--compact" aria-hidden="true"><i /><i /><b /></span> : <GoogleLogo className="h-4 w-4" />} Continue with Google
                    </button>
                    <button type="button" onClick={() => void signInWithGithub()} disabled={authActionLoading !== null} className="flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-zinc-700/80 bg-[#18181F] px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50">
                      {authActionLoading === 'github' ? <span className="lurk-purple-loader lurk-purple-loader--compact" aria-hidden="true"><i /><i /><b /></span> : <GitHubLogo className="h-5 w-5" />} Continue with GitHub
                    </button>
                  </div>

                  <div className="my-6 flex items-center gap-4"><div className="h-px flex-1 bg-zinc-800" /><span className="text-xs text-zinc-500">OR</span><div className="h-px flex-1 bg-zinc-800" /></div>

                  <form onSubmit={handleEmailSubmit} className="space-y-3">
                    <label htmlFor="lurk-email" className="block text-sm font-medium text-zinc-200">Continue with email</label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                      <input id="lurk-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" className="min-h-12 w-full rounded-xl border border-zinc-700 bg-[#111116] pl-10 pr-4 text-base text-white outline-none transition-colors placeholder:text-zinc-600 focus:border-zinc-400" style={{ fontSize: "16px" }} />
                    </div>
                    <button type="submit" disabled={!email.trim() || authActionLoading !== null} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-black transition-colors duration-150 ease-out enabled:active:bg-zinc-200 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50">
                      {authActionLoading === 'email' ? <span className="lurk-purple-loader lurk-purple-loader--compact" aria-hidden="true"><i /><i /><b /></span> : null} Continue with email
                    </button>
                  </form>
                </>
              )}
              <p className="mt-7 text-center text-xs leading-relaxed text-zinc-500">By continuing, you agree to Genex’s <a href="/privacy-policy" className="text-zinc-300 underline underline-offset-2 transition-colors hover:text-white">Privacy Policy</a> and <a href="/terms-of-use" className="text-zinc-300 underline underline-offset-2 transition-colors hover:text-white">Terms of Use</a>.</p>
            </section>
          </main>
        </div>
      )}
    </div>
  );
};
