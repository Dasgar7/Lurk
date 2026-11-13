import React, { useState } from 'react';
import {
  Plus,
  Search,
  FolderOpen,
  Copy,
  Download,
  Trash2,
  Edit3,
} from 'lucide-react';
import { Project, ProjectCategory } from '../types/lurk';
import { downloadProjectBundle } from '../utils/previewCompiler';

interface ProjectsViewProps {
  projects: Project[];
  onOpenProject: (project: Project) => void;
  onNewProject: () => void;
  onRenameProject: (id: string, newName: string) => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects,
  onOpenProject,
  onNewProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
}) => {
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<'All' | ProjectCategory>('All');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const filtered = projects.filter((p) => {
    const matchesSearch =
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.prompt.toLowerCase().includes(search.toLowerCase());
    const matchesType = filterType === 'All' || p.type === filterType;
    return matchesSearch && matchesType;
  });

  const formatTimeAgo = (ts: number) => {
    const mins = Math.max(1, Math.floor((Date.now() - ts) / 60000));
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  };

  return (
    <div className="flex-1 overflow-y-auto p-6 sm:p-8 bg-[#09090B]">
      <div className="max-w-5xl mx-auto">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-zinc-800/80">
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Projects
            </h1>
            <p className="text-sm text-zinc-400 mt-1">
              Manage, edit, duplicate, download, or continue building your browser projects.
            </p>
          </div>
          <button
            type="button"
            onClick={onNewProject}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>New Project</span>
          </button>
        </header>

        {/* Search & Filter Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 my-6">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects by name or prompt…"
              className="w-full bg-[#121216] border border-zinc-800 rounded-lg pl-9 pr-3 py-2 text-sm text-white placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#121216] border border-zinc-800 rounded-lg">
            {(['All', '3D Game', '2D Game', 'App'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilterType(cat)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  filterType === cat
                    ? 'bg-violet-600 text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Project Cards Grid */}
        {filtered.length === 0 ? (
          <div className="bg-[#121216] border border-zinc-800/80 rounded-xl p-12 text-center">
            <p className="text-sm text-zinc-400 mb-4">
              No projects match your current filter.
            </p>
            <button
              type="button"
              onClick={onNewProject}
              className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold cursor-pointer"
            >
              Create New Project
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filtered.map((proj) => (
              <div
                key={proj.id}
                className="bg-[#121216] border border-zinc-800/90 hover:border-zinc-700 rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    {editingId === proj.id ? (
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onBlur={() => {
                          if (editName.trim()) {
                            onRenameProject(proj.id, editName.trim());
                          }
                          setEditingId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && editName.trim()) {
                            onRenameProject(proj.id, editName.trim());
                            setEditingId(null);
                          }
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        autoFocus
                        className="bg-zinc-900 border border-violet-500 rounded px-2 py-1 text-base font-semibold text-white focus:outline-none"
                      />
                    ) : (
                      <h3 className="text-base font-semibold text-white">
                        {proj.name}
                      </h3>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(proj.id);
                        setEditName(proj.name);
                      }}
                      title="Rename project"
                      className="text-zinc-500 hover:text-white p-1 rounded cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Clean unboxed metadata per Zero-Pill rule */}
                  <div className="flex items-center gap-2 text-xs text-zinc-400 mt-1 font-mono tabular-nums">
                    <span>{proj.type}</span>
                    <span aria-hidden="true">·</span>
                    <span>Edited {formatTimeAgo(proj.updatedAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{proj.files.length} files</span>
                  </div>

                  <p className="text-xs text-zinc-400 mt-3 line-clamp-2 leading-relaxed">
                    {proj.summary}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-zinc-800/80">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onDuplicateProject(proj.id)}
                      title="Duplicate project"
                      className="p-2 rounded-lg bg-[#18181F] hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadProjectBundle(proj)}
                      title="Download project bundle"
                      className="p-2 rounded-lg bg-[#18181F] hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteProject(proj.id)}
                      title="Delete project"
                      className="p-2 rounded-lg bg-[#18181F] hover:bg-red-950/50 border border-zinc-800 text-zinc-400 hover:text-red-400 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenProject(proj)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Open</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
