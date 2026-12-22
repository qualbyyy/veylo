import pkg from '../../package.json';
import { APP_CONFIG } from './appConfig';
import { IS_WEB_DEMO, isTauri } from '../platform/io';

export const APP_VERSION: string = typeof pkg.version === 'string' ? pkg.version : '0.1.0';

export interface RuntimeDiagnostics {
  appName: string;
  appId: string;
  version: string;
  runtime: 'tauri' | 'web-demo' | 'browser';
  platform: string;
  language: string;
  viewport: string;
  devicePixelRatio: number;
  userAgent: string;
}

export function getRuntimeDiagnostics(): RuntimeDiagnostics {
  const runtime: RuntimeDiagnostics['runtime'] = IS_WEB_DEMO
    ? 'web-demo'
    : isTauri()
      ? 'tauri'
      : 'browser';

  const platform =
    typeof navigator !== 'undefined' ? navigator.platform || 'unknown' : 'node';
  const language =
    typeof navigator !== 'undefined' ? navigator.language || 'ru' : 'ru';
  const userAgent =
    typeof navigator !== 'undefined' ? navigator.userAgent || '' : 'node';
  const viewport =
    typeof window !== 'undefined' ? `${window.innerWidth}×${window.innerHeight}` : '0×0';
  const devicePixelRatio =
    typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
      ? window.devicePixelRatio
      : 1;

  return {
    appName: APP_CONFIG.name,
    appId: APP_CONFIG.id,
    version: APP_VERSION,
    runtime,
    platform,
    language,
    viewport,
    devicePixelRatio,
    userAgent,
  };
}

export function formatDiagnostics(diag: RuntimeDiagnostics = getRuntimeDiagnostics()): string {
  return [
    `${diag.appName} v${diag.version} (${diag.appId})`,
    `Среда: ${diag.runtime}`,
    `Платформа: ${diag.platform}`,
    `Язык: ${diag.language}`,
    `Окно: ${diag.viewport} @${diag.devicePixelRatio}x`,
    `User-Agent: ${diag.userAgent}`,
  ].join('\n');
}
