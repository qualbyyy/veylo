import { APP_CONFIG, storageKey } from './appConfig';

export interface RecentProjectItem {
  id: string;
  name: string;
  format: string;
  path?: string;
  itemCount?: number;
  openedAt: number;
}

const STORAGE_KEY = storageKey('recent-projects:v1');
const MAX_RECENT_PROJECTS = 12;

const recentListeners = new Set<() => void>();

export function subscribeRecentProjects(listener: () => void): () => void {
  recentListeners.add(listener);
  return () => {
    recentListeners.delete(listener);
  };
}

function notifyRecentListeners(): void {
  for (const listener of recentListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function inferRecentFormatFromFileName(fileName: string): string {
  const match = /\.([a-z0-9_-]+)$/i.exec(fileName.trim());
  return match ? match[1].toLowerCase() : APP_CONFIG.fileExtension;
}

export function loadRecentProjects(): RecentProjectItem[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RecentProjectItem => {
        if (!item || typeof item !== 'object') return false;
        const rec = item as Record<string, unknown>;
        return (
          typeof rec.id === 'string' &&
          typeof rec.name === 'string' &&
          typeof rec.format === 'string' &&
          typeof rec.openedAt === 'number'
        );
      })
      .slice(0, MAX_RECENT_PROJECTS);
  } catch {
    return [];
  }
}

function saveRecentProjects(items: RecentProjectItem[]): void {
  const capped = items.slice(0, MAX_RECENT_PROJECTS);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(capped));
    }
  } catch {
    // Ignore storage quota / privacy mode failures
  }
  notifyRecentListeners();
}

export function recordRecentProject(
  input: Omit<RecentProjectItem, 'id' | 'openedAt'> & { openedAt?: number }
): RecentProjectItem[] {
  const existing = loadRecentProjects();
  const normalizedPath = input.path?.trim() || undefined;
  const format = input.format?.trim() || APP_CONFIG.fileExtension;
  const dedupeKey = normalizedPath
    ? `path:${normalizedPath.toLowerCase()}`
    : `name:${format}:${input.name.trim().toLowerCase()}`;

  const nextItem: RecentProjectItem = {
    id: dedupeKey,
    name: input.name.trim() || 'Без названия',
    format,
    ...(normalizedPath ? { path: normalizedPath } : {}),
    ...(typeof input.itemCount === 'number' ? { itemCount: input.itemCount } : {}),
    openedAt: input.openedAt ?? Date.now(),
  };

  const merged = [nextItem, ...existing.filter((item) => item.id !== dedupeKey)].slice(
    0,
    MAX_RECENT_PROJECTS
  );
  saveRecentProjects(merged);
  return merged;
}

export function removeRecentProject(id: string): RecentProjectItem[] {
  const next = loadRecentProjects().filter((item) => item.id !== id);
  saveRecentProjects(next);
  return next;
}

export function clearRecentProjects(): void {
  saveRecentProjects([]);
}
