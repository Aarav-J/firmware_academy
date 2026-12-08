import type { ProjectId } from '../workbench-contracts';
import { notifyLearningStorage } from './syncStorage';

/** A user-created project: named once, locked to one environment forever.
 * Switching environments means creating a new project — this mirrors how a
 * real embedded project is tied to one toolchain from the moment you start it. */
export type SavedProject = {
  id: string;
  name: string;
  profileId: ProjectId;
  createdAt: number;
  updatedAt: number;
};

export const PROJECT_LIST_KEY = 'firmware-academy:project-list';
export const PROJECT_DELETIONS_KEY = 'firmware-academy:project-deletions';
/** Storage key prefix for a locked project's editable files, isolated per project id
 * so two projects on the same environment never share source. */
export const PROJECT_FILES_PREFIX = 'firmware-academy:project-files:';
export const PROJECT_FILES_TOMBSTONES_PREFIX = 'firmware-academy:project-files-tombstones:';
export type ProjectFileTombstone = { path: string; deleted_at: string };

function readList(): SavedProject[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PROJECT_LIST_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is SavedProject =>
      !!item && typeof item === 'object'
      && typeof item.id === 'string' && typeof item.name === 'string'
      && typeof item.profileId === 'string' && typeof item.createdAt === 'number' && typeof item.updatedAt === 'number');
  } catch { return []; }
}

function writeList(list: SavedProject[]): void {
  try {
    localStorage.setItem(PROJECT_LIST_KEY, JSON.stringify(list));
    notifyLearningStorage(PROJECT_LIST_KEY);
  } catch { /* Projects remain usable for this visit even if storage is full. */ }
}

/** Projects ordered by most recently opened first. */
export function listProjects(): SavedProject[] {
  return readList().sort((a, b) => b.updatedAt - a.updatedAt);
}

export function findProject(id: string): SavedProject | undefined {
  return readList().find(item => item.id === id);
}

export function createProject(name: string, profileId: ProjectId): SavedProject {
  const now = Date.now();
  const project: SavedProject = { id: crypto.randomUUID(), name: name.trim() || 'Untitled project', profileId, createdAt: now, updatedAt: now };
  writeList([...readList(), project]);
  return project;
}

/** Bumps a project's position in the recents list when it's opened. */
export function touchProject(id: string): void {
  const list = readList();
  const index = list.findIndex(item => item.id === id);
  if (index < 0) return;
  list[index] = { ...list[index], updatedAt: Date.now() };
  writeList(list);
}

export function deleteProject(id: string): void {
  // Keep deletion intent across offline reloads so a remote copy is not resurrected.
  try {
    const deleted: string[] = JSON.parse(localStorage.getItem(PROJECT_DELETIONS_KEY) || '[]');
    localStorage.setItem(PROJECT_DELETIONS_KEY, JSON.stringify([...new Set([...deleted, id])]));
  } catch { /* Best effort cleanup. */ }
  writeList(readList().filter(item => item.id !== id));
  try {
    localStorage.removeItem(PROJECT_FILES_PREFIX + id);
    localStorage.removeItem(PROJECT_FILES_PREFIX + id + ':timestamps');
    localStorage.removeItem(PROJECT_FILES_TOMBSTONES_PREFIX + id);
  } catch { /* Best effort cleanup. */ }
}

/** Keep the existing files shape; clocks live in a sidecar, never in source files. */
export function saveProjectFiles(id: string, files: Record<string, string>): void {
  const key = PROJECT_FILES_PREFIX + id;
  const previous: Record<string, string> = JSON.parse(localStorage.getItem(key) || '{}');
  if (JSON.stringify(previous) === JSON.stringify(files)) return;
  const clocks: Record<string, string> = JSON.parse(localStorage.getItem(key + ':timestamps') || '{}');
  const deleted: ProjectFileTombstone[] = JSON.parse(localStorage.getItem(PROJECT_FILES_TOMBSTONES_PREFIX + id) || '[]');
  const tombstones = new Map(deleted.map(item => [item.path, item.deleted_at]));
  const nextClock = (path: string) => new Date(Math.max(
    Date.now(), (Date.parse(clocks[path]) || 0) + 1, (Date.parse(tombstones.get(path) ?? '') || 0) + 1,
  )).toISOString();
  for (const path of Object.keys(previous)) {
    if (!(path in files)) {
      tombstones.set(path, nextClock(path));
      delete clocks[path];
    }
  }
  for (const [path, contents] of Object.entries(files)) {
    if (previous[path] !== contents) clocks[path] = nextClock(path);
    tombstones.delete(path);
  }
  // Persist deletion intent first, so an offline reset survives a reload.
  localStorage.setItem(PROJECT_FILES_TOMBSTONES_PREFIX + id, JSON.stringify(
    [...tombstones].map(([path, deleted_at]) => ({ path, deleted_at })),
  ));
  localStorage.setItem(key + ':timestamps', JSON.stringify(clocks));
  localStorage.setItem(key, JSON.stringify(files));
  notifyLearningStorage(key);
}
