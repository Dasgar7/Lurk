import React, { useState, useMemo } from 'react';
import {
  Folder,
  FolderOpen,
  ChevronRight,
  ChevronDown,
  FileCode,
  FileText,
  FileJson,
  Image as ImageIcon,
  File,
} from 'lucide-react';
import { Project, ProjectFile } from '../../types/lurk';

interface FilesPaneProps {
  project: Project;
  onOpenFileInCodeTab: (filePath: string) => void;
}

interface TreeNode {
  name: string;
  fullPath: string;
  isFolder: boolean;
  file?: ProjectFile;
  children: Map<string, TreeNode>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function getFileIcon(path: string) {
  const ext = path.split('.').pop()?.toLowerCase() || '';
  if (ext === 'tsx' || ext === 'ts') {
    return <FileCode className="w-4 h-4 text-blue-400 shrink-0" />;
  }
  if (ext === 'jsx' || ext === 'js') {
    return <FileCode className="w-4 h-4 text-amber-400 shrink-0" />;
  }
  if (ext === 'css') {
    return <FileText className="w-4 h-4 text-cyan-400 shrink-0" />;
  }
  if (ext === 'html') {
    return <FileCode className="w-4 h-4 text-orange-400 shrink-0" />;
  }
  if (ext === 'json') {
    return <FileJson className="w-4 h-4 text-emerald-400 shrink-0" />;
  }
  if (['png', 'jpg', 'jpeg', 'svg', 'webp', 'gif'].includes(ext)) {
    return <ImageIcon className="w-4 h-4 text-purple-400 shrink-0" />;
  }
  return <File className="w-4 h-4 text-zinc-400 shrink-0" />;
}

export const FilesPane: React.FC<FilesPaneProps> = ({
  project,
  onOpenFileInCodeTab,
}) => {
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(
    () => new Set()
  );

  const toggleFolder = (folderPath: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) {
        next.delete(folderPath);
      } else {
        next.add(folderPath);
      }
      return next;
    });
  };

  const treeRoot = useMemo(() => {
    const root: TreeNode = {
      name: '',
      fullPath: '',
      isFolder: true,
      children: new Map(),
    };

    for (const file of project.files) {
      const parts = file.path.replace(/^\/+/, '').split('/');
      let current = root;

      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isLeaf = i === parts.length - 1;
        const subPath = parts.slice(0, i + 1).join('/');

        if (!current.children.has(part)) {
          current.children.set(part, {
            name: part,
            fullPath: subPath,
            isFolder: !isLeaf,
            file: isLeaf ? file : undefined,
            children: new Map(),
          });
        }
        current = current.children.get(part)!;
      }
    }

    return root;
  }, [project.files]);

  const lastChangedSet = useMemo(() => {
    const s = new Set<string>();
    if (project.lastChangedPaths) {
      for (const p of project.lastChangedPaths) {
        s.add(p.replace(/^\/+/, '').toLowerCase());
      }
    }
    return s;
  }, [project.lastChangedPaths]);

  const renderTree = (node: TreeNode, depth = 0): React.ReactNode => {
    const sortedChildren = Array.from(node.children.values()).sort((a, b) => {
      if (a.isFolder && !b.isFolder) return -1;
      if (!a.isFolder && b.isFolder) return 1;
      return a.name.localeCompare(b.name);
    });

    return sortedChildren.map((child) => {
      const isCollapsed = collapsedFolders.has(child.fullPath);
      const isChanged =
        !child.isFolder &&
        lastChangedSet.has(child.fullPath.replace(/^\/+/, '').toLowerCase());

      if (child.isFolder) {
        return (
          <div key={child.fullPath} className="select-none">
            <button
              type="button"
              onClick={() => toggleFolder(child.fullPath)}
              style={{ paddingLeft: `${depth * 16 + 12}px` }}
              className="w-full flex items-center gap-2 py-1.5 hover:bg-zinc-800/60 text-xs text-zinc-300 hover:text-white rounded-lg transition-colors cursor-pointer text-left"
            >
              {isCollapsed ? (
                <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              )}
              {isCollapsed ? (
                <Folder className="w-4 h-4 text-violet-400 shrink-0" />
              ) : (
                <FolderOpen className="w-4 h-4 text-violet-400 shrink-0" />
              )}
              <span className="font-semibold truncate">{child.name}</span>
            </button>

            {!isCollapsed && renderTree(child, depth + 1)}
          </div>
        );
      }

      // File item
      const sizeBytes = child.file?.content?.length || 0;

      return (
        <button
          key={child.fullPath}
          type="button"
          onClick={() => onOpenFileInCodeTab(child.fullPath)}
          style={{ paddingLeft: `${depth * 16 + 28}px` }}
          className="w-full flex items-center justify-between gap-3 pr-3 py-1.5 hover:bg-zinc-800/80 rounded-lg text-xs font-mono transition-colors group cursor-pointer text-left"
        >
          <div className="flex items-center gap-2 min-w-0 truncate">
            {getFileIcon(child.name)}
            <span className="text-zinc-200 group-hover:text-white truncate">
              {child.name}
            </span>
            {isChanged && (
              <span
                className="w-2 h-2 rounded-full bg-violet-400 shrink-0 animate-pulse"
                title="New or edited in last build"
              />
            )}
          </div>
          <span className="text-[11px] text-zinc-500 group-hover:text-zinc-400 shrink-0 font-sans tabular-nums">
            {formatBytes(sizeBytes)}
          </span>
        </button>
      );
    });
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 h-full bg-[#09090B] overflow-hidden">
      <div className="h-10 px-4 border-b border-zinc-800 bg-[#0D0D11] flex items-center justify-between shrink-0">
        <div className="text-xs font-semibold text-zinc-300">Project Files</div>
        <div className="text-xs text-zinc-500 font-mono">
          {project.files.length} {project.files.length === 1 ? 'file' : 'files'}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-2 space-y-0.5 touch-scroll">
        {project.files.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500 font-mono">
            No files in project yet.
          </div>
        ) : (
          renderTree(treeRoot)
        )}
      </div>
    </div>
  );
};
