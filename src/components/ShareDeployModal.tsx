import React, { useState } from 'react';
import { Check, Download, FileCode2, Link2, X } from 'lucide-react';
import type { Project } from '../types/lurk';
import { downloadProjectZip, downloadSingleFileHtml } from '../utils/download';

interface ShareDeployModalProps {
  open: boolean;
  project: Project;
  onClose: () => void;
}

export const ShareDeployModal: React.FC<ShareDeployModalProps> = ({ open, project, onClose }) => {
  const [copied, setCopied] = useState(false);
  if (!open) return null;

  const copyPreviewUrl = async () => {
    if (!project.previewPath) return;
    const url = new URL(project.previewPath, window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      window.prompt('Copy this preview link', url);
    }
  };

  return (
    <div className="modal-layer" role="dialog" aria-modal="true" aria-labelledby="share-title" onClick={onClose}>
      <div className="modal-card share-card" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2 id="share-title">Share / Deploy</h2>
            <p className="muted small">Copy the live preview, download a production ZIP, or export one portable HTML file.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close share menu">
            <X size={18} />
          </button>
        </div>
        <div className="share-actions">
          <button type="button" className="btn share-action" onClick={() => void copyPreviewUrl()} disabled={!project.previewPath}>
            {copied ? <Check size={16} /> : <Link2 size={16} />}
            <span>
              <strong>{copied ? 'Preview URL copied' : 'Copy live preview URL'}</strong>
              <small>Anyone with the link can open this project's current preview.</small>
            </span>
          </button>
          <button type="button" className="btn share-action" onClick={() => downloadProjectZip(project)} disabled={!project.files.length}>
            <Download size={16} />
            <span>
              <strong>Download production ZIP</strong>
              <small>Includes README, vercel.json, and netlify.toml when those files are missing.</small>
            </span>
          </button>
          <button type="button" className="btn share-action" onClick={() => downloadSingleFileHtml(project)} disabled={!project.files.length}>
            <FileCode2 size={16} />
            <span>
              <strong>Export single-file HTML</strong>
              <small>Inlines local CSS and JavaScript into one portable .html file.</small>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
