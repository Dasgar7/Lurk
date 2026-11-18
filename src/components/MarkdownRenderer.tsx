import React, { useState } from 'react';
import { Copy, Check } from 'lucide-react';

interface MarkdownRendererProps {
  content: string;
  className?: string;
}

interface CodeBlockProps {
  code: string;
  language?: string;
}

const CodeBlock: React.FC<CodeBlockProps> = ({ code, language }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="my-2.5 rounded-xl border border-zinc-800 bg-[#0c0c12] overflow-hidden text-xs font-mono">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#14141e] border-b border-zinc-800 text-zinc-400">
        <span className="text-[11px] uppercase tracking-wider">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 text-[11px] hover:text-white transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-400" />
              <span className="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-zinc-200 leading-relaxed text-[12px]">
        <code>{code}</code>
      </pre>
    </div>
  );
};

// Inline markdown parser (bold, italic, code, link)
function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches inline code (`code`), bold (**text**), italic (*text* or _text_), links ([text](url))
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|__[^_]+__|_[^_]+_|\[[^\]]+\]\([^)]+\))/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `inline-${match.index}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={key} className="px-1.5 py-0.5 rounded bg-zinc-800/80 text-violet-300 font-mono text-[0.85em]">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('__') && token.endsWith('__')) {
      nodes.push(
        <strong key={key} className="font-semibold text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key} className="italic text-zinc-200">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('_') && token.endsWith('_')) {
      nodes.push(
        <em key={key} className="italic text-zinc-200">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('[') && token.includes('](')) {
      const linkMatch = token.match(/\[([^\]]+)\]\(([^)]+)\)/);
      if (linkMatch) {
        nodes.push(
          <a
            key={key}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            className="text-violet-400 hover:text-violet-300 underline underline-offset-2"
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(token);
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content, className = '' }) => {
  if (!content) return null;

  // 1. Split text into code blocks and normal markdown segments
  const segments: Array<{ type: 'code'; code: string; language?: string } | { type: 'markdown'; text: string }> = [];
  const codeBlockRegex = /```([a-zA-Z0-9_\-+]*)\n([\s\S]*?)(?:```|$)/g;

  let lastIdx = 0;
  let codeMatch: RegExpExecArray | null;

  while ((codeMatch = codeBlockRegex.exec(content)) !== null) {
    if (codeMatch.index > lastIdx) {
      segments.push({
        type: 'markdown',
        text: content.slice(lastIdx, codeMatch.index),
      });
    }
    segments.push({
      type: 'code',
      language: codeMatch[1]?.trim() || undefined,
      code: codeMatch[2]?.replace(/\n$/, '') || '',
    });
    lastIdx = codeBlockRegex.lastIndex;
  }

  if (lastIdx < content.length) {
    segments.push({
      type: 'markdown',
      text: content.slice(lastIdx),
    });
  }

  return (
    <div className={`space-y-2 text-zinc-200 text-base sm:text-[17px] leading-relaxed break-words ${className}`}>
      {segments.map((segment, segIdx) => {
        if (segment.type === 'code') {
          return <CodeBlock key={`code-${segIdx}`} code={segment.code} language={segment.language} />;
        }

        // Parse markdown lines
        const lines = segment.text.split('\n');
        const elements: React.ReactNode[] = [];
        let i = 0;

        while (i < lines.length) {
          const line = lines[i];
          const trimmed = line.trim();

          // Empty line
          if (!trimmed) {
            i++;
            continue;
          }

          // Headers
          if (line.startsWith('# ')) {
            elements.push(
              <h1 key={`h1-${i}`} className="text-lg sm:text-xl font-bold text-white mt-3 mb-1.5">
                {renderInline(line.slice(2))}
              </h1>
            );
            i++;
            continue;
          }
          if (line.startsWith('## ')) {
            elements.push(
              <h2 key={`h2-${i}`} className="text-base sm:text-lg font-semibold text-white mt-2.5 mb-1">
                {renderInline(line.slice(3))}
              </h2>
            );
            i++;
            continue;
          }
          if (line.startsWith('### ')) {
            elements.push(
              <h3 key={`h3-${i}`} className="text-sm sm:text-base font-semibold text-zinc-100 mt-2 mb-1">
                {renderInline(line.slice(4))}
              </h3>
            );
            i++;
            continue;
          }

          // Numbered list (e.g. "1. Item" or "1) Item")
          const numMatch = line.match(/^(\s*)(\d+)[\.\)]\s+(.*)/);
          if (numMatch) {
            const listItems: Array<{ num: number; text: string }> = [];
            let startNum = parseInt(numMatch[2], 10);
            
            while (i < lines.length) {
              const currentLine = lines[i];
              const match = currentLine.match(/^(\s*)(\d+)[\.\)]\s+(.*)/);
              if (match) {
                listItems.push({
                  num: parseInt(match[2], 10),
                  text: match[3],
                });
                i++;
              } else if (currentLine.trim() && (currentLine.startsWith('    ') || currentLine.startsWith('\t'))) {
                // Continuation of previous item
                if (listItems.length > 0) {
                  listItems[listItems.length - 1].text += ' ' + currentLine.trim();
                }
                i++;
              } else {
                break;
              }
            }

            elements.push(
              <ol key={`ol-${i}`} start={startNum} className="space-y-1 my-2 pl-1 list-none">
                {listItems.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-zinc-200">
                    <span className="font-mono text-xs font-semibold text-violet-400 shrink-0 mt-0.5 select-none w-5 text-right">
                      {idx + 1}.
                    </span>
                    <span className="flex-1">{renderInline(item.text)}</span>
                  </li>
                ))}
              </ol>
            );
            continue;
          }

          // Bullet list (e.g. "* Item", "- Item", "• Item")
          const bulletMatch = line.match(/^(\s*)([\*\-•])\s+(.*)/);
          if (bulletMatch) {
            const listItems: string[] = [];

            while (i < lines.length) {
              const currentLine = lines[i];
              const match = currentLine.match(/^(\s*)([\*\-•])\s+(.*)/);
              if (match) {
                listItems.push(match[3]);
                i++;
              } else if (currentLine.trim() && (currentLine.startsWith('    ') || currentLine.startsWith('\t'))) {
                if (listItems.length > 0) {
                  listItems[listItems.length - 1] += ' ' + currentLine.trim();
                }
                i++;
              } else {
                break;
              }
            }

            elements.push(
              <ul key={`ul-${i}`} className="space-y-1 my-2 pl-1 list-none">
                {listItems.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-zinc-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-violet-400 shrink-0 mt-2 select-none" />
                    <span className="flex-1">{renderInline(item)}</span>
                  </li>
                ))}
              </ul>
            );
            continue;
          }

          // Regular paragraph: gather consecutive lines into a single paragraph
          const paragraphLines: string[] = [line];
          i++;

          while (
            i < lines.length &&
            lines[i].trim() &&
            !lines[i].startsWith('#') &&
            !lines[i].match(/^(\s*)(\d+)[\.\)]\s+/) &&
            !lines[i].match(/^(\s*)([\*\-•])\s+/)
          ) {
            paragraphLines.push(lines[i]);
            i++;
          }

          elements.push(
            <p key={`p-${i}`} className="leading-relaxed">
              {renderInline(paragraphLines.join(' '))}
            </p>
          );
        }

        return <React.Fragment key={`seg-${segIdx}`}>{elements}</React.Fragment>;
      })}
    </div>
  );
};
