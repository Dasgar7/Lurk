import React, { useEffect, useState } from 'react';
import { ArrowLeft, AlertCircle, Loader2, Mail, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';


export const GoogleLogo: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
    <path fill="#FFC107" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.9 6.1-15Z"/>
    <path fill="#4CAF50" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z"/>
    <path fill="#1976D2" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.3H5.8a20 20 0 0 0 0 17.8l6.8-5.3Z"/>
    <path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8A19.4 19.4 0 0 0 24 4 20 20 0 0 0 5.8 15.1l6.8 5.3C14.2 15.6 18.7 12 24 12Z"/>
  </svg>
);

export const GitHubLogo: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
    <path d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.56.1.76-.24.76-.54v-2.08c-3.1.67-3.75-1.32-3.75-1.32-.5-1.28-1.24-1.62-1.24-1.62-1.01-.69.08-.68.08-.68 1.12.08 1.71 1.15 1.71 1.15.99 1.7 2.59 1.21 3.22.93.1-.72.39-1.21.7-1.49-2.47-.28-5.07-1.24-5.07-5.5 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.05 1.15a10.6 10.6 0 0 1 5.55 0c2.11-1.45 3.05-1.15 3.05-1.15.61 1.54.23 2.68.11 2.96.72.78 1.15 1.78 1.15 3 0 4.27-2.6 5.21-5.08 5.49.4.35.75 1.02.75 2.06v3.06c0 .3.2.65.77.54A11.1 11.1 0 0 0 12 .9Z"/>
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
    <div className="fixed inset-0 z-[100] min-h-[100dvh] w-full overflow-y-auto bg-[#1A1A1A] text-white" role="dialog" aria-modal="true" aria-labelledby="lurk-auth-title">
      {!showPage ? (
        <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-[#1A1A1A]">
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
            <span className="w-[68px]" aria-hidden="true" />
          </header>

          <main className="flex flex-1 items-center justify-center px-5 pb-12 pt-4">
            <section className="w-full max-w-[400px]">
              <div className="mb-8 flex flex-col items-start justify-start gap-1 pt-2">
                <h1 id="lurk-auth-title" className="text-[32px] tracking-tight" style={{ fontWeight: 650 }}>Log in</h1>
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
                    <button type="button" onClick={() => void signInWithGoogle()} disabled={authActionLoading !== null} className="flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-zinc-700/80 bg-transparent px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50">
                      {authActionLoading === 'google' ? <span className="lurk-purple-loader lurk-purple-loader--compact" aria-hidden="true"><i /><i /><b /></span> : <GoogleLogo className="h-5 w-5" />} Continue with Google
                    </button>
                    <button type="button" onClick={() => void signInWithGithub()} disabled={authActionLoading !== null} className="flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-zinc-700/80 bg-transparent px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50">
                      {authActionLoading === 'github' ? <span className="lurk-purple-loader lurk-purple-loader--compact" aria-hidden="true"><i /><i /><b /></span> : <GitHubLogo className="h-5 w-5" />} Continue with GitHub
                    </button>
                  </div>

                  <div className="my-6 flex items-center gap-4"><div className="h-px flex-1 bg-zinc-800" /><span className="text-xs text-zinc-500">OR</span><div className="h-px flex-1 bg-zinc-800" /></div>

                  <form onSubmit={handleEmailSubmit} className="space-y-3">
                    <label htmlFor="lurk-email" className="block text-sm font-medium text-zinc-200">Email</label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                      <input id="lurk-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" className="min-h-12 w-full rounded-xl border border-zinc-700 bg-transparent pl-10 pr-4 text-base text-white outline-none transition-colors placeholder:text-zinc-600 focus:border-zinc-400" style={{ fontSize: "16px" }} />
                    </div>
                    <button type="submit" disabled={!email.trim() || authActionLoading !== null} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-black transition-colors duration-150 ease-out enabled:active:bg-zinc-200 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50">
                      {authActionLoading === 'email' ? <span className="lurk-purple-loader lurk-purple-loader--compact" aria-hidden="true"><i /><i /><b /></span> : null} Continue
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
