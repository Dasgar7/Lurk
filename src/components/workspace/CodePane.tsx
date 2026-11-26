import React, { useState, useEffect, useRef } from 'react';
import { SandpackCodeEditor, useSandpack } from '@codesandbox/sandpack-react';
import { Project, ProjectFile } from '../../types/lurk';
import { normalizeSandpackPath } from '../../utils/sandpackAdapter';

interface CodePaneProps {
  project: Project;
  onUpdateFile: (path: string, newContent: string) => void;
  isAgentBusy: boolean;
  activeFilePath?: string | null;
  onSelectFile?: (path: string) => void;
}

/**
 * Sandpack Code Editor for React projects with debounced 500ms synchronization back to Lurk project files.
 */
const ReactSandpackCodeEditorContent: React.FC<{
  project: Project;
  onUpdateFile: (path: string, newContent: string) => void;
  isReadOnly: boolean;
  activeFilePath?: string | null;
}> = ({ project, onUpdateFile, isReadOnly, activeFilePath }) => {
  const { sandpack } = useSandpack();
  const debounceTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const initialSyncedRef = useRef<boolean>(false);
  const knownProjectFilesRef = useRef<Map<string, string>>(new Map());

  // Keep a map of known project file contents to detect user edits in sandpack
  useEffect(() => {
    const map = new Map<string, string>();
    for (const f of project.files) {
      const norm = normalizeSandpackPath(f.path);
      map.set(norm, f.content ?? '');
      if (norm === '/index.html') {
        map.set('/public/index.html', f.content ?? '');
      }
    }
    knownProjectFilesRef.current = map;
  }, [project.files]);

  // Support opening a specific file when navigated from FilesPane or via Lurk Agent action
  useEffect(() => {
    if (!activeFilePath) return;
    const norm = normalizeSandpackPath(activeFilePath);
    if (sandpack.files[norm] && sandpack.activeFile !== norm) {
      sandpack.openFile(norm);
      return;
    }
    // Check common variations
    const trimmed = activeFilePath.replace(/^(\.\/)+/, '').replace(/^\/+/, '');
    const srcVariant = '/src/' + trimmed;
    if (sandpack.files[srcVariant] && sandpack.activeFile !== srcVariant) {
      sandpack.openFile(srcVariant);
      return;
    }
    if ((norm === '/index.html' || trimmed === 'index.html') && sandpack.files['/public/index.html']) {
      sandpack.openFile('/public/index.html');
      return;
    }
    // Check basename / suffix matching
    for (const key of Object.keys(sandpack.files)) {
      if (key.endsWith('/' + trimmed) || key.toLowerCase() === norm.toLowerCase()) {
        sandpack.openFile(key);
        return;
      }
    }
  }, [activeFilePath, sandpack]);

  // Listen to Sandpack file edits and debounce 500ms to call onUpdateFile
  useEffect(() => {
    if (!initialSyncedRef.current) {
      initialSyncedRef.current = true;
      return;
    }

    if (isReadOnly) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      const known = knownProjectFilesRef.current;
      for (const [normPath, fileObj] of Object.entries(sandpack.files)) {
        const currentCode = typeof fileObj === 'string' ? fileObj : fileObj.code;
        const previousCode = known.get(normPath);

        // If changed compared to Lurk project file
        if (previousCode !== undefined && currentCode !== previousCode) {
          known.set(normPath, currentCode);

          // Map back to Lurk path
          let targetPath = normPath.replace(/^\/+/, '');
          if (normPath === '/public/index.html') {
            const hasExplicitPublic = project.files.some(
              (f) => normalizeSandpackPath(f.path) === '/public/index.html'
            );
            if (!hasExplicitPublic) {
              targetPath = 'index.html';
            }
          }

          onUpdateFile(targetPath, currentCode);
        }
      }
    }, 500);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [sandpack.files, isReadOnly, onUpdateFile, project.files]);

  return (
    <div className="flex-1 w-full h-full min-h-0 min-w-0 bg-[#09090B] overflow-hidden">
      <SandpackCodeEditor
        showTabs={true}
        showLineNumbers={true}
        showInlineErrors={true}
        closableTabs={false}
        readOnly={isReadOnly}
        showReadOnly={isReadOnly}
        style={{ height: '100%', width: '100%', border: 'none' }}
      />
    </div>
  );
};

/**
 * Fallback Code Editor for static projects (HTML/CSS/JS).
 */
const StaticCodeEditorContent: React.FC<{
  project: Project;
  onUpdateFile: (path: string, newContent: string) => void;
  isReadOnly: boolean;
  activeFilePath?: string | null;
  onSelectFile?: (path: string) => void;
}> = ({ project, onUpdateFile, isReadOnly, activeFilePath, onSelectFile }) => {
  const [selectedPath, setSelectedPath] = useState<string>(() => {
    if (activeFilePath && project.files.some((f) => f.path === activeFilePath)) {
      return activeFilePath;
    }
    const html = project.files.find(
      (f) => f.path.toLowerCase() === 'index.html' || f.language === 'html'
    );
    return html?.path || project.files[0]?.path || '';
  });

  const [localContent, setLocalContent] = useState<string>('');
  const debounceTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);

  const currentFile = project.files.find((f) => f.path === selectedPath);

  useEffect(() => {
    if (!activeFilePath) return;
    const cleanActive = activeFilePath.replace(/^(\.\/)+/, '').replace(/^\/+/, '').toLowerCase();
    const found = project.files.find((f) => {
      const norm = f.path.replace(/^(\.\/)+/, '').replace(/^\/+/, '').toLowerCase();
      if (norm === cleanActive) return true;
      if (norm.endsWith('/' + cleanActive)) return true;
      const baseName = norm.split('/').pop();
      return baseName === cleanActive;
    });
    if (found) {
      setSelectedPath(found.path);
    }
  }, [activeFilePath, project.files]);

  useEffect(() => {
    setLocalContent(currentFile?.content ?? '');
  }, [currentFile?.path, currentFile?.updatedAt]);

  const handleChange = (newVal: string) => {
    setLocalContent(newVal);
    if (isReadOnly || !currentFile) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      onUpdateFile(currentFile.path, newVal);
    }, 500);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 h-full bg-[#09090B] overflow-hidden">
      {/* File tab switcher */}
      <div className="h-10 px-3 bg-[#111116] border-b border-zinc-800 flex items-center gap-1.5 overflow-x-auto shrink-0 touch-scroll">
        {project.files.map((file) => {
          const isSelected = file.path === selectedPath;
          return (
            <button
              key={file.path}
              type="button"
              onClick={() => {
                setSelectedPath(file.path);
                onSelectFile?.(file.path);
              }}
              className={`px-3 py-1 rounded-md text-xs font-mono transition-colors shrink-0 cursor-pointer ${
                isSelected
                  ? 'bg-zinc-800 text-white font-semibold border border-zinc-700/80'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
              }`}
            >
              {file.path}
            </button>
          );
        })}
      </div>

      {/* Editor area */}
      <div className="flex-1 p-3 min-h-0 overflow-auto bg-[#09090B]">
        {currentFile ? (
          <textarea
            value={localContent}
            onChange={(e) => handleChange(e.target.value)}
            disabled={isReadOnly}
            readOnly={isReadOnly}
            spellCheck={false}
            className={`w-full h-full p-3 font-mono text-xs leading-relaxed bg-[#0D0D11] border border-zinc-800 rounded-xl resize-none text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-violet-500/80 ${
              isReadOnly ? 'opacity-70 cursor-not-allowed' : ''
            }`}
          />
        ) : (
          <div className="h-full flex items-center justify-center text-xs text-zinc-500 font-mono">
            No file selected
          </div>
        )}
      </div>
    </div>
  );
};

export const CodePane: React.FC<CodePaneProps> = ({
  project,
  onUpdateFile,
  isAgentBusy,
  activeFilePath,
  onSelectFile,
}) => {
  const isReadOnly =
    isAgentBusy ||
    project.buildPhase === 'planning' ||
    project.buildPhase === 'building' ||
    project.buildPhase === 'repairing';

  if (project.kind === 'react') {
    return (
      <ReactSandpackCodeEditorContent
        project={project}
        onUpdateFile={onUpdateFile}
        isReadOnly={isReadOnly}
        activeFilePath={activeFilePath}
      />
    );
  }

  return (
    <StaticCodeEditorContent
      project={project}
      onUpdateFile={onUpdateFile}
      isReadOnly={isReadOnly}
      activeFilePath={activeFilePath}
      onSelectFile={onSelectFile}
    />
  );
};
