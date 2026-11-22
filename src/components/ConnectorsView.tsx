import React, { useMemo, useState } from 'react';
import { ArrowLeft, Search, Plug, ExternalLink } from 'lucide-react';

type Connector = {
  id: string;
  name: string;
  description: string;
  category: 'Development' | 'Productivity' | 'Design' | 'Communication' | 'Data';
  logoUrl: string;
};

const CONNECTORS: Connector[] = [
  { id: 'github', name: 'GitHub', description: 'Repositories, issues, pull requests and code.', category: 'Development', logoUrl: 'https://cdn.jsdelivr.net/npm/simple-icons@v15/icons/github.svg' },
  { id: 'gitlab', name: 'GitLab', description: 'Projects, merge requests and pipelines.', category: 'Development', logoUrl: 'https://cdn.jsdelivr.net/npm/simple-icons@v15/icons/gitlab.svg' },
  { id: 'vercel', name: 'Vercel', description: 'Deployments, projects and logs.', category: 'Development', logoUrl: 'https://cdn.jsdelivr.net/npm/simple-icons@v15/icons/vercel.svg' },
  { id: 'supabase', name: 'Supabase', description: 'Projects, database and backend resources.', category: 'Development', logoUrl: 'https://cdn.jsdelivr.net/npm/simple-icons@v15/icons/supabase.svg' },
  { id: 'linear', name: 'Linear', description: 'Issues, projects and team roadmaps.', category: 'Productivity', logoUrl: 'https://cdn.jsdelivr.net/npm/simple-icons@v15/icons/linear.svg' },
  { id: 'notion', name: 'Notion', description: 'Pages, databases and workspace knowledge.', category: 'Productivity', logoUrl: 'https://cdn.jsdelivr.net/npm/simple-icons@v15/icons/notion.svg' },
  { id: 'google-drive', name: 'Google Drive', description: 'Find and work with your Drive files.', category: 'Productivity', logoUrl: 'https://cdn.jsdelivr.net/npm/simple-icons@v15/icons/googledrive.svg' },
  { id: 'dropbox', name: 'Dropbox', description: 'Access and organize your cloud files.', category: 'Productivity', logoUrl: 'https://cdn.jsdelivr.net/npm/simple-icons@v15/icons/dropbox.svg' },
  { id: 'slack', name: 'Slack', description: 'Search messages and collaborate in channels.', category: 'Communication', logoUrl: 'https://cdn.jsdelivr.net/npm/simple-icons@v15/icons/slack.svg' },
  { id: 'discord', name: 'Discord', description: 'Work with servers, channels and messages.', category: 'Communication', logoUrl: 'https://cdn.jsdelivr.net/npm/simple-icons@v15/icons/discord.svg' },
  { id: 'figma', name: 'Figma', description: 'Design files, projects and comments.', category: 'Design', logoUrl: 'https://cdn.jsdelivr.net/npm/simple-icons@v15/icons/figma.svg' },
  { id: 'canva', name: 'Canva', description: 'Designs and creative workspace assets.', category: 'Design', logoUrl: 'https://cdn.jsdelivr.net/npm/simple-icons@v15/icons/canva.svg' },
  { id: 'airtable', name: 'Airtable', description: 'Bases, tables and records.', category: 'Data', logoUrl: 'https://cdn.jsdelivr.net/npm/simple-icons@v15/icons/airtable.svg' },
  { id: 'trello', name: 'Trello', description: 'Boards, lists and cards.', category: 'Productivity', logoUrl: 'https://cdn.jsdelivr.net/npm/simple-icons@v15/icons/trello.svg' },
  { id: 'microsoft-onedrive', name: 'OneDrive', description: 'Microsoft files and cloud storage.', category: 'Productivity', logoUrl: 'https://api.iconify.design/logos/microsoft-onedrive.svg' },
];

const CATEGORIES = ['All', 'Development', 'Productivity', 'Design', 'Communication', 'Data'] as const;

interface ConnectorsViewProps {
  onBack: () => void;
}

const ConnectorLogo: React.FC<{ item: Connector }> = ({ item }) => (
  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-[#292929] p-2.5">
    <img
      src={`https://cdn.simpleicons.org/${item.icon}/${item.logoColor}`}
      alt={`${item.name} logo`}
      className="h-full w-full object-contain"
      loading="lazy"
      onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }}
    />
  </div>
);

export const ConnectorsView: React.FC<ConnectorsViewProps> = ({ onBack }) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');
  const [selected, setSelected] = useState<Connector | null>(null);

  const visible = useMemo(() => CONNECTORS.filter((item) => {
    const matchesCategory = category === 'All' || item.category === category;
    const matchesQuery = !query.trim() || `${item.name} ${item.description}`.toLowerCase().includes(query.toLowerCase());
    return matchesCategory && matchesQuery;
  }), [query, category]);

  return (
    <div className="flex-1 min-w-0 min-h-0 overflow-y-auto bg-[#1A1A1A] text-white">
      <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
        <button onClick={onBack} className="mb-7 inline-flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-zinc-400 hover:bg-white/[0.06] hover:text-white">
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
        <div className="mb-7">
          <div className="mb-2 flex items-center gap-2 text-sm text-zinc-400"><Plug className="h-4 w-4" /> Lurk connectors</div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Connect your apps</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">Give Lurk access to the tools you use. Connect an app to let Lurk work with its data and services.</p>
        </div>

        <div className="mb-5 flex h-11 items-center gap-2 rounded-xl border border-white/10 bg-[#222222] px-3">
          <Search className="h-4 w-4 shrink-0 text-zinc-500" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search apps..." className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-zinc-500" />
          <span className="text-xs text-zinc-500">{visible.length} apps</span>
        </div>

        <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
          {CATEGORIES.map((item) => (
            <button key={item} onClick={() => setCategory(item)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs transition-colors ${category === item ? 'bg-white text-black' : 'bg-white/[0.06] text-zinc-400 hover:bg-white/10 hover:text-white'}`}>{item}</button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {visible.map((item) => (
            <div key={item.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-white/[0.08] bg-[#202020] p-3.5">
              <ConnectorLogo item={item} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-white">{item.name}</div>
                <div className="mt-0.5 line-clamp-2 text-xs leading-5 text-zinc-500">{item.description}</div>
              </div>
              <button onClick={() => setSelected(item)} className="shrink-0 rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.07]">Connect</button>
            </div>
          ))}
        </div>

        {visible.length === 0 && <p className="py-12 text-center text-sm text-zinc-500">No apps match your search.</p>}
      </div>

      {selected && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/65 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setSelected(null); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="connector-dialog-title" className="w-full max-w-md rounded-2xl border border-white/10 bg-[#202020] p-5 shadow-2xl">
            <div className="mb-4 flex items-center gap-3">
              <ConnectorLogo item={selected} />
              <div><h2 id="connector-dialog-title" className="font-semibold">{selected.name}</h2><p className="text-xs text-zinc-500">OAuth connection</p></div>
            </div>
            <div className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-3">
              <div className="flex items-center gap-2 text-sm font-medium text-amber-200"><ExternalLink className="h-4 w-4" /> Authorization setup required</div>
              <p className="mt-2 text-xs leading-5 text-zinc-400">This connector is listed in the directory, but secure account authorization is not active yet. Lurk needs the {selected.name} OAuth app credentials and a server-side token vault before it can safely connect your account.</p>
            </div>
            <div className="mt-5 flex justify-end">
              <button onClick={() => setSelected(null)} className="rounded-lg bg-white px-4 py-2.5 text-sm font-medium text-black hover:bg-zinc-200">Got it</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
