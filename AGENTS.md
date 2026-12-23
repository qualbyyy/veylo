# Timline — Руководство для агентов

Локальный десктопный видеоредактор (`Tauri v2` + `React 19` + `TypeScript 7` + `Vite 8` + `Tailwind CSS v4` + `Zustand v5` / `zundo` + `FFmpeg`/`ffprobe` + `yt-dlp` + встроенные `AI` и `MCP`).
Дизайн: **единый широкий интерфейс Material 3 Expressive** (простой поток уровня CapCut Desktop / InShot без переключателя «Просто / Про»), **не** копия Locus. Пресет цветов/типографики — `/home/qualbyy/Проекты/material-3-expressive/AGENTS.md`.

## 1. Архитектура и точки расширения

- `src/core/appConfig.ts` — единый конфиг (имя, id, `.timline`, префикс storage, события, фича-флаги).
- `src/core/types.ts` — SSOT проекта (`TimlineDocument`), доп. поля клипа: `chromaKey`, `animations`, `flipX`, `flipY`, `blurFill`.
- `src/core/effects.ts` — 14 цветовых пресетов, 4 эффекта движения (`glitch`/`shake`/`rgbShift`/`glow`), 7 входных / 6 выходных / 4 петлевых анимации, переходы (`crossfade`/`dipBlack`/`wipe*`/`zoomIn`/`slide*`/`blur`), 5 стилей титров, `applyChromaKeyToImageData`, `computeAnimationTransform`.
- `src/core/commands.ts` — **единственная** точка мутаций (`updateClip`, `closeTrackGaps`, `extractAudioFromClip`, `insertFreezeFrame`, `applyTransitionToAllCuts`, `copyClipStyle`/`pasteClipStyle`, Ripple Delete, clipboard, Undo/Redo через `zundo`).
- `src/core/themes.ts` + `src/index.css` — темы `obsidian` (OLED-графит: `#0E1013`/`#13161A`/`#171A1F`/`#21252C`/`#A6C8FF`/`#203A5E`) и `studio` (Тёплая бумага: `#F7F6F2`/`#EEEDE7`/`#FFFFFF`/`#2B4C65`/`#D5E4F0`), локальный `Google Sans Variable` (90 КБ в `public/fonts/`).
- `src/core/uiActions.ts` — легковесные UI-события вне Undo: режим пипетки (`pipetteClipId`) и захват кадра из `<canvas>` (PNG / стоп-кадр).
- `src/engine/` — видеодвижок **вне React и Zustand**:
  - `timelineMath.ts`, `playbackEngine.ts` (rAF только при `playing === true`, DOM-подписка 60 fps), `mediaPool.ts` (`convertFileSrc`, только пути), `mediaThumbnails.ts`, `mediaImport.ts`, `audioMeter.ts`.
  - `compositor.ts` — `CanvasCompositor` (60 fps): эффекты, анимации, переходы, `flipX`/`flipY`, `blurFill`, хромакей в лёгком буфере до `480px` по ширине, `sampleCanvasHex` для пипетки, hit-test слоёв.
  - `ffmpegBridge.ts` — `buildFfmpegRenderPlan` с паритетом эффектов, `chromakey`/`colorkey` + `despill`, `hflip`/`vflip`, `blurFill`, поворота, `atempo`, фейдов и титров.
  - `ytdlpBridge.ts` — IPC-мост к `yt-dlp` (`checkYtdlp`, `searchYtdlp`, `startYtdlpDownload`, `cancelYtdlpDownload`, `subscribeYtdlpProgress`) и пресеты поиска.
- `src-tauri/src/` — `media.rs` (`check_media_toolchain`, `probe_media_file`, `export_timeline`, `cancel_export`), `ytdlp.rs` (`check_ytdlp`, `search_ytdlp`, `download_ytdlp`, `cancel_ytdlp_download`), `media_server.rs` (локальный HTTP Range-сервер для воспроизведения и перемотки в WebKitGTK), `mcp_bridge.rs`, `lib.rs`.
- `src/ui/` — широкий 3-островковый макет (`App.tsx`):
  - `TopBar.tsx` — pill-шапка: назад, название, пресеты формата (`16:9`/`9:16`/`1:1`/`4:5`), Undo/Redo, ИИ, Настройки, «Экспорт».
  - `slots/LeftPanelSlot.tsx` — вкладки `Медиа` / `Поиск` (`YtdlpSearchPanel.tsx`) / `Эффекты` / `Слои`.
  - `slots/ViewportSlot.tsx` — `<canvas>`-сцена с прилипанием к центру, пипеткой, PNG-снимком и плавающим транспортом (`controls/WavySeekbar.tsx`).
  - `slots/RightPanelSlot.tsx` — вкладки `Клип` / `Проект` / `Экспорт` (хромакей + пипетка, чёрный фон, размытый фон, анимации, эффекты, переходы «ко всем стыкам», поворот 90° / зеркало, стиль титра, пресеты скорости, копирование стиля, 4 пресета экспорта).
  - `slots/BottomPanelSlot.tsx` — таймлайн с `role="toolbar" aria-label="Панель инструментов"`, кнопками `Разрезать`/`Титр`/`Стоп-кадр`/`Звук`/`Закрыть дыры`/`+` в конце дорожки и уголками фейда на клипах.
  - `controls/` — полностью кастомные контролы (`Select`, толстый M3E `Slider` с точкой, `ScrubPill`, `HexColorRow`, `Checkbox`, `WavySeekbar`).
  - `ToolbarSlot.tsx` и `StatusBar.tsx` остались в репозитории, но **не рендерятся** в `App.tsx`.
- `src/ai/` и `src/mcp/` / `mcp/src/` — ИИ-ассистент и MCP-сервер (live + headless).

## 2. Команды и лимиты среды (3.6 GiB RAM)

- Node / TS / Vitest / Vite: **всегда** с `NODE_OPTIONS="--max-old-space-size=512"`.
- Rust / Tauri: **всегда** с `-j 2` (`cargo check --manifest-path src-tauri/Cargo.toml -j 2`).
- Запуск в Linux Wayland: `WEBKIT_DISABLE_DMABUF_RENDERER=1 NODE_OPTIONS="--max-old-space-size=512" npm run tauri dev`.
- Быстрая проверка: `npm run check:fast` (`tsc --noEmit` + `vitest run`).
- Полная проверка: `npm run check:all` (`check:fast` + `cargo check -j 2` + desktop build + web demo build + `mcp:build`).

## 3. Железные инварианты

1. **SSOT и Undo (`zundo`):** в историю попадает только `{ doc }`. Все мутации — через `src/core/commands.ts`; драги/слайдеры/пакеты — через `pauseHistory()`/`resumeHistory()` или `runCommandBatch`.
2. **60 fps вне React/Zustand:** playhead, декодированные кадры, `CanvasCompositor`, `PlaybackEngine`, `WavySeekbar` и `uiActions.ts` живут вне стора; DOM обновляется через `ref` из `subscribeTime`.
3. **FFmpeg/ffprobe/yt-dlp только по путям:** медиафайлы никогда не идут как `Vec<u8>`/`Uint8Array` через IPC или Zustand. В `ytdlp.rs` команды запускаются напрямую без shell.
4. **Zustand v5 + React 19:** селекторы не возвращают новые массивы/объекты (`?? []`, `.filter()`, `.map()`). Фолбэк-константы объявляются вне компонента.
5. **Отвязка ИИ и MCP:** новые доменные инструменты регистрировать в `src/ai/tools/timelineTools.ts` и `src/ai/registry.ts`, не трогая `src/ai/providers/*` и `src/ai/executor.ts`.
6. **Веб-демо (`VITE_WEB_DEMO`):** Tauri API импортировать только динамически под `isTauri()`.
7. **Ноль нативных контролов:** не использовать `<select>`, `<input type="range">`, `<input type="color">`, `window.alert/confirm/prompt` и нативные `title=` — только кастомные компоненты (`Select`, `Slider`, `HexColorRow`, `ContextMenu`, `HintTooltip`).
8. **M3E без обводок и стекла:** в тёмной теме — безбордерные тональные заливки (`#0E1013` / `#13161A` / `#171A1F` / `#21252C` / `#A6C8FF` / `#203A5E`), без блюра/стекла и белых рамок.
9. **Git:** репозиторий инициализирован, ветка `main`, начальный коммит `a83233a`; коммиты/пуши/теги делать только по явному запросу.
10. **Видеокадры в WebKitGTK:** видео для Canvas и миниатюр подключать к DOM через `attachVideoFrameSource` и удалять после использования. Вне DOM или с `display: none` WebKitGTK может отдавать прозрачный кадр даже при `readyState = 4`. Полупрозрачное видео смешивать через промежуточный Canvas, иначе прямой `drawImage(video)` может заменить пиксели фона вместо смешивания.
11. **Наплыв на стыке:** `getVisualRenderTracks` задаёт продолжение исходящего кадра для Canvas и FFmpeg. Положение, длительность и аудиодиапазоны клипов остаются в документе. Предпросмотр заранее подготавливает входящее видео ближайшего наплыва. Для стыка фрагментов одного файла позиции декодирования чередуются, чтобы не перематывать активный элемент на стыке.
