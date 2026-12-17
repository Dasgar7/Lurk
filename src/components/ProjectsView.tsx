import React, { useMemo, useState } from 'react';
import { ArrowLeft, Download, FolderOpen, Plus, Search, Trash2 } from 'lucide-react';
import type { Project } from '../types/lurk';
import { downloadProjectZip } from '../utils/download';

interface ProjectsViewProps {
  projects: Project[];
  onOpen: (project: Project) => void;
  onDelete: (id: string) => void;
  onNew: () => void;
  onBack?: () => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({ projects, onOpen, onDelete, onNew, onBack }) => {
  const [query, setQuery] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => `${p.name} ${p.prompt} ${p.archetype}`.toLowerCase().includes(q));
  }, [projects, query]);

  return (
    <div className="page-view">
      <header className="page-topbar">
        <div className="row gap-3 min-w-0">
          {onBack && (
            <button type="button" className="icon-btn" onClick={onBack} aria-label="Back">
              <ArrowLeft size={18} />
            </button>
          )}
          <img src="/lurk-icon.svg?v=4" alt="" width="30" height="30" className="brand-logo" />
          <div className="min-w-0">
            <h1 className="page-title">Projects</h1>
            <p className="muted small">{projects.length} saved {projects.length === 1 ? 'project' : 'projects'}</p>
          </div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={onNew}>
          <Plus size={16} /> New
        </button>
      </header>

      <main className="page-content">
        <div className="search-wrap">
          <Search size={17} />
          <input
            className="input search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects"
            aria-label="Search projects"
          />
        </div>

        {visible.length === 0 ? (
          <div className="empty-state card">
            <div className="empty-icon"><FolderOpen size={26} /></div>
            <h2>{projects.length === 0 ? 'No projects yet' : 'No matching projects'}</h2>
            <p className="muted">{projects.length === 0 ? 'Describe an app, website, tool, or game and Lurk will build it with GNX Smith.' : 'Try a different search word.'}</p>
            {projects.length === 0 && (
              <button type="button" className="btn btn-primary" onClick={onNew}>
                <Plus size={16} /> Build your first project
              </button>
            )}
          </div>
        ) : (
          <div className="projects-grid">
            {visible.map((project) => (
              <article key={project.id} className="project-card card">
                <button type="button" className="project-open" onClick={() => onOpen(project)}>
                  <span className="badge">{project.archetype}</span>
                  <h2>{project.name}</h2>
                  <p className="muted small line-clamp-3">{project.summary || project.prompt}</p>
                  <div className="project-meta muted small">
                    <span>{project.files.length} files</span>
                    <span>·</span>
                    <span>{new Date(project.updatedAt).toLocaleDateString()}</span>
                    <span>·</span>
                    <span>GNX Smith</span>
                  </div>
                </button>
                <div className="project-actions">
                  <button type="button" className="btn btn-sm" onClick={() => downloadProjectZip(project)} aria-label={`Download ${project.name}`}>
                    <Download size={15} /> ZIP
                  </button>
                  {confirmId === project.id ? (
                    <>
                      <button type="button" className="btn btn-sm btn-danger-solid" onClick={() => { onDelete(project.id); setConfirmId(null); }}>
                        Delete
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => setConfirmId(null)}>Keep</button>
                    </>
                  ) : (
                    <button type="button" className="icon-btn danger" onClick={() => setConfirmId(project.id)} aria-label={`Delete ${project.name}`}>
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};
