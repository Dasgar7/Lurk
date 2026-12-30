import type { LurkProject } from './projects';

interface EphemeralEntry {
  project: LurkProject;
  expiresAt: number;
}

const TTL_MS = 6 * 60 * 60 * 1000;
const projects = new Map<string, EphemeralEntry>();

function projectKey(uid: string, projectId: string): string {
  return `${uid}::${projectId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)}`;
}

function prune(): void {
  const now = Date.now();
  for (const [key, entry] of projects) {
    if (entry.expiresAt <= now) projects.delete(key);
  }
}

/**
 * Holds an anonymous build in memory only. It is never written to disk and
 * never listed. The preview works while the build is fresh, then expires.
 */
export function saveEphemeralProject(uid: string, project: LurkProject): LurkProject {
  prune();
  projects.set(projectKey(uid, project.id), { project, expiresAt: Date.now() + TTL_MS });
  return project;
}

export function loadEphemeralProject(uid: string, projectId: string): LurkProject | null {
  prune();
  return projects.get(projectKey(uid, projectId))?.project || null;
}

export function deleteEphemeralProject(uid: string, projectId: string): boolean {
  return projects.delete(projectKey(uid, projectId));
}

export function isEphemeralProject(uid: string, projectId: string): boolean {
  prune();
  return projects.has(projectKey(uid, projectId));
}
