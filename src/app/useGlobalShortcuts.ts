import { useEffect, useRef } from 'react';
import {
  addMarker,
  copyClips,
  cutClips,
  duplicateClips,
  pasteClipsAtTime,
  redoCommand,
  removeClips,
  rippleDeleteClips,
  splitClipsAtPlayhead,
  undoCommand,
} from '../core/commands';
import { useSettingsStore } from '../core/settings';
import { matchShortcut } from '../core/shortcuts';
import { useDocumentStore } from '../core/store';
import { playbackEngine } from '../engine/playbackEngine';

export interface GlobalShortcutHandlers {
  onNew: () => void;
  onOpen: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoom100: () => void;
  onTimelineZoomToFit: () => void;
  onTogglePanels: () => void;
  onToggleBottomPanel: () => void;
  onOpenSettings: () => void;
  onOpenCommandBar: () => void;
  disabled?: boolean;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

export function useGlobalShortcuts(handlers: GlobalShortcutHandlers): void {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (ref.current.disabled) return;
      const typing = isTypingTarget(e.target);

      const overrides = useSettingsStore.getState().settings.customShortcuts;
      const action = matchShortcut(e, overrides);
      if (!action) return;

      const isModifierAction = e.ctrlKey || e.metaKey || e.altKey;
      if (typing && !isModifierAction) return;
      if (
        typing &&
        (action === 'edit.undo' ||
          action === 'edit.redo' ||
          action === 'edit.delete' ||
          action === 'edit.rippleDelete' ||
          action === 'edit.copy' ||
          action === 'edit.cut' ||
          action === 'edit.paste')
      ) {
        return;
      }

      switch (action) {
        case 'file.new':
          e.preventDefault();
          ref.current.onNew();
          break;
        case 'file.open':
          e.preventDefault();
          ref.current.onOpen();
          break;
        case 'file.save':
          e.preventDefault();
          ref.current.onSave();
          break;
        case 'file.saveAs':
          e.preventDefault();
          ref.current.onSaveAs();
          break;
        case 'edit.undo':
          e.preventDefault();
          undoCommand(1);
          break;
        case 'edit.redo':
          e.preventDefault();
          redoCommand(1);
          break;
        case 'edit.delete': {
          const ids = useDocumentStore.getState().selectedClipIds;
          if (ids.length > 0) {
            e.preventDefault();
            removeClips(ids);
          }
          break;
        }
        case 'edit.copy': {
          const ids = useDocumentStore.getState().selectedClipIds;
          if (ids.length > 0) {
            e.preventDefault();
            copyClips(ids);
          }
          break;
        }
        case 'edit.cut': {
          const ids = useDocumentStore.getState().selectedClipIds;
          if (ids.length > 0) {
            e.preventDefault();
            cutClips(ids);
          }
          break;
        }
        case 'edit.paste': {
          const pasted = pasteClipsAtTime(playbackEngine.getTimeSec());
          if (pasted.length > 0) {
            e.preventDefault();
          }
          break;
        }
        case 'edit.rippleDelete': {
          const ids = useDocumentStore.getState().selectedClipIds;
          if (ids.length > 0) {
            e.preventDefault();
            rippleDeleteClips(ids);
          }
          break;
        }
        case 'edit.splitAtPlayhead': {
          e.preventDefault();
          splitClipsAtPlayhead(playbackEngine.getTimeSec());
          break;
        }
        case 'edit.duplicate': {
          const ids = useDocumentStore.getState().selectedClipIds;
          if (ids.length > 0) {
            e.preventDefault();
            duplicateClips(ids);
          }
          break;
        }
        case 'edit.addMarker':
          e.preventDefault();
          addMarker({ timeSec: playbackEngine.getTimeSec() });
          break;
        case 'playback.toggle':
          e.preventDefault();
          playbackEngine.togglePlay();
          break;
        case 'playback.shuttleReverse':
          e.preventDefault();
          playbackEngine.shuttleReverse();
          break;
        case 'playback.shuttlePause':
          e.preventDefault();
          playbackEngine.shuttlePause();
          break;
        case 'playback.shuttleForward':
          e.preventDefault();
          playbackEngine.shuttleForward();
          break;
        case 'playback.stepBack':
          e.preventDefault();
          playbackEngine.stepFrames(-1);
          break;
        case 'playback.stepForward':
          e.preventDefault();
          playbackEngine.stepFrames(1);
          break;
        case 'playback.jumpStart':
          e.preventDefault();
          playbackEngine.jumpToStart();
          break;
        case 'playback.jumpEnd':
          e.preventDefault();
          playbackEngine.jumpToEnd();
          break;
        case 'view.zoomIn':
          e.preventDefault();
          ref.current.onZoomIn();
          break;
        case 'view.zoomOut':
          e.preventDefault();
          ref.current.onZoomOut();
          break;
        case 'view.zoom100':
          e.preventDefault();
          ref.current.onZoom100();
          break;
        case 'view.timelineZoomToFit':
          e.preventDefault();
          ref.current.onTimelineZoomToFit();
          break;
        case 'view.togglePanels':
          e.preventDefault();
          ref.current.onTogglePanels();
          break;
        case 'view.toggleBottomPanel':
          e.preventDefault();
          ref.current.onToggleBottomPanel();
          break;
        case 'app.openSettings':
          e.preventDefault();
          ref.current.onOpenSettings();
          break;
        case 'app.commandBar':
          e.preventDefault();
          ref.current.onOpenCommandBar();
          break;
        case 'tool.select':
          useDocumentStore.getState().setActiveTool('select');
          break;
        case 'tool.razor':
          useDocumentStore.getState().setActiveTool('razor');
          break;
        case 'tool.trim':
          useDocumentStore.getState().setActiveTool('trim');
          break;
        case 'tool.hand':
          useDocumentStore.getState().setActiveTool('hand');
          break;
        case 'tool.zoom':
          useDocumentStore.getState().setActiveTool('zoom');
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
