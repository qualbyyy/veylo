import { isTauri } from '../platform/io';

export interface YtdlpInfo {
  available: boolean;
  version: string | null;
}

export interface YtdlpSearchItem {
  id: string;
  title: string;
  url: string;
  channel: string | null;
  durationSec: number | null;
  thumbnail: string | null;
}

export interface YtdlpProgressEvent {
  jobId: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  outputPath: string | null;
  isDraftDir: boolean;
  error: string | null;
}

export const YTDLP_SEARCH_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  suffix: string;
  mode: 'video' | 'audio';
  placeholder: string;
}> = [
  { id: 'custom', label: 'Своё', suffix: '', mode: 'video', placeholder: 'Любой запрос, например 42 братуха…' },
  { id: 'memes', label: 'Мемы', suffix: 'мем', mode: 'video', placeholder: 'Название мема…' },
  { id: 'greenscreen', label: 'Гринскрин', suffix: 'green screen', mode: 'video', placeholder: 'Взрыв, кот, эффект…' },
  { id: 'sfx', label: 'Звуки', suffix: 'звук sfx', mode: 'audio', placeholder: 'Вжух, клик, смех…' },
  { id: 'overlays', label: 'Оверлеи', suffix: 'overlay black screen', mode: 'video', placeholder: 'Снег, дождь, блик…' },
];

export const COOKIE_BROWSER_LABELS: Record<string, string> = {
  auto: 'Авто (из браузера)',
  firefox: 'Firefox',
  zen: 'Zen (Firefox)',
  librewolf: 'LibreWolf',
  chrome: 'Chrome',
  chromium: 'Chromium',
  brave: 'Brave',
  edge: 'Edge',
  opera: 'Opera',
  vivaldi: 'Vivaldi',
  safari: 'Safari',
};

export async function checkYtdlp(): Promise<YtdlpInfo> {
  if (!isTauri()) return { available: false, version: null };
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<YtdlpInfo>('check_ytdlp');
}

export async function detectCookieBrowsers(): Promise<string[]> {
  if (!isTauri()) return [];
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string[]>('detect_cookie_browsers');
}

export async function searchYtdlp(
  query: string,
  limit = 10,
  opts?: { cookiesBrowser?: string | null; cookiesPath?: string | null }
): Promise<YtdlpSearchItem[]> {
  if (!isTauri()) return [];
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<YtdlpSearchItem[]>('search_ytdlp', {
    query,
    limit,
    cookiesBrowser: opts?.cookiesBrowser ?? null,
    cookiesPath: opts?.cookiesPath || null,
  });
}

export async function startYtdlpDownload(opts: {
  url: string;
  projectFilePath: string | null;
  projectName: string;
  mode: 'video' | 'audio';
  cookiesBrowser?: string | null;
  cookiesPath?: string | null;
}): Promise<string> {
  if (!isTauri()) {
    throw new Error('Загрузка через yt-dlp работает в десктопном приложении');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<string>('download_ytdlp', {
    url: opts.url,
    projectFilePath: opts.projectFilePath,
    projectName: opts.projectName,
    mode: opts.mode,
    cookiesBrowser: opts.cookiesBrowser ?? null,
    cookiesPath: opts.cookiesPath || null,
  });
}

export async function cancelYtdlpDownload(jobId: string): Promise<boolean> {
  if (!isTauri()) return false;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<boolean>('cancel_ytdlp_download', { jobId });
}

export async function subscribeYtdlpProgress(
  listener: (event: YtdlpProgressEvent) => void
): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  return listen<YtdlpProgressEvent>('timline://ytdlp-progress', (ev) => {
    listener(ev.payload);
  });
}
