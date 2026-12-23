import React, { useEffect, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { defaultCodePath } from './MarkdownRenderer';

interface CodeEditModalProps {
  code: string;
  language: string;
  existingPaths?: string[];
  saveLabel?: string;
  onClose: () => void;
  onSave: (code: string, path: string) => void;
}

export const CodeEditModal: React.FC<CodeEditModalProps> = ({
  code,
  language,
  existingPaths = [],
  saveLabel = 'Save code',
  onClose,
  onSave,
}) => {
  const [draft, setDraft] = useState(code);
  const [path, setPath] = useState(defaultCodePath(language));
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setDraft(code);
    setPath(defaultCodePath(language));
    setCopied(false);
  }, [code, language]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="modal-layer" role="dialog" aria-modal="true" aria-labelledby="code-edit-title" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="modal-card code-modal">
        <div className="modal-head">
          <div>
            <h2 id="code-edit-title">Edit code</h2>
            <p className="muted small">The whole code block is here. Nothing is clipped.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close code editor">
            <X size={18} />
          </button>
        </div>

        <label className="field-label" htmlFor="code-edit-path">File path</label>
        <input
          id="code-edit-path"
          className="input"
          list="code-path-options"
          value={path}
          onChange={(e) => setPath(e.target.value)}
          placeholder="index.html"
          autoCapitalize="off"
          autoCorrect="off"
        />
        <datalist id="code-path-options">
          {existingPaths.map((p) => <option key={p} value={p} />)}
        </datalist>

        <label className="field-label" htmlFor="code-edit-body">Code</label>
        <textarea
          id="code-edit-body"
          className="input code-textarea"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          rows={16}
        />

        <div className="modal-actions">
          <button type="button" className="btn" onClick={() => void copy()}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? 'Copied' : 'Copy all'}
          </button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={!draft.trim() || !path.trim()} onClick={() => onSave(draft, path.trim())}>
            {saveLabel}
          </button>
        </div>
      </section>
    </div>
  );
};
