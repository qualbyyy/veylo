import { useCallback, useEffect, useRef, useState } from 'react';
import { APP_CONFIG } from '../core/appConfig';
import { saveProjectDialog } from '../core/documentFile';
import { saveDocumentDraft, useSettingsStore } from '../core/settings';
import { useDocumentStore } from '../core/store';
import { isTauri } from '../platform/io';

export interface PendingUnsavedAction {
  label: string;
  action: () => void | Promise<void>;
}

const AUTOSAVE_DEBOUNCE_MS = 2500;

export function useAutosaveGuard() {
  const doc = useDocumentStore((s) => s.doc);
  const isDirty = useDocumentStore((s) => s.isDirty);
  const autosaveEnabled = useSettingsStore((s) => s.settings.autosaveEnabled);
  const autosaveIntervalSec = useSettingsStore((s) => s.settings.autosaveIntervalSec);

  const [pendingUnsaved, setPendingUnsaved] = useState<PendingUnsavedAction | null>(null);
  const allowCloseRef = useRef(false);

  // Дебаунс-сохранение черновика при изменении документа
  useEffect(() => {
    if (!autosaveEnabled || !isDirty || doc.clips.length === 0) return;
    const timer = window.setTimeout(() => {
      const state = useDocumentStore.getState();
      if (!state.isDirty) return;
      const run = () => {
        void saveDocumentDraft({
          savedAt: new Date().toISOString(),
          filePath: state.currentFilePath,
          doc: state.doc,
        }).catch((err) => {
          console.warn(`[${APP_CONFIG.name}] Ошибка автосохранения черновика:`, err);
        });
      };
      if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
        (window as Window & { requestIdleCallback: (cb: () => void) => number }).requestIdleCallback(run);
      } else {
        run();
      }
    }, AUTOSAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [doc, isDirty, autosaveEnabled]);

  // Периодический автосейв
  useEffect(() => {
    if (!autosaveEnabled) return;
    const interval = window.setInterval(() => {
      const state = useDocumentStore.getState();
      if (!state.isDirty || state.doc.clips.length === 0) return;
      void saveDocumentDraft({
        savedAt: new Date().toISOString(),
        filePath: state.currentFilePath,
        doc: state.doc,
      }).catch(() => {});
    }, Math.max(10, autosaveIntervalSec) * 1000);
    return () => window.clearInterval(interval);
  }, [autosaveEnabled, autosaveIntervalSec]);

  // Защита от закрытия вкладки в браузере
  useEffect(() => {
    if (isTauri()) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (useDocumentStore.getState().isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Защита от закрытия окна в Tauri
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    void (async () => {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const win = getCurrentWindow();
      unlisten = await win.onCloseRequested((event) => {
        if (allowCloseRef.current) return;
        if (useDocumentStore.getState().isDirty) {
          event.preventDefault();
          setPendingUnsaved({
            label: 'закрыть приложение',
            action: async () => {
              allowCloseRef.current = true;
              await win.destroy();
            },
          });
        }
      });
    })();
    return () => {
      unlisten?.();
    };
  }, []);

  const guardUnsaved = useCallback((label: string, action: () => void | Promise<void>) => {
    if (useDocumentStore.getState().isDirty) {
      setPendingUnsaved({ label, action });
    } else {
      void action();
    }
  }, []);

  const resolveUnsaved = useCallback(
    async (choice: 'save' | 'discard') => {
      const pending = pendingUnsaved;
      if (!pending) return;
      if (choice === 'save') {
        const saved = await saveProjectDialog(false);
        if (!saved) return;
      }
      setPendingUnsaved(null);
      await pending.action();
    },
    [pendingUnsaved]
  );

  const cancelUnsaved = useCallback(() => {
    setPendingUnsaved(null);
  }, []);

  return {
    pendingUnsaved,
    guardUnsaved,
    resolveUnsaved,
    cancelUnsaved,
  };
}
