import React, { useEffect, useMemo, useState } from 'react';
import { Download, MoreHorizontal, Star, Trash2 } from 'lucide-react';
import type { Project } from '../types/lurk';
import { useAuth } from '../contexts/AuthContext';
import { downloadProjectZip } from '../utils/download';
import { UserAvatar } from './UserAvatar';

interface ProjectCardProps {
  project: Project;
  onOpen: (project: Project) => void;
  onDelete?: (id: string) => void;
  compact?: boolean;
}

function timeAgo(timestamp: number): string {
  const seconds = Math.max(1, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`;
  return `${Math.round(months / 12)} year${months < 18 ? '' : 's'} ago`;
}

const STAR_KEY = 'lurk-starred-projects';

function readStars(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STAR_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function writeStars(ids: string[]): void {
  try {
    localStorage.setItem(STAR_KEY, JSON.stringify(ids.slice(0, 200)));
  } catch {
    // ignore
  }
}

export const ProjectCard: React.FC<ProjectCardProps> = ({ project, onOpen, onDelete, compact = false }) => {
  const { user } = useAuth();
  const [starred, setStarred] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const previewSrc = useMemo(() => {
    if (!project.previewPath) return '';
    const join = project.previewPath.includes('?') ? '&' : '?';
    return `${project.previewPath}${join}thumb=${project.updatedAt}`;
  }, [project.previewPath, project.updatedAt]);

  useEffect(() => {
    setStarred(readStars().includes(project.id));
  }, [project.id]);

  const toggleStar = () => {
    const current = readStars();
    const next = current.includes(project.id) ? current.filter((id) => id !== project.id) : [project.id, ...current];
    writeStars(next);
    setStarred(next.includes(project.id));
  };

  const authorName = user?.displayName?.trim() || user?.email?.split('@')[0] || 'Lurk maker';

  return (
    <article className={`project-card-v2 ${compact ? 'compact' : ''} ${menuOpen ? 'menu-open' : ''}`}>
      <button type="button" className="project-thumb" onClick={() => onOpen(project)} aria-label={`Open ${project.name}`}>
        {previewSrc ? (
          <iframe
            title={`${project.name} preview`}
            src={previewSrc}
            loading="lazy"
            tabIndex={-1}
            aria-hidden="true"
            sandbox="allow-scripts allow-forms allow-modals allow-popups"
          />
        ) : (
          <span className="project-thumb-empty">{project.archetype}</span>
        )}
      </button>

      <div className="project-card-body">
        <div className="project-card-top">
          <button type="button" className="project-title-btn" onClick={() => onOpen(project)}>
            <strong className="truncate">{project.name}</strong>
          </button>
          <div className="project-card-tools">
            <button
              type="button"
              className={`icon-btn icon-btn-sm star-btn ${starred ? 'starred' : ''}`}
              onClick={toggleStar}
              aria-label={starred ? `Unstar ${project.name}` : `Star ${project.name}`}
              aria-pressed={starred}
              title={starred ? 'Starred' : 'Star this project'}
            >
              <Star size={15} fill={starred ? 'currentColor' : 'none'} />
            </button>
            <div className="project-menu-wrap">
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                onClick={() => setMenuOpen((open) => !open)}
                aria-label={`More options for ${project.name}`}
                aria-expanded={menuOpen}
              >
                <MoreHorizontal size={16} />
              </button>
              {menuOpen && (
                <div className="project-menu" role="menu">
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onOpen(project); }}>
                    Open
                  </button>
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); void downloadProjectZip(project); }}>
                    <Download size={14} /> Download ZIP
                  </button>
                  {onDelete && (
                    confirmDelete ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="danger"
                        onClick={() => { setMenuOpen(false); setConfirmDelete(false); onDelete(project.id); }}
                      >
                        <Trash2 size={14} /> Delete for good
                      </button>
                    ) : (
                      <button type="button" role="menuitem" className="danger" onClick={() => setConfirmDelete(true)}>
                        <Trash2 size={14} /> Delete
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="project-card-meta">
          <span className="project-author">
            <UserAvatar src={user?.photoURL} fallbackSize={14} />
            <span className="truncate">{authorName}</span>
          </span>
          <span className="project-time">{timeAgo(project.updatedAt)}</span>
        </div>
      </div>
    </article>
  );
};

export default ProjectCard;
