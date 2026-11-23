import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, Search, Plug, Github, ExternalLink, RefreshCw, Unplug,
  FolderGit2, FileCode2, Save, LoaderCircle, AlertCircle, CheckCircle2,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';

type Connector = {
  id: string;
  name: string;
  description: string;
  category: 'Development' | 'Productivity' | 'Design' | 'Communication' | 'Data';
  logoUrl: string;
};

type Repository = {
  id: number;
  name: string;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  description: string | null;
  htmlUrl: string;
  updatedAt: string;
};

const CONNECTORS: Connector[] = [
  { id: 'github', name: 'GitHub', description: 'Repositories, issues, pull requests and code.', category: 'Development', logoUrl: 'https://api.iconify.design/logos/github-icon.svg' },
  { id: 'gitlab', name: 'GitLab', description: 'Projects, merge requests and pipelines.', category: 'Development', logoUrl: 'https://api.iconify.design/logos/gitlab-icon.svg' },
  { id: 'vercel', name: 'Vercel', description: 'Deployments, projects and logs.', category: 'Development', logoUrl: 'https://api.iconify.design/logos/vercel-icon.svg' },
  { id: 'supabase', name: 'Supabase', description: 'Projects, database and backend resources.', category: 'Development', logoUrl: 'https://api.iconify.design/logos/supabase-icon.svg' },
  { id: 'linear', name: 'Linear', description: 'Issues, projects and team roadmaps.', category: 'Productivity', logoUrl: 'https://api.iconify.design/logos/linear-icon.svg' },
  { id: 'notion', name: 'Notion', description: 'Pages, databases and workspace knowledge.', category: 'Productivity', logoUrl: 'https://api.iconify.design/logos/notion-icon.svg' },
  { id: 'google-drive', name: 'Google Drive', description: 'Find and work with your Drive files.', category: 'Productivity', logoUrl: 'https://api.iconify.design/logos/google-drive.svg' },
  { id: 'dropbox', name: 'Dropbox', description: 'Access and organize your cloud files.', category: 'Productivity', logoUrl: 'https://api.iconify.design/logos/dropbox.svg' },
  { id: 'slack', name: 'Slack', description: 'Search messages and collaborate in channels.', category: 'Communication', logoUrl: 'https://api.iconify.design/logos/slack-icon.svg' },
  { id: 'discord', name: 'Discord', description: 'Work with servers, channels and messages.', category: 'Communication', logoUrl: 'https://api.iconify.design/logos/discord-icon.svg' },
  { id: 'figma', name: 'Figma', description: 'Design files, projects and comments.', category: 'Design', logoUrl: 'https://api.iconify.design/logos/figma.svg' },
  { id: 'canva', name: 'Canva', description: 'Designs and creative workspace assets.', category: 'Design', logoUrl: 'https://www.canva.com/favicon.ico' },
  { id: 'airtable', name: 'Airtable', description: 'Bases, tables and records.', category: 'Data', logoUrl: 'https://api.iconify.design/logos/airtable.svg' },
  { id: 'trello', name: 'Trello', description: 'Boards, lists and cards.', category: 'Productivity', logoUrl: 'https://api.iconify.design/logos/trello.svg' },
  { id: 'microsoft-onedrive', name: 'OneDrive', description: 'Microsoft files and cloud storage.', category: 'Productivity', logoUrl: 'https://api.iconify.design/logos/microsoft-onedrive.svg' },
];

const CATEGORIES = ['All', 'Development', 'Productivity', 'Design', 'Communication', 'Data'] as const;

interface ConnectorsViewProps { onBack: () => void }

const ConnectorLogo: React.FC<{ item: Connector }> = ({ item }) => (
  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-white p-2.5">
    <img src={item.logoUrl} alt={`${item.name} logo`} className="h-full w-full object-contain" loading="lazy" onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }} />
  </div>
);

export const ConnectorsView: React.FC<ConnectorsViewProps> = ({ onBack }) => {
  const { user, openAuthModal, loading: authLoading } = useAuth();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');
  const [connected, setConnected] = useState(false);
  const [managingGithub, setManagingGithub] = useState(false);
  const [newRepoName, setNewRepoName] = useState('');
  const [newRepoDescription, setNewRepoDescription] = useState('');
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const [githubAccount, setGithubAccount] = useState<string | null>(null);
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [selectedRepo, setSelectedRepo] = useState<Repository | null>(null);
  const [filePath, setFilePath] = useState('README.md');
  const [fileContent, setFileContent] = useState('');
  const [fileSha, setFileSha] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'status' | 'connect' | 'repos' | 'read' | 'save' | 'disconnect' | null>(null);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) throw new Error('Sign in to Lurk first.');
    return auth.currentUser.getIdToken();
  }, []);

  const api = useCallback(async (endpoint: string, payload: Record<string, unknown> = {}) => {
    const idToken = await getIdToken();
    const response = await fetch(`/api/connectors/github/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ ...payload, idToken }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    return data;
  }, [getIdToken]);

  const refreshStatus = useCallback(async () => {
    if (!auth.currentUser) { setConnected(false); setGithubAccount(null); return; }
    setBusy('status');
    setError('');
    try {
      const data = await api('status');
      setConnected(Boolean(data.connected));
      setGithubAccount(data.account || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check GitHub connection.');
    } finally { setBusy(null); }
  }, [api]);

  useEffect(() => {
    if (!authLoading) void refreshStatus();
  }, [authLoading, refreshStatus]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('connector') !== 'github') return;
    const status = params.get('status');
    if (status === 'connected') setNotice('GitHub connected successfully. Your repositories are ready to use.');
    else if (status === 'failed') setError('GitHub authorization did not finish. Please try connecting again.');
    window.history.replaceState({}, document.title, window.location.pathname);
    void refreshStatus();
  }, [refreshStatus]);

  const connectGitHub = async () => {
    if (!user) { openAuthModal(); return; }
    setBusy('connect'); setError(''); setNotice('');
    try {
      const data = await api('start');
      if (!data.authorizationUrl) throw new Error('GitHub did not return an authorization link.');
      window.location.assign(data.authorizationUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start GitHub authorization.');
      setBusy(null);
    }
  };

  const loadRepositories = async () => {
    setBusy('repos'); setError('');
    try {
      const data = await api('repos');
      setRepositories(data.repositories || []);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not load repositories.'); }
    finally { setBusy(null); }
  };

  const readFile = async () => {
    if (!selectedRepo || !filePath.trim()) return;
    setBusy('read'); setError('');
    try {
      const [owner, repo] = selectedRepo.fullName.split('/');
      const data = await api('file/read', { owner, repo, path: filePath.trim() });
      setFileContent(data.content || '');
      setFileSha(data.sha || '');
      setNotice(`Loaded ${data.path}`);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not read this file.'); }
    finally { setBusy(null); }
  };

  const saveFile = async () => {
    if (!selectedRepo || !filePath.trim()) return;
    setBusy('save'); setError(''); setNotice('');
    try {
      const [owner, repo] = selectedRepo.fullName.split('/');
      const data = await api('file/write', {
        owner, repo, path: filePath.trim(), content: fileContent,
        sha: fileSha || undefined,
        message: `Update ${filePath.trim()} via Lurk`,
      });
      setFileSha(data.sha || '');
      setNotice(`Saved ${data.path} to ${selectedRepo.fullName}`);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save this file.'); }
    finally { setBusy(null); }
  };

  const createRepository = async () => {
    const name = newRepoName.trim();
    if (!name) return;
    setBusy('repos'); setError(''); setNotice('');
    try {
      await api('repos/create', { name, description: newRepoDescription.trim(), private: newRepoPrivate });
      setNewRepoName(''); setNewRepoDescription('');
      setNotice('Repository ' + name + ' created successfully.');
      await loadRepositories();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not create repository.'); }
    finally { setBusy(null); }
  };

  const disconnect = async () => {
    setBusy('disconnect'); setError(''); setNotice('');
    try {
      await api('disconnect');
      setConnected(false); setGithubAccount(null); setRepositories([]);
      setSelectedRepo(null); setFileContent(''); setFileSha('');
      setNotice('GitHub has been disconnected from Lurk.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not disconnect GitHub.'); }
    finally { setBusy(null); }
  };

  const visible = useMemo(() => CONNECTORS.filter((item) => {
    const matchesCategory = category === 'All' || item.category === category;
    const matchesQuery = !query.trim() || `${item.name} ${item.description}`.toLowerCase().includes(query.toLowerCase());
    return matchesCategory && matchesQuery;
  }), [query, category]);

  if (managingGithub && connected) {
    return (
      <div className="fixed inset-0 z-50 min-h-screen overflow-y-auto bg-[#1A1A1A] text-white">
        <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
          <button onClick={() => setManagingGithub(false)} className="mb-7 inline-flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-zinc-400 hover:bg-white/[0.06] hover:text-white"><ArrowLeft className="h-4 w-4" /> Back to connectors</button>
          <div className="mb-8 flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white p-3"><img src="https://api.iconify.design/logos/github-icon.svg" alt="GitHub" className="h-full w-full object-contain" /></div>
            <div><div className="flex items-center gap-2"><h1 className="text-2xl font-semibold">GitHub</h1><span className="rounded-full bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-300">Connected</span></div><p className="mt-1 text-sm text-zinc-400">Manage your GitHub connection and repositories</p></div>
          </div>
          <section className="mb-6 rounded-2xl border border-white/[0.09] bg-[#202020] p-5">
            <h2 className="text-base font-semibold">What you can do with GitHub in Lurk</h2>
            <p className="mt-2 text-sm leading-6 text-zinc-400">Let Lurk work alongside your development and design projects: browse repositories, inspect and edit project files, create repositories, and save changes as Git commits. Your GitHub password is never shared with Lurk. Access is handled through GitHub authorization, and the connection token is encrypted on Lurk's server.</p>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-4"><div><p className="text-sm font-medium">Connected account</p><p className="mt-1 text-xs text-zinc-500">@{githubAccount || 'GitHub account'}</p></div><div className="flex flex-wrap gap-2"><button onClick={() => void connectGitHub()} disabled={busy !== null} className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-3 py-2 text-xs text-zinc-100 hover:bg-white/[0.07] disabled:opacity-50">{busy === 'connect' ? 'Opening GitHub…' : 'Reconnect GitHub'}</button><button onClick={() => void disconnect()} disabled={busy !== null} className="inline-flex items-center gap-2 rounded-lg border border-red-400/20 px-3 py-2 text-xs text-red-200 hover:bg-red-400/10 disabled:opacity-50"><Unplug className="h-3.5 w-3.5" />{busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect GitHub'}</button></div></div>
          </section>
          {notice && <div role="status" className="mb-4 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.07] p-3 text-sm text-emerald-200">{notice}</div>}
          {error && <div role="alert" className="mb-4 rounded-xl border border-red-500/20 bg-red-500/[0.07] p-3 text-sm text-red-200">{error}</div>}
          <section className="mb-6 rounded-2xl border border-white/[0.09] bg-[#202020] p-5">
            <h2 className="text-base font-semibold">Create repository</h2><p className="mt-1 text-xs text-zinc-500">Create a new repository in your GitHub account.</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2"><input value={newRepoName} onChange={e => setNewRepoName(e.target.value)} placeholder="Repository name" maxLength={100} className="rounded-lg border border-white/10 bg-[#171717] px-3 py-2.5 text-sm outline-none focus:border-white/25" /><input value={newRepoDescription} onChange={e => setNewRepoDescription(e.target.value)} placeholder="Description (optional)" maxLength={350} className="rounded-lg border border-white/10 bg-[#171717] px-3 py-2.5 text-sm outline-none focus:border-white/25" /></div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><label className="flex items-center gap-2 text-xs text-zinc-300"><input type="checkbox" checked={newRepoPrivate} onChange={e => setNewRepoPrivate(e.target.checked)} className="accent-white" /> Private repository</label><button onClick={() => void createRepository()} disabled={busy !== null || !newRepoName.trim()} className="rounded-lg bg-white px-4 py-2.5 text-xs font-semibold text-black disabled:opacity-50">{busy === 'repos' ? 'Working…' : 'Create repository'}</button></div>
          </section>
          <section className="rounded-2xl border border-white/[0.09] bg-[#202020] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-semibold">Your repositories</h2><p className="mt-1 text-xs text-zinc-500">Repositories available to the GitHub account connected to Lurk.</p></div><button onClick={() => void loadRepositories()} disabled={busy !== null} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs hover:bg-white/[0.06]"><RefreshCw className={busy === 'repos' ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} /> Refresh</button></div>
            {repositories.length ? <div className="mt-4 divide-y divide-white/[0.07]">{repositories.map(repo => <div key={repo.id} className="flex flex-wrap items-center gap-3 py-3"><FolderGit2 className="h-5 w-5 shrink-0 text-zinc-400" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{repo.fullName}</p><p className="mt-1 truncate text-xs text-zinc-500">{repo.description || 'No description'}</p></div><span className="rounded-full bg-white/[0.06] px-2 py-1 text-[10px] text-zinc-400">{repo.private ? 'Private' : 'Public'}</span><a href={repo.htmlUrl} target="_blank" rel="noreferrer" className="text-xs text-zinc-300 hover:text-white">Open <ExternalLink className="ml-1 inline h-3 w-3" /></a><button onClick={() => { setSelectedRepo(repo); setManagingGithub(false); }} className="rounded-lg border border-white/10 px-3 py-2 text-xs hover:bg-white/[0.06]">Work in Lurk</button></div>)}</div> : <div className="mt-4 rounded-xl border border-dashed border-white/10 p-6 text-center"><p className="text-sm text-zinc-400">{busy === 'repos' ? 'Loading repositories…' : 'No repositories loaded yet.'}</p><button onClick={() => void loadRepositories()} disabled={busy !== null} className="mt-3 rounded-lg bg-white px-4 py-2 text-xs font-medium text-black">Load repositories</button></div>}
            <p className="mt-4 text-[11px] leading-5 text-zinc-600">Removing a repository from this list does not delete it from GitHub. Permanent deletion is intentionally not available here.</p>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-w-0 min-h-0 overflow-y-auto bg-[#1A1A1A] text-white">
      <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
        <button onClick={onBack} className="mb-7 inline-flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-zinc-400 hover:bg-white/[0.06] hover:text-white"><ArrowLeft className="h-4 w-4" /> Back</button>
        <div className="mb-7">
          <div className="mb-2 flex items-center gap-2 text-sm text-zinc-400"><Plug className="h-4 w-4" /> Lurk connectors</div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Connect your apps</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">Connect your tools so Lurk can securely work with your projects and data. GitHub is the first active connector; more integrations will be enabled as their OAuth systems are built.</p>
        </div>

        {notice && <div role="status" className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/[0.07] p-3 text-sm text-emerald-200"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />{notice}</div>}
        {error && <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/[0.07] p-3 text-sm text-red-200"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}

        <div className="mb-5 flex h-11 items-center gap-2 rounded-xl border border-white/10 bg-[#222222] px-3">
          <Search className="h-4 w-4 shrink-0 text-zinc-500" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search apps..." className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-500" />
          <span className="text-xs text-zinc-500">{visible.length} apps</span>
        </div>

        <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
          {CATEGORIES.map((item) => <button key={item} onClick={() => setCategory(item)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs transition-colors ${category === item ? 'bg-white text-black' : 'bg-white/[0.06] text-zinc-400 hover:bg-white/10 hover:text-white'}`}>{item}</button>)}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {visible.map((item) => (
            <div key={item.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-white/[0.08] bg-[#202020] p-3.5">
              <ConnectorLogo item={item} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2"><div className="truncate text-sm font-medium text-white">{item.name}</div>{item.id === 'github' && connected && <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">Connected</span>}</div>
                <div className="mt-0.5 line-clamp-2 text-xs leading-5 text-zinc-500">{item.id === 'github' && connected ? `Connected as @${githubAccount || 'GitHub user'}` : item.description}</div>
              </div>
              {item.id === 'github'
                ? <button onClick={() => connected ? (setManagingGithub(true), repositories.length ? undefined : void loadRepositories()) : void connectGitHub()} disabled={busy !== null} className="shrink-0 rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-zinc-100 hover:bg-white/[0.07] disabled:opacity-50">{busy === 'connect' ? 'Opening…' : connected ? 'Manage' : 'Connect'}</button>
                : <span className="shrink-0 rounded-lg border border-white/[0.07] px-3 py-2 text-xs text-zinc-500">Coming soon</span>}
            </div>
          ))}
        </div>

        {visible.length === 0 && <p className="py-12 text-center text-sm text-zinc-500">No apps match your search.</p>}

        {connected && !managingGithub && (
          <section className="mt-8 rounded-2xl border border-white/[0.09] bg-[#202020] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2"><Github className="h-5 w-5" /><div><h2 className="text-sm font-semibold">GitHub workspace</h2><p className="text-xs text-zinc-500">Connected as @{githubAccount}</p></div></div>
              <div className="flex gap-2">
                <button onClick={() => void loadRepositories()} disabled={busy !== null} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs hover:bg-white/[0.06] disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${busy === 'repos' ? 'animate-spin' : ''}`} /> Refresh</button>
                <button onClick={() => void disconnect()} disabled={busy !== null} className="inline-flex items-center gap-2 rounded-lg border border-red-400/20 px-3 py-2 text-xs text-red-200 hover:bg-red-400/10 disabled:opacity-50"><Unplug className="h-3.5 w-3.5" /> Disconnect</button>
              </div>
            </div>
            {repositories.length > 0 ? (
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {repositories.map((repo) => <button key={repo.id} onClick={() => { setSelectedRepo(repo); setFilePath('README.md'); setFileContent(''); setFileSha(''); }} className={`min-w-0 rounded-xl border p-3 text-left transition-colors ${selectedRepo?.id === repo.id ? 'border-emerald-500/40 bg-emerald-500/[0.07]' : 'border-white/[0.07] hover:bg-white/[0.04]'}`}>
                  <div className="flex items-center gap-2"><FolderGit2 className="h-4 w-4 shrink-0 text-zinc-400" /><span className="truncate text-sm font-medium">{repo.name}</span><span className="ml-auto text-[10px] text-zinc-500">{repo.private ? 'Private' : 'Public'}</span></div>
                  <p className="mt-1 truncate text-xs text-zinc-500">{repo.description || repo.fullName}</p>
                </button>)}
              </div>
            ) : <div className="mt-4 rounded-xl border border-dashed border-white/10 p-5 text-center"><p className="text-sm text-zinc-400">{busy === 'repos' ? 'Loading repositories…' : 'Load your GitHub repositories to get started.'}</p><button onClick={() => void loadRepositories()} disabled={busy !== null} className="mt-3 rounded-lg bg-white px-4 py-2 text-xs font-medium text-black disabled:opacity-50">Load repositories</button></div>}
            {selectedRepo && (
              <div className="mt-5 border-t border-white/[0.08] pt-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><FileCode2 className="h-4 w-4 text-zinc-400" /><span className="text-sm font-medium">{selectedRepo.fullName}</span></div><a href={selectedRepo.htmlUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-white">Open on GitHub <ExternalLink className="h-3 w-3" /></a></div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input value={filePath} onChange={(e) => { setFilePath(e.target.value); setFileSha(''); }} placeholder="Path, e.g. README.md" className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#171717] px-3 py-2.5 text-sm outline-none focus:border-white/25" />
                  <button onClick={() => void readFile()} disabled={busy !== null || !filePath.trim()} className="rounded-lg border border-white/10 px-4 py-2 text-xs hover:bg-white/[0.06] disabled:opacity-50">{busy === 'read' ? 'Reading…' : 'Read file'}</button>
                </div>
                <textarea value={fileContent} onChange={(e) => setFileContent(e.target.value)} spellCheck={false} placeholder="Read a file or enter new file content…" className="mt-3 min-h-64 w-full resize-y rounded-xl border border-white/10 bg-[#111] p-3 font-mono text-xs leading-5 text-zinc-200 outline-none focus:border-white/25" />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><span className="text-[11px] text-zinc-500">{fileSha ? 'Existing file · updates will create a Git commit' : 'New file · saving creates a Git commit'}</span><button onClick={() => void saveFile()} disabled={busy !== null || !filePath.trim()} className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-violet-500 disabled:opacity-50"><Save className="h-3.5 w-3.5" />{busy === 'save' ? 'Saving…' : 'Save to GitHub'}</button></div>
              </div>
            )}
          </section>
        )}
        {busy === 'status' && <div className="mt-4 flex items-center gap-2 text-xs text-zinc-500"><LoaderCircle className="h-3.5 w-3.5 animate-spin" />Checking connected apps…</div>}
        {connected && <p className="mt-4 text-[11px] leading-5 text-zinc-600">GitHub access uses the repository permission you approve on GitHub. Lurk stores the access token encrypted on the server and never sends the plaintext token to your browser.</p>}
      </div>
    </div>
  );
};
