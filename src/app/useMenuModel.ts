import { useMemo } from 'react';
import { APP_CONFIG } from '../core/appConfig';
import { addClip, redoCommand, removeClips, undoCommand } from '../core/commands';
import { useCanRedo, useCanUndo, useDocumentStore } from '../core/store';

export interface MenuBarState {
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  showLeftPanel: boolean;
  showRightPanel: boolean;
  showBottomPanel: boolean;
  hasBottomPanel: boolean;
  hasHomeScreen: boolean;
}

export interface MenuBarActions {
  onNew: () => void;
  onOpen: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onGoHome: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onAddItem: () => void;
  onDeleteSelected: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoom100: () => void;
  onToggleLeftPanel: () => void;
  onToggleRightPanel: () => void;
  onToggleBottomPanel: () => void;
  onOpenSettings: () => void;
  onOpenAbout: () => void;
}

export function useMenuModel(opts: {
  showLeftPanel: boolean;
  showRightPanel: boolean;
  showBottomPanel: boolean;
  onNew: () => void;
  onOpen: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onGoHome: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoom100: () => void;
  onToggleLeftPanel: () => void;
  onToggleRightPanel: () => void;
  onToggleBottomPanel: () => void;
  onOpenSettings: () => void;
  onOpenAbout: () => void;
}) {
  const canUndo = useCanUndo();
  const canRedo = useCanRedo();
  const hasSelection = useDocumentStore((s) => s.selectedClipIds.length > 0);

  const menuState: MenuBarState = useMemo(
    () => ({
      canUndo,
      canRedo,
      hasSelection,
      showLeftPanel: opts.showLeftPanel,
      showRightPanel: opts.showRightPanel,
      showBottomPanel: opts.showBottomPanel,
      hasBottomPanel: APP_CONFIG.features.bottomPanel,
      hasHomeScreen: APP_CONFIG.features.homeScreen,
    }),
    [
      canUndo,
      canRedo,
      hasSelection,
      opts.showLeftPanel,
      opts.showRightPanel,
      opts.showBottomPanel,
    ]
  );

  const menuActions: MenuBarActions = useMemo(
    () => ({
      onNew: opts.onNew,
      onOpen: opts.onOpen,
      onSave: opts.onSave,
      onSaveAs: opts.onSaveAs,
      onGoHome: opts.onGoHome,
      onUndo: () => {
        undoCommand(1);
      },
      onRedo: () => {
        redoCommand(1);
      },
      onAddItem: () => {
        addClip({ kind: 'title', text: 'Новый титр' });
      },
      onDeleteSelected: () => {
        removeClips(useDocumentStore.getState().selectedClipIds);
      },
      onZoomIn: opts.onZoomIn,
      onZoomOut: opts.onZoomOut,
      onZoom100: opts.onZoom100,
      onToggleLeftPanel: opts.onToggleLeftPanel,
      onToggleRightPanel: opts.onToggleRightPanel,
      onToggleBottomPanel: opts.onToggleBottomPanel,
      onOpenSettings: opts.onOpenSettings,
      onOpenAbout: opts.onOpenAbout,
    }),
    [
      opts.onNew,
      opts.onOpen,
      opts.onSave,
      opts.onSaveAs,
      opts.onGoHome,
      opts.onZoomIn,
      opts.onZoomOut,
      opts.onZoom100,
      opts.onToggleLeftPanel,
      opts.onToggleRightPanel,
      opts.onToggleBottomPanel,
      opts.onOpenSettings,
      opts.onOpenAbout,
    ]
  );

  return { menuState, menuActions };
}
