import React, { useState, useEffect } from 'react';
import {
  PlusSquare,
  FolderKanban,
  LayoutTemplate,
  Settings,
  Plug,
  Terminal,
  User,
  ChevronRight,
  LogIn,
  LogOut,
} from 'lucide-react';
import { Project } from '../types/lurk';
import { useAuth } from '../contexts/AuthContext';

export const DESKTOP_BREAKPOINT_PX = 768;
export const DESKTOP_MEDIA_QUERY = `(min-width: ${DESKTOP_BREAKPOINT_PX}px)`;

export function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return false;
    }
    return window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
  });

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mql = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const handleChange = (e: MediaQueryListEvent) => {
      setIsDesktop(e.matches);
    };
    setIsDesktop(mql.matches);
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleChange);
      return () => mql.removeEventListener('change', handleChange);
    } else {
      mql.addListener(handleChange);
      return () => mql.removeListener(handleChange);
    }
  }, []);

  return isDesktop;
}

export type NavTab = 'home' | 'workspace' | 'projects' | 'templates' | 'settings' | 'connectors';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  currentProject: Project | null;
  projectCount: number;
  onNewProject: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  currentProject,
  projectCount,
  onNewProject,
}) => {
  const isDesktop = useIsDesktop();
  const { user, openAuthModal, signOut } = useAuth();

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ReactNode;
    count?: number;
  }> = [
    {
      id: 'home',
      label: 'New Project',
      icon: <PlusSquare className="w-4 h-4" />,
    },
    {
      id: 'connectors',
      label: 'Connectors',
      icon: <Plug className="w-4 h-4" />,
    },
    {
      id: 'projects',
      label: 'Projects',
      icon: <FolderKanban className="w-4 h-4" />,
      count: projectCount,
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="w-4 h-4" />,
    },
  ];

  return (
    <aside className="w-60 md:w-[280px] h-full shrink-0 bg-[#0B0D0C] border-r border-white/[0.07] flex flex-col justify-between select-none">
      {/* Top Brand & Navigation */}
      <div className="p-4">
        {!isDesktop && (
          <button
            type="button"
            onClick={onNewProject}
            className="md:hidden flex items-center gap-2.5 px-2 py-1.5 mb-6 text-left w-full group focus:outline-none"
          >
            <img
              src="/lurk-icon.svg?v=3"
              alt=""
              width="28"
              height="28"
              className="w-7 h-7 object-contain"
            />
            <span className="text-lg font-bold tracking-tight text-white">
              Lurk
            </span>
          </button>
        )}

        <nav className="space-y-1" aria-label="Main Navigation">
          {navItems.map((item) => {
            const isActive =
              activeTab === item.id ||
              (item.id === 'home' && activeTab === 'home');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'home') {
                    onNewProject();
                  } else {
                    onSelectTab(item.id);
                  }
                }}
                className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors duration-150 ease-out active:bg-white/[0.08] whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/20'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <span className="flex items-center gap-3 text-white">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {typeof item.count === 'number' && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      isActive ? 'text-emerald-100' : 'text-zinc-500'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Current Project & User Profile */}
      <div className="p-4 border-t border-zinc-800/80 space-y-3">
        {currentProject && (
          <button
            type="button"
            onClick={() => onSelectTab('workspace')}
            className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
              activeTab === 'workspace'
                ? 'bg-[#16161D] border-emerald-500/50'
                : 'bg-white/[0.035] border-white/[0.07] hover:border-emerald-500/30'
            }`}
          >
            <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
              <span>Current project</span>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-500" />
            </div>
            <div className="text-xs font-semibold text-white truncate">
              {currentProject.name}
            </div>
            <div className="text-[11px] text-zinc-400 mt-0.5 flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  currentProject.buildPhase === 'completed'
                    ? 'bg-emerald-500'
                    : 'bg-violet-500 animate-pulse'
                }`}
              />
              <span>
                {currentProject.buildPhase === 'completed'
                  ? 'Ready'
                  : 'Building…'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{currentProject.type}</span>
            </div>
          </button>
        )}

        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          {user ? (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'User avatar'}
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-full border border-zinc-700 object-cover shrink-0"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-white shrink-0">
                    <User className="w-3.5 h-3.5" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white truncate">
                    {user.displayName || 'Developer'}
                  </div>
                  <div className="text-[11px] text-zinc-500 truncate">
                    {user.email ||
                      (user.providerId === 'github.com' ? 'GitHub' : 'Google')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void signOut()}
                title="Sign out"
                aria-label="Sign out"
                className="text-zinc-400 hover:text-white p-1.5 rounded-lg hover:bg-zinc-800/80 transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-300 shrink-0">
                  <User className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white truncate">
                    Guest
                  </div>
                  <div className="text-[11px] text-zinc-500 truncate">
                    Local Workspace
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={openAuthModal}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#18181F] hover:bg-zinc-800 border border-zinc-700/80 text-xs font-medium text-white transition-colors cursor-pointer shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign in</span>
              </button>
            </>
          )}
        </div>
      </div>
    </aside>
  );
};
