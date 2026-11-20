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

const AuthProviderSwirl: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 3000 3000" className={className} fill="none" aria-hidden="true">
    <path fill="#FFFFFF" d="M 1863 1814 L 1829 1724 L 1784 1651 L 1733 1594 L 1674 1551 L 1688 1657 L 1676 1755 L 1635 1859 L 1605 1907 L 1562 1959 L 1470 2040 L 1347 2111 L 1211 2160 L 1064 2186 L 957 2189 L 880 2182 L 806 2167 L 735 2144 L 659 2108 L 593 2066 L 508 1994 L 455 1937 L 454 1949 L 470 2026 L 495 2101 L 551 2210 L 634 2316 L 735 2403 L 846 2467 L 985 2515 L 1117 2534 L 1262 2530 L 1402 2500 L 1537 2444 L 1655 2367 L 1756 2268 L 1818 2175 L 1846 2114 L 1867 2046 L 1878 1977 L 1879 1915 Z"/>
    <path fill="#FFFFFF" d="M 1789 1328 L 1719 1335 L 1653 1350 L 1575 1382 L 1538 1408 L 1641 1428 L 1760 1474 L 1849 1529 L 1935 1607 L 2008 1706 L 2057 1809 L 2089 1925 L 2100 2029 L 2096 2121 L 2081 2202 L 2051 2291 L 2020 2353 L 1980 2415 L 1928 2478 L 1848 2551 L 1765 2608 L 1831 2611 L 1960 2594 L 2078 2556 L 2186 2500 L 2286 2423 L 2377 2318 L 2440 2205 L 2476 2088 L 2486 1961 L 2470 1845 L 2425 1716 L 2352 1594 L 2270 1504 L 2155 1419 L 2030 1362 L 1918 1335 Z"/>
    <path fill="#FFFFFF" d="M 640 867 L 529 960 L 454 1054 L 398 1158 L 371 1234 L 356 1299 L 349 1426 L 364 1528 L 401 1633 L 440 1703 L 477 1754 L 567 1844 L 669 1911 L 790 1960 L 926 1985 L 1075 1983 L 1207 1957 L 1341 1904 L 1440 1840 L 1503 1779 L 1532 1736 L 1416 1762 L 1290 1766 L 1185 1755 L 1097 1735 L 1012 1704 L 921 1654 L 844 1593 L 777 1522 L 727 1450 L 682 1358 L 653 1259 L 643 1177 L 648 1074 L 670 980 L 708 890 L 762 803 L 701 830 Z"/>
    <path fill="#FFFFFF" d="M 1333 1207 L 1309 1284 L 1298 1352 L 1297 1425 L 1309 1494 L 1388 1393 L 1477 1313 L 1565 1257 L 1693 1203 L 1808 1178 L 1941 1172 L 2048 1184 L 2176 1219 L 2261 1257 L 2327 1297 L 2387 1343 L 2447 1403 L 2494 1464 L 2535 1532 L 2565 1599 L 2594 1694 L 2635 1555 L 2643 1485 L 2643 1404 L 2628 1297 L 2594 1187 L 2560 1115 L 2522 1054 L 2433 952 L 2338 879 L 2230 825 L 2089 788 L 1954 781 L 1821 799 L 1705 836 L 1585 900 L 1489 977 L 1440 1029 L 1395 1089 Z"/>
    <path fill="#FFFFFF" d="M 1636 401 L 1523 386 L 1395 394 L 1263 431 L 1160 484 L 1065 557 L 979 653 L 907 775 L 866 890 L 847 1007 L 851 1136 L 874 1242 L 930 1373 L 994 1467 L 1083 1557 L 1197 1634 L 1300 1675 L 1338 1681 L 1275 1588 L 1233 1499 L 1203 1388 L 1194 1290 L 1197 1209 L 1214 1108 L 1248 1005 L 1285 931 L 1347 841 L 1429 754 L 1494 701 L 1579 648 L 1665 610 L 1758 584 L 1852 573 L 1954 577 L 1895 523 L 1806 465 L 1725 428 Z"/>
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
                      {authActionLoading === 'google' ? <span className="lurk-purple-loader lurk-purple-loader--compact" aria-hidden="true"><i /><i /><b /></span> : <AuthProviderSwirl className="h-5 w-5" />} Continue with Google
                    </button>
                    <button type="button" onClick={() => void signInWithGithub()} disabled={authActionLoading !== null} className="flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-zinc-700/80 bg-transparent px-4 py-3 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50">
                      {authActionLoading === 'github' ? <span className="lurk-purple-loader lurk-purple-loader--compact" aria-hidden="true"><i /><i /><b /></span> : <AuthProviderSwirl className="h-5 w-5" />} Continue with GitHub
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
