import { useEffect, useRef, useState } from 'react';
import { Cookie, Download, Film, Link2, Play, Search, Sparkles, X } from 'lucide-react';
import { addClip, updateClip } from '../../core/commands';
import { useSettingsStore } from '../../core/settings';
import { useDocumentStore } from '../../core/store';
import { importMediaItems } from '../../engine/mediaImport';
import { playbackEngine } from '../../engine/playbackEngine';
import {
  COOKIE_BROWSER_LABELS,
  YTDLP_SEARCH_PRESETS,
  cancelYtdlpDownload,
  checkYtdlp,
  detectCookieBrowsers,
  searchYtdlp,
  startYtdlpDownload,
  subscribeYtdlpProgress,
  type YtdlpInfo,
  type YtdlpProgressEvent,
  type YtdlpSearchItem,
} from '../../engine/ytdlpBridge';
import { isTauri, pickCookiesFile } from '../../platform/io';
import { Select } from '../controls';
import { HintTooltip } from '../HintTooltip';
import { M3LoadingIndicator } from '../controls/M3LoadingIndicator';

type PendingAction = 'library' | 'timeline' | 'greenscreen';

function formatDur(sec: number | null): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function getBaseName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath;
}

function ThumbnailImage({
  id,
  src,
  durationSec,
}: {
  id: string;
  src: string | null;
  durationSec: number | null;
}) {
  const candidates = [
    src,
    id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : null,
    id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null,
  ].filter((u, idx, arr): u is string => Boolean(u) && arr.indexOf(u) === idx);

  const [candidateIdx, setCandidateIdx] = useState(0);
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(
    candidates.length > 0 ? 'loading' : 'error'
  );
  const activeUrl = candidates[candidateIdx] ?? null;

  useEffect(() => {
    setCandidateIdx(0);
    setStatus(candidates.length > 0 ? 'loading' : 'error');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, src]);

  return (
    <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded-xl bg-ui-control">
      {status === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center bg-ui-control">
          <M3LoadingIndicator size={18} strokeWidth={2.6} label="Загрузка превью" />
        </div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 flex items-center justify-center bg-ui-control text-paper-muted/60">
          <Film className="h-4 w-4" strokeWidth={1.7} />
        </div>
      )}
      {activeUrl && status !== 'error' && (
        <img
          src={activeUrl}
          alt=""
          loading="eager"
          decoding="async"
          fetchPriority="high"
          onLoad={() => setStatus('loaded')}
          onError={() => {
            if (candidateIdx + 1 < candidates.length) {
              setCandidateIdx((i) => i + 1);
            } else {
              setStatus('error');
            }
          }}
          className={`h-full w-full object-cover transition-opacity duration-200 ${
            status === 'loaded' ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
      {durationSec ? (
        <span className="absolute bottom-1 right-1 rounded-full bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold tabular-nums text-white">
          {formatDur(durationSec)}
        </span>
      ) : null}
    </div>
  );
}

export function YtdlpSearchPanel() {
  const docName = useDocumentStore((s) => s.doc.name);
  const filePath = useDocumentStore((s) => s.currentFilePath);
  const tracks = useDocumentStore((s) => s.doc.tracks);
  const cookiesBrowser = useSettingsStore((s) => s.settings.ytdlpCookiesBrowser);
  const cookiesPath = useSettingsStore((s) => s.settings.ytdlpCookiesPath);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const [info, setInfo] = useState<YtdlpInfo | null>(null);
  const [detectedBrowsers, setDetectedBrowsers] = useState<string[]>([]);
  const [presetId, setPresetId] = useState<string>('custom');
  const [query, setQuery] = useState('');
  const [directUrl, setDirectUrl] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<YtdlpSearchItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<{
    jobId: string;
    title: string;
    progress: number;
    action: PendingAction;
  } | null>(null);

  const jobMetaRef = useRef<{
    jobId: string;
    title: string;
    action: PendingAction;
  } | null>(null);

  const activePreset =
    YTDLP_SEARCH_PRESETS.find((p) => p.id === presetId) ?? YTDLP_SEARCH_PRESETS[0];

  useEffect(() => {
    void checkYtdlp().then(setInfo).catch(() => setInfo({ available: false, version: null }));
    void detectCookieBrowsers().then(setDetectedBrowsers).catch(() => setDetectedBrowsers([]));
  }, []);

  useEffect(() => {
    let unsub: (() => void) | undefined;
    void subscribeYtdlpProgress(async (ev: YtdlpProgressEvent) => {
      const meta = jobMetaRef.current;
      if (!meta || meta.jobId !== ev.jobId) return;

      if (ev.status === 'running') {
        setActiveJob((prev) =>
          prev && prev.jobId === ev.jobId ? { ...prev, progress: ev.progress } : prev
        );
        return;
      }

      jobMetaRef.current = null;
      setActiveJob(null);

      if (ev.status === 'cancelled') {
        setNotice('Скачивание отменено');
        return;
      }

      if (ev.status === 'failed' || !ev.outputPath) {
        setError(ev.error ?? 'Не удалось скачать файл');
        return;
      }

      try {
        const fileName =
          ev.outputPath.split(/[\\/]/).pop() ?? `${meta.title || 'media'}.mp4`;
        const imported = await importMediaItems([{ sourcePath: ev.outputPath, name: fileName }]);
        const asset = imported[0];
        if (asset && (meta.action === 'timeline' || meta.action === 'greenscreen')) {
          const overlayTrack =
            tracks.find((t) => t.kind === 'overlay' && !t.locked)?.id ?? undefined;
          const clip = addClip({
            assetId: asset.id,
            kind: asset.kind,
            name: asset.name,
            trackId: meta.action === 'greenscreen' ? overlayTrack : undefined,
            startSec: playbackEngine.getTimeSec(),
            durationSec: Math.min(asset.durationSec || 5, 300),
          });
          if (meta.action === 'greenscreen' && asset.kind === 'video') {
            updateClip(clip.id, {
              chromaKey: { enabled: true, color: '#00b140', similarity: 0.34, blend: 0.12, spill: 0.4 },
            });
          }
        }
        setNotice(
          ev.isDraftDir
            ? `Добавлено во временную папку черновика · сохрани проект, чтобы перенести`
            : meta.action === 'greenscreen'
              ? `Скачано и добавлено с зелёным хромакеем`
              : meta.action === 'timeline'
                ? `Скачано и поставлено на дорожку`
                : `Скачано в папку проекта`
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Файл скачался, но не импортировался');
      }
    }).then((fn) => {
      unsub = fn;
    });
    return () => {
      unsub?.();
    };
  }, [tracks]);

  const handleImportCookies = async () => {
    setError(null);
    try {
      const picked = await pickCookiesFile();
      if (picked) {
        updateSettings({ ytdlpCookiesBrowser: null, ytdlpCookiesPath: picked });
        setNotice(`Файл cookies подключён: ${getBaseName(picked)}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось выбрать файл cookies');
    }
  };

  const cookieSourceValue =
    cookiesBrowser === 'auto'
      ? 'auto'
      : cookiesBrowser
        ? cookiesBrowser
        : cookiesPath
          ? 'file'
          : 'off';

  const autoBrowserLabel = detectedBrowsers[0]
    ? COOKIE_BROWSER_LABELS[detectedBrowsers[0]] ?? detectedBrowsers[0]
    : null;

  const cookieOptions = [
    {
      value: 'auto',
      label: autoBrowserLabel ? `Авто: ${autoBrowserLabel}` : 'Авто (браузер не найден)',
    },
    ...detectedBrowsers.map((b) => ({
      value: b,
      label: COOKIE_BROWSER_LABELS[b] ?? b,
    })),
    {
      value: 'file',
      label: cookiesPath ? `Файл: ${getBaseName(cookiesPath)}` : 'Файл cookies.txt…',
    },
    { value: 'off', label: 'Без cookies' },
  ];

  const handleCookieSourceChange = (val: string) => {
    setError(null);
    if (val === 'auto') {
      updateSettings({ ytdlpCookiesBrowser: 'auto' });
      setNotice(
        autoBrowserLabel
          ? `Cookies берутся автоматически из ${autoBrowserLabel}`
          : 'Браузер не найден — выбери cookies.txt'
      );
    } else if (val === 'off') {
      updateSettings({ ytdlpCookiesBrowser: null, ytdlpCookiesPath: null });
      setNotice('Cookies отключены');
    } else if (val === 'file') {
      if (cookiesPath) {
        updateSettings({ ytdlpCookiesBrowser: null });
      } else {
        void handleImportCookies();
      }
    } else {
      updateSettings({ ytdlpCookiesBrowser: val });
      setNotice(`Cookies берутся из ${COOKIE_BROWSER_LABELS[val] ?? val}`);
    }
  };

  const handleSearch = async (overrideQuery?: string) => {
    const raw = (overrideQuery ?? query).trim();
    if (!raw && activePreset.id === 'custom') {
      setNotice('Введи запрос, например: 42 братуха');
      return;
    }
    setError(null);
    setNotice(null);
    setSearching(true);
    try {
      let fullQuery = raw;
      if (activePreset.suffix) {
        const lower = raw.toLowerCase();
        const suffixWords = activePreset.suffix.toLowerCase().split(/\s+/);
        const alreadyHas =
          suffixWords.some((w) => w.length > 2 && lower.includes(w)) ||
          (activePreset.id === 'memes' && (lower.includes('мем') || lower.includes('meme')));
        fullQuery = raw ? (alreadyHas ? raw : `${raw} ${activePreset.suffix}`) : activePreset.suffix;
      }
      const items = await searchYtdlp(fullQuery, 10, {
        cookiesBrowser,
        cookiesPath,
      });
      setResults(items);
      if (items.length === 0) {
        setNotice('Ничего не нашлось — попробуй другой запрос или проверь cookies');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка поиска';
      setError(
        /cookie|keyring|dpapi|database|locked/i.test(msg)
          ? `${msg} · Попробуй выбрать другой браузер или файл cookies.txt`
          : msg
      );
    } finally {
      setSearching(false);
    }
  };

  const handleDownload = async (
    url: string,
    title: string,
    mode: 'video' | 'audio',
    action: PendingAction
  ) => {
    setError(null);
    setNotice(null);
    if (activeJob) return;
    try {
      const jobId = await startYtdlpDownload({
        url,
        projectFilePath: filePath,
        projectName: docName,
        mode,
        cookiesBrowser,
        cookiesPath,
      });
      jobMetaRef.current = { jobId, title, action };
      setActiveJob({ jobId, title, progress: 0, action });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось начать скачивание');
    }
  };

  const desktop = isTauri();

  if (!desktop) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center text-[11.5px] text-paper-muted">
        <Search className="h-5 w-5 opacity-60" />
        <p>Поиск и скачивание через yt-dlp работают в десктопном приложении Timline.</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-2.5">
      {/* Чипы категорий в одну ровную строку */}
      <div className="no-scrollbar flex flex-nowrap gap-1 overflow-x-auto pb-0.5">
        {YTDLP_SEARCH_PRESETS.map((p) => {
          const active = presetId === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setPresetId(p.id)}
              className={`ui-press ui-focus-ring shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[10.5px] font-medium transition-colors ${
                active
                  ? 'bg-[var(--m-primary-container)] font-semibold text-[var(--m-on-primary-container)]'
                  : 'bg-ui-control text-paper-muted hover:text-paper-ink'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* Поле поиска */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSearch();
        }}
        className="flex items-center gap-1.5"
      >
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={activePreset.placeholder}
          className="ui-field h-8 min-w-0 flex-1 rounded-full px-3 text-[11.5px] text-paper-ink outline-none placeholder:text-paper-muted"
        />
        <button
          type="submit"
          disabled={searching || info?.available === false}
          aria-label="Искать"
          className="ui-cta ui-focus-ring flex h-8 w-8 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
        >
          {searching ? (
            <M3LoadingIndicator size={16} strokeWidth={2.6} label="Поиск" />
          ) : (
            <Search className="h-3.5 w-3.5" strokeWidth={2.2} />
          )}
        </button>
      </form>

      {/* Прямая ссылка + Cookies YouTube */}
      <div className="flex items-center gap-1.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const url = directUrl.trim();
            if (!url) return;
            void handleDownload(
              url,
              'Видео по ссылке',
              activePreset.mode,
              activePreset.id === 'greenscreen' ? 'greenscreen' : 'timeline'
            );
            setDirectUrl('');
          }}
          className="flex min-w-0 flex-1 items-center gap-1.5"
        >
          <div className="ui-field flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-full px-2.5">
            <Link2 className="h-3 w-3 shrink-0 text-paper-muted" />
            <input
              type="url"
              value={directUrl}
              onChange={(e) => setDirectUrl(e.target.value)}
              placeholder="Вставить ссылку…"
              className="min-w-0 flex-1 bg-transparent text-[11px] text-paper-ink outline-none placeholder:text-paper-muted"
            />
          </div>
          <button
            type="submit"
            disabled={!directUrl.trim() || Boolean(activeJob) || info?.available === false}
            className="ui-press ui-focus-ring h-7 shrink-0 rounded-full bg-ui-control px-2.5 text-[10.5px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-40"
          >
            Скачать
          </button>
        </form>
      </div>

      {/* Cookies YouTube: авто-импорт из браузера в первую очередь, файл — запасным вариантом */}
      <div className="flex items-center gap-1.5">
        <Cookie className="h-3.5 w-3.5 shrink-0 text-[var(--m-primary)]" strokeWidth={1.9} />
        <Select
          ariaLabel="Источник cookies для YouTube"
          value={cookieSourceValue}
          options={cookieOptions}
          onChange={handleCookieSourceChange}
          className="min-w-0 flex-1"
        />
        <HintTooltip title="Выбрать файл cookies.txt вручную" side="bottom">
          <button
            type="button"
            onClick={() => void handleImportCookies()}
            className="ui-press ui-focus-ring h-8 shrink-0 rounded-full bg-ui-control px-2.5 text-[10.5px] font-medium text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
          >
            .txt
          </button>
        </HintTooltip>
      </div>

      {info?.available === false && (
        <div className="rounded-2xl bg-paper-danger/10 px-3 py-2 text-[11px] text-paper-danger">
          yt-dlp не найден в системе.
        </div>
      )}

      {activeJob && (
        <div className="space-y-1.5 rounded-2xl bg-ui-control p-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate font-medium text-paper-ink">{activeJob.title}</span>
            <button
              type="button"
              aria-label="Отменить скачивание"
              onClick={() => void cancelYtdlpDownload(activeJob.jobId)}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-paper-muted hover:bg-paper-hover hover:text-paper-danger"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-shell)]">
            <div
              className="h-full rounded-full bg-[var(--m-primary)] transition-all duration-150"
              style={{ width: `${Math.max(4, Math.round(activeJob.progress * 100))}%` }}
            />
          </div>
          <div className="text-[10px] tabular-nums text-paper-muted">
            Скачивание… {Math.round(activeJob.progress * 100)}%
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-paper-danger/10 px-3 py-2 text-[11px] text-paper-danger">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-2xl bg-[var(--m-primary-container)]/60 px-3 py-2 text-[10.5px] text-[var(--m-on-primary-container)]">
          {notice}
        </div>
      )}

      {/* Результаты поиска */}
      <div className="panel-scroll min-h-0 flex-1 space-y-2 overflow-y-auto pr-0.5">
        {searching && results.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-2.5 py-10 text-paper-muted">
            <M3LoadingIndicator size={28} strokeWidth={3} label="Ищем на YouTube" />
            <span className="text-[11px]">Ищем на YouTube…</span>
          </div>
        )}
        {results.map((item) => (
          <div
            key={item.id || item.url}
            className="overflow-hidden rounded-2xl bg-[var(--bg-shell)] p-1.5"
          >
            <div className="flex min-w-0 gap-2">
              <ThumbnailImage
                id={item.id}
                src={item.thumbnail}
                durationSec={item.durationSec}
              />
              <div className="min-w-0 flex-1 overflow-hidden">
                <div className="line-clamp-2 break-words text-[11px] font-medium leading-tight text-paper-ink [overflow-wrap:anywhere]">
                  {item.title}
                </div>
                {item.channel && (
                  <div className="mt-0.5 truncate text-[9.5px] text-paper-muted">
                    {item.channel}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-1.5 flex gap-1">
              <button
                type="button"
                disabled={Boolean(activeJob)}
                onClick={() =>
                  void handleDownload(item.url, item.title, activePreset.mode, 'library')
                }
                className="ui-press ui-focus-ring flex h-6 flex-1 items-center justify-center gap-1 rounded-full bg-ui-control text-[10px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-40"
              >
                <Download className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">В проект</span>
              </button>
              <button
                type="button"
                disabled={Boolean(activeJob)}
                onClick={() =>
                  void handleDownload(item.url, item.title, activePreset.mode, 'timeline')
                }
                className="ui-press ui-focus-ring flex h-6 flex-1 items-center justify-center gap-1 rounded-full bg-ui-control text-[10px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-40"
              >
                <Play className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">На дорожку</span>
              </button>
              {activePreset.mode === 'video' && (
                <button
                  type="button"
                  disabled={Boolean(activeJob)}
                  onClick={() =>
                    void handleDownload(item.url, item.title, 'video', 'greenscreen')
                  }
                  className="ui-press ui-focus-ring flex h-6 flex-1 items-center justify-center gap-1 rounded-full bg-[var(--m-primary-container)] text-[10px] font-semibold text-[var(--m-on-primary-container)] hover:brightness-110 disabled:opacity-40"
                >
                  <Sparkles className="h-2.5 w-2.5 shrink-0" />
                  <span className="truncate">Гринскрин</span>
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
