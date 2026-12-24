import React from 'react';
import { History, RotateCcw, X } from 'lucide-react';
import type { ProjectVersionMeta } from '../types/lurk';

interface HistoryPanelProps {
  open: boolean;
  versions: ProjectVersionMeta[];
  loading: boolean;
  error: string | null;
  restoringId: string | null;
  disabled?: boolean;
  onClose: () => void;
  onRefresh: () => void;
  onRestore: (versionId: string) => void;
}

function formatWhen(value: number): string {
  try {
    return new Date(value).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return String(value);
  }
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  open,
  versions,
  loading,
  error,
  restoringId,
  disabled,
  onClose,
  onRefresh,
  onRestore,
}) => {
  if (!open) return null;
  return (
    <div className="modal-layer" role="dialog" aria-modal="true" aria-labelledby="history-title" onClick={onClose}>
      <div className="modal-card history-card" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2 id="history-title">Project history</h2>
            <p className="muted small">Checkpoints are saved before builds, edits, repairs, and restores. The last 15 stay available.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close history">
            <X size={18} />
          </button>
        </div>
        <div className="row gap-2 history-toolbar">
          <button type="button" className="btn btn-sm" onClick={onRefresh} disabled={loading}>
            <History size={14} /> Refresh
          </button>
        </div>
        {error && <div className="notice notice-error" role="alert">{error}</div>}
        {loading && <p className="muted small">Loading checkpoints…</p>}
        {!loading && versions.length === 0 && (
          <p className="muted small">No checkpoints yet. Lurk saves one before the next AI build, edit, repair, or restore.</p>
        )}
        <div className="history-list">
          {versions.map((version) => (
            <article key={version.id} className="history-item">
              <div className="grow min-w-0">
                <div className="strong truncate">{version.label}</div>
                <div className="muted tiny">{formatWhen(version.createdAt)} · {version.fileCount} file{version.fileCount === 1 ? '' : 's'}</div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={disabled || restoringId === version.id}
                onClick={() => onRestore(version.id)}
              >
                <RotateCcw size={14} />
                {restoringId === version.id ? 'Restoring…' : 'Restore'}
              </button>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
};
