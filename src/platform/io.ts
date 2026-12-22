import type { DragDropEvent } from '@tauri-apps/api/webview';
import { APP_CONFIG, storageKey } from '../core/appConfig';

export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface OpenedFile {
  name: string;
  path?: string;
  bytes: Uint8Array;
}

export interface SaveFileOptions {
  defaultName: string;
  filters?: FileFilter[];
  currentPath?: string;
}

export const IS_WEB_DEMO: boolean = import.meta.env.VITE_WEB_DEMO === 'true';

export function isTauri(): boolean {
  if (IS_WEB_DEMO) return false;
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function httpFetch(
  input: string | URL | Request,
  init?: RequestInit
): Promise<Response> {
  if (isTauri()) {
    const { fetch: tauriFetch } = await import('@tauri-apps/plugin-http');
    return tauriFetch(input, init);
  }
  return globalThis.fetch(input, init);
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!/^(https?:\/\/|mailto:)/i.test(url)) {
    throw new Error('Поддерживаются только ссылки http, https и mailto');
  }
  if (isTauri()) {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url);
    return;
  }
  globalThis.open(url, '_blank', 'noopener,noreferrer');
}

export async function readFileBytes(path: string): Promise<Uint8Array> {
  if (!isTauri()) {
    throw new Error(`Чтение локальных путей доступно только в приложении ${APP_CONFIG.name}`);
  }
  const { readFile } = await import('@tauri-apps/plugin-fs');
  return readFile(path);
}

export async function pickOpenFile(options?: {
  title?: string;
  filters?: FileFilter[];
}): Promise<OpenedFile | null> {
  if (isTauri()) {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const selected = await open({
        title: options?.title,
        multiple: false,
        directory: false,
        filters: options?.filters,
      });
      if (typeof selected !== 'string') {
        return null;
      }
      const bytes = await readFileBytes(selected);
      const name = selected.split(/[\\/]/).pop() || 'file';
      return { name, path: selected, bytes };
    } catch (err) {
      console.warn(
        `${APP_CONFIG.name}: не удалось прочитать файл через fs, пробуем file input`,
        err
      );
      return pickOpenFileViaInput(options);
    }
  }

  return pickOpenFileViaInput(options);
}

export interface PickedMediaFile {
  name: string;
  /** Абсолютный путь на диске (Tauri) или blob: URL (браузер/веб-демо). Без Vec<u8>. */
  sourcePath: string;
  fileSizeBytes?: number;
}

const MEDIA_FILTERS: FileFilter[] = [
  {
    name: 'Медиафайлы (Видео / Аудио / Изображения)',
    extensions: [
      'mp4',
      'mov',
      'mkv',
      'webm',
      'avi',
      'm4v',
      'mp3',
      'wav',
      'flac',
      'ogg',
      'm4a',
      'aac',
      'png',
      'jpg',
      'jpeg',
      'webp',
      'gif',
    ],
  },
];

/**
 * Выбор медиафайлов без чтения их содержимого в память (только пути в Tauri или blob: URL в браузере).
 */
export async function pickMediaFiles(): Promise<PickedMediaFile[]> {
  if (isTauri()) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
      title: 'Импорт медиафайлов',
      multiple: true,
      directory: false,
      filters: MEDIA_FILTERS,
    });
    if (!selected) return [];
    const paths = Array.isArray(selected) ? selected : [selected];
    return paths
      .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      .map((p) => ({
        name: p.split(/[\\/]/).pop() || 'media',
        sourcePath: p,
      }));
  }

  if (typeof document === 'undefined') return [];
  return new Promise<PickedMediaFile[]>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'video/*,audio/*,image/*';
    let settled = false;
    const finish = (items: PickedMediaFile[]) => {
      if (settled) return;
      settled = true;
      resolve(items);
    };
    input.onchange = () => {
      const files = Array.from(input.files ?? []);
      finish(
        files.map((file) => ({
          name: file.name,
          sourcePath: URL.createObjectURL(file),
          fileSizeBytes: file.size,
        }))
      );
    };
    input.addEventListener('cancel', () => finish([]), { once: true });
    input.click();
  });
}

/**
 * Выбор файла cookies.txt (Netscape format) для yt-dlp.
 * Возвращается только путь — содержимое файла не читается в память JS.
 */
export async function pickCookiesFile(): Promise<string | null> {
  if (!isTauri()) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const selected = await open({
    title: 'Выбрать cookies.txt для YouTube',
    multiple: false,
    directory: false,
    filters: [{ name: 'Cookies (Netscape .txt)', extensions: ['txt'] }],
  });
  return typeof selected === 'string' && selected.trim() ? selected.trim() : null;
}

/**
 * Выбор пути для экспорта видео (без передачи байтов через JS).
 */
export async function pickExportOutputPath(
  defaultName: string,
  format: 'mp4' | 'webm' | 'mov'
): Promise<string | null> {
  if (!isTauri()) {
    return null;
  }
  const { save } = await import('@tauri-apps/plugin-dialog');
  const selected = await save({
    title: 'Экспорт видео',
    defaultPath: defaultName.toLowerCase().endsWith(`.${format}`)
      ? defaultName
      : `${defaultName}.${format}`,
    filters: [{ name: `Видео (${format.toUpperCase()})`, extensions: [format] }],
  });
  return typeof selected === 'string' && selected.trim() ? selected : null;
}

async function pickOpenFileViaInput(options?: {
  title?: string;
  filters?: FileFilter[];
}): Promise<OpenedFile | null> {
  if (typeof document === 'undefined') {
    return null;
  }

  return new Promise<OpenedFile | null>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (options?.filters?.length) {
      input.accept = options.filters
        .flatMap((filter) => filter.extensions.map((ext) => `.${ext}`))
        .join(',');
    }

    let settled = false;
    let cancelTimer: number | null = null;
    const finish = (value: OpenedFile | null) => {
      if (settled) return;
      settled = true;
      if (cancelTimer !== null) {
        window.clearTimeout(cancelTimer);
        cancelTimer = null;
      }
      window.removeEventListener('focus', handleFocusBack);
      input.removeEventListener('cancel', handleCancel);
      resolve(value);
    };

    const handleCancel = () => finish(null);

    const handleFocusBack = () => {
      cancelTimer = window.setTimeout(() => {
        if (!settled && !input.files?.length) {
          finish(null);
        }
      }, 1500);
    };

    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        finish(null);
        return;
      }
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        finish({ name: file.name, bytes });
      } catch {
        finish(null);
      }
    };

    input.addEventListener('cancel', handleCancel, { once: true });
    window.addEventListener('focus', handleFocusBack, { once: true });
    input.click();
  });
}

export async function saveFileBytes(
  data: Uint8Array,
  options: SaveFileOptions
): Promise<string | null> {
  if (isTauri()) {
    let targetPath = options.currentPath;
    if (!targetPath) {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const selected = await save({
        defaultPath: options.defaultName,
        filters: options.filters,
      });
      if (!selected) {
        return null;
      }
      targetPath = selected;
    }
    const { writeFile } = await import('@tauri-apps/plugin-fs');
    await writeFile(targetPath, data);
    return targetPath;
  }

  if (typeof document !== 'undefined') {
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    const blob = new Blob([copy.buffer]);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = options.defaultName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return options.defaultName;
}

const MEMORY_CONFIG_FALLBACK = new Map<string, string>();
const MEMORY_BYTES_FALLBACK = new Map<string, Uint8Array>();

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 8192;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function ensureAppConfigDir(relPath: string): Promise<void> {
  const { BaseDirectory, mkdir } = await import('@tauri-apps/plugin-fs');
  const parts = relPath.split('/').filter(Boolean);
  const dir = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
  if (dir) {
    await mkdir(dir, { baseDir: BaseDirectory.AppConfig, recursive: true });
  }
}

export async function readAppConfigBytes(relPath: string): Promise<Uint8Array | null> {
  if (isTauri()) {
    const { BaseDirectory, exists, readFile } = await import('@tauri-apps/plugin-fs');
    const found = await exists(relPath, { baseDir: BaseDirectory.AppConfig });
    if (!found) return null;
    return readFile(relPath, { baseDir: BaseDirectory.AppConfig });
  }

  if (typeof localStorage !== 'undefined') {
    const raw = localStorage.getItem(storageKey(`bytes:${relPath}`));
    return raw ? base64ToBytes(raw) : null;
  }
  return MEMORY_BYTES_FALLBACK.get(relPath) ?? null;
}

export async function writeAppConfigBytes(
  relPath: string,
  data: Uint8Array
): Promise<void> {
  if (isTauri()) {
    const { BaseDirectory, writeFile } = await import('@tauri-apps/plugin-fs');
    await ensureAppConfigDir(relPath);
    await writeFile(relPath, data, { baseDir: BaseDirectory.AppConfig });
    return;
  }

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(storageKey(`bytes:${relPath}`), bytesToBase64(data));
      return;
    } catch {
      // Fallback to memory cache on QuotaExceededError
    }
  }
  MEMORY_BYTES_FALLBACK.set(relPath, data);
}

export async function readAppConfigText(relPath: string): Promise<string | null> {
  if (isTauri()) {
    const { BaseDirectory, exists, readTextFile } = await import('@tauri-apps/plugin-fs');
    const found = await exists(relPath, { baseDir: BaseDirectory.AppConfig });
    if (!found) {
      return null;
    }
    return readTextFile(relPath, { baseDir: BaseDirectory.AppConfig });
  }

  if (typeof localStorage !== 'undefined') {
    return localStorage.getItem(storageKey(relPath));
  }
  return MEMORY_CONFIG_FALLBACK.get(relPath) ?? null;
}

export async function writeAppConfigText(
  relPath: string,
  content: string
): Promise<void> {
  if (isTauri()) {
    const { BaseDirectory, writeTextFile } = await import('@tauri-apps/plugin-fs');
    await ensureAppConfigDir(relPath);
    await writeTextFile(relPath, content, { baseDir: BaseDirectory.AppConfig });
    return;
  }

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(storageKey(relPath), content);
      return;
    } catch {
      // Fallback to memory cache on QuotaExceededError
    }
  }
  MEMORY_CONFIG_FALLBACK.set(relPath, content);
}

export async function removeAppConfigFile(relPath: string): Promise<void> {
  if (isTauri()) {
    const { BaseDirectory, remove } = await import('@tauri-apps/plugin-fs');
    await remove(relPath, { baseDir: BaseDirectory.AppConfig }).catch(() => {});
    return;
  }

  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(storageKey(relPath));
    return;
  }
  MEMORY_CONFIG_FALLBACK.delete(relPath);
}

export async function takeLaunchFile(): Promise<OpenedFile | null> {
  if (!isTauri()) {
    return null;
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const payload = await invoke<{
      name: string;
      path: string;
      bytes: number[];
    } | null>('take_launch_file');
    if (!payload) return null;
    return {
      name: payload.name,
      path: payload.path,
      bytes: new Uint8Array(payload.bytes),
    };
  } catch {
    return null;
  }
}

export interface FileDropPosition {
  x: number;
  y: number;
}

function toCssDropPosition(pos?: { x: number; y: number }): FileDropPosition | undefined {
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
    return undefined;
  }
  const dpr =
    typeof window !== 'undefined' && window.devicePixelRatio > 0
      ? window.devicePixelRatio
      : 1;
  return { x: pos.x / dpr, y: pos.y / dpr };
}

export async function subscribeFileDrop(
  onDrop: (paths: string[], position?: FileDropPosition) => void,
  onHoverChange?: (hovering: boolean, position?: FileDropPosition) => void
): Promise<() => void> {
  if (!isTauri()) {
    return () => {};
  }

  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  const unlisten = await getCurrentWebview().onDragDropEvent(
    (event: { payload: DragDropEvent }) => {
      const payload = event.payload;
      if (payload.type === 'enter' || payload.type === 'over') {
        onHoverChange?.(true, toCssDropPosition(payload.position));
      } else if (payload.type === 'leave') {
        onHoverChange?.(false, undefined);
      } else if (payload.type === 'drop') {
        onHoverChange?.(false, undefined);
        if (payload.paths.length > 0) {
          onDrop(payload.paths, toCssDropPosition(payload.position));
        }
      }
    }
  );
  return unlisten;
}

const DIRECT_MEDIA_URL_RE = /^(blob:|data:|https?:\/\/|asset:\/\/)/i;
const resolvedMediaUrlCache = new Map<string, string>();

/**
 * Регистрирует локальный медиафайл на встроенном loopback HTTP-сервере (Tauri)
 * с полноценной поддержкой Range/206 и CORS для GStreamer/WebKitGTK.
 */
export async function resolveMediaUrl(sourcePath: string): Promise<string | null> {
  const trimmed = sourcePath.trim();
  if (!trimmed) return null;
  if (DIRECT_MEDIA_URL_RE.test(trimmed)) return trimmed;
  const cached = resolvedMediaUrlCache.get(trimmed);
  if (cached) return cached;
  if (isTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const url = await invoke<string>('register_media_url', { path: trimmed });
      if (url) {
        resolvedMediaUrlCache.set(trimmed, url);
        return url;
      }
    } catch {
      // Fallback к asset:// ниже, если команда недоступна
    }
    try {
      const { convertFileSrc } = await import('@tauri-apps/api/core');
      const fallback = convertFileSrc(trimmed);
      resolvedMediaUrlCache.set(trimmed, fallback);
      return fallback;
    } catch {
      return null;
    }
  }
  return trimmed;
}
