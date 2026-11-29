import React, { useEffect, useState } from 'react';
import {
  X, Crown, UserRound, Palette, Globe2, Bell, Info, LifeBuoy,
  ShieldCheck, LogOut, Trash2, Check, ExternalLink, Link2, Loader2
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { BillingSection } from './BillingSection';

const SUPPORT_EMAIL = 'dasgari769@gmail.com';
const CONTACTS = [
  { label: 'Instagram', href: 'https://www.instagram.com/dasgar.io' },
  { label: 'Discord', href: 'https://discord.gg/Wc5bqr6eY' },
  { label: 'YouTube', href: 'https://www.youtube.com/@Dasgar_gaming7' },
];

type Section = 'main' | 'profile' | 'appearance' | 'language' | 'notifications' | 'about' | 'support' | 'account' | 'delete' | 'billing';

const Row = ({ icon: Icon, label, detail, onClick, danger = false }: any) => (
  <button type="button" onClick={onClick} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-white/[0.07] ${danger ? 'text-red-300' : 'text-zinc-100'}`}>
    <Icon className="h-[18px] w-[18px] shrink-0 text-zinc-400" />
    <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{label}</span>{detail && <span className="mt-0.5 block text-xs text-zinc-500">{detail}</span>}</span>
    <span className="text-zinc-500">›</span>
  </button>
);

export const AccountMenu: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { user, signOut, linkGoogle, linkGithub, updateProfile, authActionLoading, error, clearError } = useAuth();
  const [section, setSection] = useState<Section>('main');
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [photoURL, setPhotoURL] = useState(user?.photoURL || '');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [theme, setTheme] = useState(() => localStorage.getItem('lurk-theme') || 'system');
  const [language, setLanguage] = useState(() => localStorage.getItem('lurk-language') || 'en');
  const [notifications, setNotifications] = useState(() => localStorage.getItem('lurk-notifications') !== 'off');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme === 'system' ? 'light dark' : theme;
    localStorage.setItem('lurk-theme', theme);
  }, [theme]);

  const back = () => { clearError(); setNotice(''); setSection('main'); };
  const run = async (fn: () => Promise<void>, success: string) => {
    setBusy(true); setNotice(''); clearError();
    try { await fn(); setNotice(success); }
    catch (e) { setNotice(e instanceof Error ? e.message : 'Something went wrong.'); }
    finally { setBusy(false); }
  };
  const title: Record<Section, string> = {
    main: 'Account', profile: 'Edit profile', appearance: 'Theme', language: 'Language',
    notifications: 'Notifications', about: 'About Lurk', support: 'Support',
    account: 'Manage account', delete: 'Delete account', billing: 'Plan & billing'
  };
  const providerIds = user?.providerIds || [];

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <style>{`
        @media (min-width: 640px) { .lurk-account-sheet { border-radius: 24px !important; max-height: min(760px, 90dvh) !important; } }
        .lurk-account-sheet { padding-bottom: max(18px, env(safe-area-inset-bottom)); }
      `}</style>
      <section role="dialog" aria-modal="true" aria-labelledby="lurk-account-title" className="lurk-account-sheet w-full max-w-[480px] max-h-[88dvh] overflow-y-auto rounded-t-[26px] border border-white/10 bg-[#171719] text-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-white/[0.08] bg-[#171719]/95 px-5 py-4 backdrop-blur">
          <div className="flex items-center gap-2">
            {section !== 'main' && <button type="button" onClick={back} aria-label="Back" className="mr-1 rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white">‹</button>}
            <h2 id="lurk-account-title" className="text-base font-semibold">{title[section]}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close account menu" className="rounded-full p-2 text-zinc-400 hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button>
        </div>

        {section === 'main' && <>
          <div className="flex items-center gap-3 px-5 py-5">
            <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-full bg-zinc-800">{user?.photoURL ? <img src={user.photoURL} alt="" className="h-full w-full object-cover" /> : <UserRound className="h-6 w-6 text-zinc-300" />}</div>
            <div className="min-w-0"><p className="truncate text-sm font-semibold">{user?.displayName || 'Lurk user'}</p><p className="truncate text-xs text-zinc-500">{user?.email || 'Signed in'}</p></div>
          </div>
          <div className="px-4 pb-3"><button type="button" onClick={() => { setNotice(''); setSection('billing'); }} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white transition hover:bg-violet-500"><Crown className="h-4 w-4" /> Upgrade subscription</button></div>
          <div className="px-3 pb-3">
            <Row icon={UserRound} label="Edit profile" detail="Display name and avatar URL" onClick={() => setSection('profile')} />
            <Row icon={Palette} label="Theme" detail={theme === 'system' ? 'System default' : theme[0].toUpperCase()+theme.slice(1)} onClick={() => setSection('appearance')} />
            <Row icon={Globe2} label="Language" detail={language === 'en' ? 'English' : 'Հայերեն'} onClick={() => setSection('language')} />
            <Row icon={Bell} label="Notifications" detail={notifications ? 'Preference enabled' : 'Preference disabled'} onClick={() => setSection('notifications')} />
            <Row icon={Info} label="About" onClick={() => setSection('about')} />
            <Row icon={LifeBuoy} label="Support" detail={SUPPORT_EMAIL} onClick={() => setSection('support')} />
            <div className="my-2 border-t border-white/[0.08]" />
            <Row icon={ShieldCheck} label="Manage account" detail="Linked sign-in providers" onClick={() => setSection('account')} />
            <Row icon={LogOut} label="Log out" onClick={() => void run(signOut, 'You have been signed out.')} />
            <Row icon={Trash2} label="Delete account" danger onClick={() => setSection('delete')} />
          </div>
        </>}

        {section === 'billing' && <div className="p-4"><BillingSection /></div>}

        {section === 'profile' && <div className="space-y-4 p-5">
          <label className="block text-xs font-medium text-zinc-400">Display name<input value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={100} className="mt-2 min-h-11 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none focus:border-violet-400" /></label>
          <label className="block text-xs font-medium text-zinc-400">Avatar image URL<input value={photoURL} onChange={e => setPhotoURL(e.target.value)} type="url" placeholder="https://…" className="mt-2 min-h-11 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white outline-none focus:border-violet-400" /></label>
          <p className="text-xs leading-relaxed text-zinc-500">Use a direct image URL. Uploading an image file is not enabled yet.</p>
          <button disabled={busy || !displayName.trim()} onClick={() => void run(() => updateProfile(displayName.trim(), photoURL.trim()), 'Profile updated.')} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 text-sm font-semibold disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save changes</button>
        </div>}

        {section === 'appearance' && <div className="space-y-2 p-5">{(['system','light','dark'] as const).map(v => <button key={v} onClick={() => setTheme(v)} className="flex w-full items-center justify-between rounded-xl border border-white/10 px-4 py-3 text-sm capitalize hover:bg-white/[0.06]">{v === 'system' ? 'System default' : v}<span>{theme === v && <Check className="h-4 w-4 text-violet-400" />}</span></button>)}<p className="text-xs text-zinc-500">Theme preference is saved on this device and applied across the app.</p></div>}

        {section === 'language' && <div className="space-y-2 p-5">{[{v:'en',l:'English'},{v:'hy',l:'Հայերեն'}].map(x => <button key={x.v} onClick={() => {setLanguage(x.v);localStorage.setItem('lurk-language',x.v);}} className="flex w-full items-center justify-between rounded-xl border border-white/10 px-4 py-3 text-sm hover:bg-white/[0.06]">{x.l}{language === x.v && <Check className="h-4 w-4 text-violet-400" />}</button>)}<p className="text-xs text-zinc-500">This saves your language preference. Full app translation is not connected yet.</p></div>}

        {section === 'notifications' && <div className="p-5"><button onClick={() => {const next=!notifications;setNotifications(next);localStorage.setItem('lurk-notifications',next?'on':'off');}} className="flex w-full items-center justify-between rounded-xl border border-white/10 px-4 py-4 text-sm"><span><span className="block font-medium">Notifications preference</span><span className="mt-1 block text-xs text-zinc-500">Saved on this device</span></span><span className={`h-6 w-11 rounded-full p-1 transition ${notifications?'bg-violet-600':'bg-zinc-700'}`}><span className={`block h-4 w-4 rounded-full bg-white transition ${notifications?'translate-x-5':'translate-x-0'}`} /></span></button><p className="mt-3 text-xs text-zinc-500">This preference does not enable push notifications; Lurk’s push delivery system is not configured yet.</p></div>}

        {section === 'about' && <div className="space-y-1 p-5"><p className="mb-3 text-sm text-zinc-400">Lurk — build apps and games with AI.</p>{CONTACTS.map(c => <a key={c.label} href={c.href} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-xl px-3 py-3 text-sm hover:bg-white/[0.06]">{c.label}<ExternalLink className="h-4 w-4 text-zinc-500" /></a>)}<a href={'mailto:'+SUPPORT_EMAIL} className="flex items-center justify-between rounded-xl px-3 py-3 text-sm hover:bg-white/[0.06]">Email<ExternalLink className="h-4 w-4 text-zinc-500" /></a></div>}

        {section === 'support' && <div className="space-y-3 p-5"><p className="text-sm leading-relaxed text-zinc-400">Need help with Lurk? Contact support and include a short description of the issue.</p><a href={'mailto:'+SUPPORT_EMAIL+'?subject='+encodeURIComponent('Lurk support request')} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-violet-600 text-sm font-semibold">Email support <ExternalLink className="h-4 w-4" /></a><a href="https://discord.gg/Wc5bqr6eY" target="_blank" rel="noreferrer" className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-white/10 text-sm">Open Discord <ExternalLink className="h-4 w-4" /></a></div>}

        {section === 'account' && <div className="space-y-3 p-5"><p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Connected providers</p>{[{id:'google.com',label:'Google'},{id:'github.com',label:'GitHub'}].map(p => <div key={p.id} className="flex items-center justify-between rounded-xl border border-white/10 px-3 py-3"><div><p className="text-sm font-medium">{p.label}</p><p className="text-xs text-zinc-500">{providerIds.includes(p.id) ? 'Connected' : 'Not connected'}</p></div>{providerIds.includes(p.id) ? <Check className="h-4 w-4 text-emerald-400" /> : <button disabled={busy || authActionLoading !== null} onClick={() => void run(p.id === 'google.com' ? linkGoogle : linkGithub, p.label+' linked.')} className="rounded-lg bg-white/10 px-3 py-2 text-xs font-medium hover:bg-white/15 disabled:opacity-50">Link</button>}</div>)}<p className="text-xs leading-relaxed text-zinc-500">You can link one Google account and one GitHub account to this Lurk profile. Linking requires signing in with the provider.</p></div>}

        {section === 'delete' && <div className="space-y-4 p-5"><div className="rounded-xl border border-red-500/20 bg-red-500/[0.06] p-4"><p className="text-sm font-semibold text-red-200">Are you sure?</p><p className="mt-2 text-xs leading-relaxed text-zinc-400">Continuing opens a deletion request to support. Your account and chat history are not deleted automatically. An admin must review and process the request.</p></div><a href={'mailto:'+SUPPORT_EMAIL+'?subject='+encodeURIComponent('Lurk account deletion request')+'&body='+encodeURIComponent('Please review my request to delete my Lurk account and associated chat history.\nAccount email: '+(user?.email || ''))} className="flex min-h-11 w-full items-center justify-center rounded-xl bg-red-600 text-sm font-semibold text-white hover:bg-red-500">Continue — contact support</a><button onClick={back} className="min-h-11 w-full rounded-xl border border-white/10 text-sm">Cancel</button></div>}

        {(notice || error) && <div role="status" className="mx-5 mb-4 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-zinc-300">{notice || error}</div>}
      </section>
    </div>
  );
};
