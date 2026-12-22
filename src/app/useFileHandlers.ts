import { useCallback, useEffect } from 'react';
import { APP_CONFIG } from '../core/appConfig';
import { loadDocument, resetDocument } from '../core/commands';
import type { CreateDocumentInit } from '../core/types';
import {
  openProjectDialog,
  parseDocumentBytes,
  saveProjectDialog,
} from '../core/documentFile';
import { recordRecentProject, type RecentProjectItem } from '../core/recentProjects';
import { clearDocumentDraft } from '../core/settings';
import { importBrowserFiles, importMediaPaths, isSupportedMediaFileName } from '../engine/mediaImport';
import {
  readFileBytes,
  subscribeFileDrop,
  takeLaunchFile,
} from '../platform/io';

let launchFileConsumed = false;

export function useFileHandlers({
  guardUnsaved,
  onEnterWorkspace,
  showNotice,
}: {
  guardUnsaved: (label: string, action: () => void | Promise<void>) => void;
  onEnterWorkspace: () => void;
  showNotice: (msg: string, tone?: 'info' | 'error') => void;
}) {
  const openBytes = useCallback(
    (bytes: Uint8Array, filePath?: string) => {
      try {
        const doc = parseDocumentBytes(bytes);
        loadDocument(doc, filePath ?? null);
        void clearDocumentDraft().catch(() => {});
        recordRecentProject({
          name: doc.name,
          format: APP_CONFIG.fileExtension,
          path: filePath,
          itemCount: doc.clips.length,
        });
        onEnterWorkspace();
        showNotice(`Открыт «${doc.name}»`);
      } catch (err) {
        showNotice(
          err instanceof Error ? err.message : 'Не удалось открыть файл',
          'error'
        );
      }
    },
    [onEnterWorkspace, showNotice]
  );

  const requestNewProject = useCallback(
    (init?: CreateDocumentInit) => {
      guardUnsaved('создать новый проект', () => {
        resetDocument(init);
        onEnterWorkspace();
        showNotice(init?.name ? `Создан проект «${init.name}»` : 'Создан новый проект');
      });
    },
    [guardUnsaved, onEnterWorkspace, showNotice]
  );

  const requestOpenProject = useCallback(() => {
    guardUnsaved('открыть другой проект', async () => {
      try {
        const opened = await openProjectDialog();
        if (opened) {
          onEnterWorkspace();
          showNotice(`Открыт «${opened.doc.name}»`);
        }
      } catch (err) {
        showNotice(
          err instanceof Error ? err.message : 'Не удалось открыть проект',
          'error'
        );
      }
    });
  }, [guardUnsaved, onEnterWorkspace, showNotice]);

  const handleSaveProject = useCallback(async () => {
    try {
      const saved = await saveProjectDialog(false);
      if (saved) showNotice('Проект сохранён');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Ошибка сохранения', 'error');
    }
  }, [showNotice]);

  const handleSaveAsProject = useCallback(async () => {
    try {
      const saved = await saveProjectDialog(true);
      if (saved) showNotice('Проект сохранён как новый файл');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Ошибка сохранения', 'error');
    }
  }, [showNotice]);

  const handleOpenRecentProject = useCallback(
    (item: RecentProjectItem) => {
      if (!item.path) {
        requestOpenProject();
        return;
      }
      guardUnsaved('открыть недавний проект', async () => {
        try {
          const bytes = await readFileBytes(item.path!);
          openBytes(bytes, item.path);
        } catch (err) {
          showNotice(
            err instanceof Error ? err.message : 'Файл недоступен',
            'error'
          );
        }
      });
    },
    [guardUnsaved, openBytes, requestOpenProject, showNotice]
  );

  // Одноразовое открытие файла, переданного через CLI/ассоциацию при запуске
  useEffect(() => {
    if (launchFileConsumed) return;
    launchFileConsumed = true;
    void takeLaunchFile().then((file) => {
      if (file) {
        openBytes(file.bytes, file.path);
      }
    });
  }, [openBytes]);

  // Drag-and-drop в Tauri (проекты .timline и медиафайлы)
  useEffect(() => {
    let unsub: (() => void) | undefined;
    void subscribeFileDrop((paths) => {
      const projectMatch = paths.find((p) =>
        p.toLowerCase().endsWith(`.${APP_CONFIG.fileExtension}`)
      );
      if (projectMatch) {
        guardUnsaved('открыть перетащенный проект', async () => {
          try {
            const bytes = await readFileBytes(projectMatch);
            openBytes(bytes, projectMatch);
          } catch (err) {
            showNotice(err instanceof Error ? err.message : 'Ошибка чтения файла', 'error');
          }
        });
        return;
      }

      const mediaPaths = paths.filter((p) => isSupportedMediaFileName(p));
      if (mediaPaths.length > 0) {
        void importMediaPaths(mediaPaths).then((imported) => {
          if (imported.length > 0) {
            onEnterWorkspace();
            showNotice(
              imported.length === 1
                ? `Добавлен файл «${imported[0].name}»`
                : `Импортировано файлов: ${imported.length}`
            );
          }
        });
      }
    }).then((fn) => {
      unsub = fn;
    });
    return () => {
      unsub?.();
    };
  }, [guardUnsaved, onEnterWorkspace, openBytes, showNotice]);

  // Drag-and-drop в браузере (проекты .timline и медиафайлы)
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      const droppedFiles = Array.from(e.dataTransfer?.files ?? []);
      if (droppedFiles.length === 0) return;

      const projectFile = droppedFiles.find((f) =>
        f.name.toLowerCase().endsWith(`.${APP_CONFIG.fileExtension}`)
      );
      if (projectFile) {
        e.preventDefault();
        guardUnsaved('открыть перетащенный проект', async () => {
          const bytes = new Uint8Array(await projectFile.arrayBuffer());
          openBytes(bytes);
        });
        return;
      }

      const mediaFiles = droppedFiles.filter((f) => isSupportedMediaFileName(f.name));
      if (mediaFiles.length > 0) {
        e.preventDefault();
        void importBrowserFiles(mediaFiles).then((imported) => {
          if (imported.length > 0) {
            onEnterWorkspace();
            showNotice(
              imported.length === 1
                ? `Добавлен файл «${imported[0].name}»`
                : `Импортировано файлов: ${imported.length}`
            );
          }
        });
      }
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [guardUnsaved, onEnterWorkspace, openBytes, showNotice]);

  return {
    requestNewProject,
    requestOpenProject,
    handleSaveProject,
    handleSaveAsProject,
    handleOpenRecentProject,
  };
}
