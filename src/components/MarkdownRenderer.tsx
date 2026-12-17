import React, { useState } from 'react';
import { Check, Copy, Pencil } from 'lucide-react';

interface MarkdownRendererProps {
  content: string;
  onEditCode?: (code: string, language: string) => void;
}

const LANG_EXT: Record<string, string> = {
  html: 'index.html',
  css: 'styles.css',
  javascript: 'app.js',
  js: 'app.js',
  typescript: 'app.ts',
  ts: 'app.ts',
  json: 'data.json',
  markdown: 'README.md',
  md: 'README.md',
};

export function defaultCodePath(language: string): string {
  const lang = (language || '').toLowerCase().trim();
  return LANG_EXT[lang] || 'snippet.txt';
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*)|(`[^`]+`)|(\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith('**')) {
      nodes.push(<strong key={`${keyPrefix}-b-${idx++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('`')) {
      nodes.push(<code className="inline-code" key={`${keyPrefix}-c-${idx++}`}>{token.slice(1, -1)}</code>);
    } else {
      const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (linkMatch) {
        nodes.push(
          <a key={`${keyPrefix}-a-${idx++}`} href={linkMatch[2]} target="_blank" rel="noopener noreferrer">
            {linkMatch[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function CodeBlock({ code, language, onEditCode }: { code: string; language: string; onEditCode?: (code: string, language: string) => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      const area = document.createElement('textarea');
      area.value = code;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      } finally {
        area.remove();
      }
    }
  };
  const label = language || 'code';
  return (
    <div className="code-block">
      <div className="code-head">
        <span className="code-lang">{label}</span>
        <div className="code-actions">
          <button type="button" className="code-btn" onClick={() => void copy()} aria-label="Copy code">
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          {onEditCode && (
            <button type="button" className="code-btn" onClick={() => onEditCode(code, language)} aria-label="Edit code">
              <Pencil size={14} />
              <span>Edit</span>
            </button>
          )}
        </div>
      </div>
      <pre className="code-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content, onEditCode }) => {
  const parts: React.ReactNode[] = [];
  const fence = /```([a-zA-Z0-9_+#.-]*)\n([\s\S]*?)```/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  const pushText = (raw: string) => {
    const blocks = raw.split(/\n{2,}/);
    blocks.forEach((block) => {
      const trimmed = block.trim();
      if (!trimmed) return;
      if (/^#{1,4}\s/.test(trimmed)) {
        const level = Math.min(4, (trimmed.match(/^#+/) || ['#'])[0].length);
        const text = trimmed.replace(/^#+\s*/, '');
        if (level <= 2) parts.push(<h3 key={`h-${key++}`} className="md-heading">{renderInline(text, `h${key}`)}</h3>);
        else parts.push(<h4 key={`h-${key++}`} className="md-subheading">{renderInline(text, `h${key}`)}</h4>);
        return;
      }
      const lines = trimmed.split('\n');
      if (lines.every((line) => /^[-*]\s+/.test(line) || /^\d+[.)]\s+/.test(line))) {
        const ordered = lines.every((line) => /^\d+[.)]\s+/.test(line));
        const items = lines.map((line, i) => (
          <li key={`li-${key++}-${i}`}>{renderInline(line.replace(/^([-*]|\d+[.)])\s+/, ''), `li${key}-${i}`)}</li>
        ));
        parts.push(ordered ? <ol key={`list-${key++}`} className="md-list">{items}</ol> : <ul key={`list-${key++}`} className="md-list">{items}</ul>);
        return;
      }
      parts.push(
        <p key={`p-${key++}`} className="md-para">
          {lines.map((line, i) => (
            <React.Fragment key={`l-${key}-${i}`}>
              {i > 0 && <br />}
              {renderInline(line, `p${key}-${i}`)}
            </React.Fragment>
          ))}
        </p>
      );
    });
  };

  while ((match = fence.exec(content)) !== null) {
    if (match.index > last) pushText(content.slice(last, match.index));
    parts.push(
      <CodeBlock
        key={`code-${key++}`}
        code={match[2].replace(/\n$/, '')}
        language={match[1]}
        onEditCode={onEditCode}
      />
    );
    last = match.index + match[0].length;
  }
  if (last < content.length) pushText(content.slice(last));

  return <div className="md">{parts.length ? parts : <p className="md-para">{renderInline(content, 'empty')}</p>}</div>;
};
