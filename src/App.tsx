import { useEffect, useRef, useState } from 'react';
import { useAppModals } from './app/useAppModals';
import { useAutosaveGuard } from './app/useAutosaveGuard';
import { useFileHandlers } from './app/useFileHandlers';
import { useGlobalShortcuts } from './app/useGlobalShortcuts';
import { useMcpBridge } from './app/useMcpBridge';
import { useMenuModel } from './app/useMenuModel';
import { useWorkspaceDocking } from './app/useWorkspaceDocking';
import { APP_CONFIG } from './core/appConfig';
import {
  addClip,
  hasClipboardClips,
  loadDocument,
  pasteClipsAtTime,
  redoCommand,
  undoCommand,
} from './core/commands';
import { buildEditableContextMenu, buildViewportContextMenu } from './core/contextMenu';
import { useSettingsStore } from './core/settings';
import { useDocumentStore } from './core/store';
import { playbackEngine } from './engine/playbackEngine';
import { IS_WEB_DEMO } from './platform/io';
import { AiTaskIndicator } from './ui/AiTaskIndicator';
import { CommandBar } from './ui/CommandBar';
import { ContextMenu } from './ui/ContextMenu';
import { HomeScreen } from './ui/HomeScreen';
import { BottomPanelSlot } from './ui/slots/BottomPanelSlot';
import { LeftPanelSlot } from './ui/slots/LeftPanelSlot';
import { RightPanelSlot } from './ui/slots/RightPanelSlot';
import { ViewportSlot, type ViewportHandle } from './ui/slots/ViewportSlot';
import { TopBar } from './ui/TopBar';
import { UnsavedChangesModal } from './ui/UnsavedChangesModal';

export function App() {
  const viewportRef = useRef<ViewportHandle | null>(null);
  const [exportFocusSignal, setExportFocusSignal] = useState(0);
  const [timelineZoomToFitSignal, setTimelineZoomToFitSignal] = useState(0);
  const loadSettings = useSettingsStore((s) => s.load);
  const panelArrangement = useSettingsStore((s) => s.settings.panelArrangement);
  const animationsEnabled = useSettingsStore((s) => s.settings.animationsEnabled);
  const hideAi = useSettingsStore((s) => s.settings.hideAi);
  const docName = useDocumentStore((s) => s.doc.name);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    document.documentElement.dataset.motion = animationsEnabled ? 'on' : 'off';
  }, [animationsEnabled]);

  useMcpBridge();

  const modals = useAppModals();
  const autosave = useAutosaveGuard();
  const files = useFileHandlers({
    guardUnsaved: autosave.guardUnsaved,
    onEnterWorkspace: () => modals.setIsHomeOpen(false),
    showNotice: modals.showNotice,
  });

  const docking = useWorkspaceDocking({
    showToolbar: APP_CONFIG.features.toolbar,
    showLeftPanel: modals.showLeftPanel,
    showRightPanel: modals.showRightPanel,
    showBottomPanel: modals.showBottomPanel,
    bottomCollapsed: modals.bottomCollapsed,
  });

  const aiEnabled = APP_CONFIG.features.ai && !hideAi && !IS_WEB_DEMO;

  useGlobalShortcuts({
    disabled:
      modals.isHomeOpen ||
      modals.isCommandBarOpen ||
      Boolean(autosave.pendingUnsaved),
    onNew: () => modals.openHomeSection('create'),
    onOpen: files.requestOpenProject,
    onSave: () => void files.handleSaveProject(),
    onSaveAs: () => void files.handleSaveAsProject(),
    onZoomIn: () => viewportRef.current?.zoomIn(),
    onZoomOut: () => viewportRef.current?.zoomOut(),
    onZoom100: () => viewportRef.current?.resetZoom100(),
    onTimelineZoomToFit: () => setTimelineZoomToFitSignal((n) => n + 1),
    onTogglePanels: modals.toggleSidePanels,
    onToggleBottomPanel: modals.toggleBottomPanel,
    onOpenSettings: modals.toggleSettings,
    onOpenCommandBar: () => {
      if (aiEnabled) modals.setIsCommandBarOpen(true);
    },
  });

  const { menuState, menuActions } = useMenuModel({
    showLeftPanel: modals.showLeftPanel,
    showRightPanel: modals.showRightPanel,
    showBottomPanel: modals.showBottomPanel,
    onNew: () => modals.openHomeSection('create'),
    onOpen: files.requestOpenProject,
    onSave: () => void files.handleSaveProject(),
    onSaveAs: () => void files.handleSaveAsProject(),
    onGoHome: () => modals.openHomeSection('home'),
    onZoomIn: () => viewportRef.current?.zoomIn(),
    onZoomOut: () => viewportRef.current?.zoomOut(),
    onZoom100: () => viewportRef.current?.resetZoom100(),
    onToggleLeftPanel: modals.toggleLeftPanel,
    onToggleRightPanel: modals.toggleRightPanel,
    onToggleBottomPanel: modals.toggleBottomPanel,
    onOpenSettings: () => modals.openSettings('appearance'),
    onOpenAbout: () => modals.openSettings('about'),
  });

  const handleGlobalContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const target = e.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      modals.setContextMenu(buildEditableContextMenu(target, e.clientX, e.clientY));
    }
  };

  const handleViewportContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const temporal = useDocumentStore.temporal.getState();
    modals.setContextMenu(
      buildViewportContextMenu(e.clientX, e.clientY, {
        canUndo: temporal.pastStates.length > 0,
        canRedo: temporal.futureStates.length > 0,
        canPaste: hasClipboardClips(),
        onAddItem: () =>
          addClip({
            kind: 'title',
            startSec: playbackEngine.getTimeSec(),
            durationSec: 4,
            text: 'Новый титр',
          }),
        onAddColor: () =>
          addClip({
            kind: 'color',
            startSec: playbackEngine.getTimeSec(),
            durationSec: 5,
            color: '#1e293b',
          }),
        onPaste: () => pasteClipsAtTime(playbackEngine.getTimeSec()),
        onFitView: () => viewportRef.current?.fitToView(),
        onUndo: () => {
          undoCommand(1);
        },
        onRedo: () => {
          redoCommand(1);
        },
        onOpenSettings: () => modals.openSettings('appearance'),
      })
    );
  };

  const handleOpenExport = () => {
    modals.setPanelsCollapsed(false);
    modals.setShowRightPanel(true);
    setExportFocusSignal((n) => n + 1);
  };

  const leftEl = modals.showLeftPanel && (
    <div style={{ width: docking.leftWidth }} className="relative h-full shrink-0">
      <LeftPanelSlot onOpenContextMenu={modals.setContextMenu} />
      <div
        role="separator"
        onPointerDown={docking.handleLeftResizePointerDown}
        onDoubleClick={docking.resetLeftWidth}
        className="absolute inset-y-4 -right-1.5 z-10 w-2 cursor-ew-resize rounded-full hover:bg-[var(--m-primary)]/35"
      />
    </div>
  );

  const rightEl = modals.showRightPanel && (
    <div style={{ width: docking.rightWidth }} className="relative h-full shrink-0">
      <div
        role="separator"
        onPointerDown={docking.handleRightResizePointerDown}
        onDoubleClick={docking.resetRightWidth}
        className="absolute inset-y-4 -left-1.5 z-10 w-2 cursor-ew-resize rounded-full hover:bg-[var(--m-primary)]/35"
      />
      <RightPanelSlot exportFocusSignal={exportFocusSignal} />
    </div>
  );

  const isSwapped = panelArrangement === 'swapped';
  const homeVisible = modals.isHomeOpen && APP_CONFIG.features.homeScreen;

  return (
    <div
      className="flex h-dvh w-screen flex-col overflow-hidden bg-[var(--bg-shell)] text-paper-ink"
      onContextMenu={handleGlobalContextMenu}
    >
      <TopBar
        menuState={menuState}
        menuActions={menuActions}
        showAiButton={aiEnabled}
        isHomeOpen={homeVisible}
        isSettingsOpen={modals.isSettingsOpen}
        onOpenCommandBar={() => modals.setIsCommandBarOpen(true)}
        onOpenSettings={modals.toggleSettings}
        onOpenExport={handleOpenExport}
      />

      {homeVisible ? (
        <HomeScreen
          isOpen={homeVisible}
          section={modals.homeSection}
          onSectionChange={modals.setHomeSection}
          activeSettingsTab={modals.settingsTab}
          onSettingsTabChange={modals.setSettingsTab}
          activeDocumentName={docName}
          onReturnToWorkspace={() => modals.setIsHomeOpen(false)}
          onCreateProject={files.requestNewProject}
          onOpenProject={files.requestOpenProject}
          onOpenRecent={files.handleOpenRecentProject}
          onRestoreDraft={(draftDoc, filePath) => {
            autosave.guardUnsaved('восстановить черновик', () => {
              loadDocument(draftDoc, filePath);
              modals.setIsHomeOpen(false);
              modals.showNotice(`Восстановлен черновик «${draftDoc.name}»`);
            });
          }}
          showBottomPanel={modals.showBottomPanel}
          onToggleBottomPanel={modals.toggleBottomPanel}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-2.5">
          <div className="relative flex min-h-0 flex-1 gap-2.5">
            {isSwapped ? rightEl : leftEl}
            <ViewportSlot ref={viewportRef} onContextMenu={handleViewportContextMenu} />
            {isSwapped ? leftEl : rightEl}
          </div>
          {modals.showBottomPanel && (
            <BottomPanelSlot
              collapsed={modals.bottomCollapsed}
              height={docking.bottomHeight}
              onToggleCollapse={() => modals.setBottomCollapsed((v) => !v)}
              onResizePointerDown={docking.handleBottomResizePointerDown}
              onResetHeight={docking.resetBottomHeight}
              onOpenContextMenu={modals.setContextMenu}
              zoomToFitSignal={timelineZoomToFitSignal}
            />
          )}
        </div>
      )}

      {modals.notice && (
        <div
          role="status"
          aria-live="polite"
          className={`animate-rise fixed bottom-8 left-1/2 z-[85] -translate-x-1/2 rounded-full px-4 py-2 text-[12px] font-medium ui-surface-shadow ${
            modals.notice.tone === 'error'
              ? 'bg-paper-danger text-[#1E0504]'
              : 'bg-[var(--bg-modal)] text-paper-ink'
          }`}
        >
          {modals.notice.message}
        </div>
      )}

      {aiEnabled && (
        <CommandBar
          open={modals.isCommandBarOpen}
          onClose={() => modals.setIsCommandBarOpen(false)}
          onOpenAiSettings={() => modals.openSettings('ai')}
        />
      )}
      {aiEnabled && <AiTaskIndicator onOpen={() => modals.setIsCommandBarOpen(true)} />}
      <UnsavedChangesModal
        open={Boolean(autosave.pendingUnsaved)}
        documentName={docName}
        actionLabel={autosave.pendingUnsaved?.label}
        onSave={() => void autosave.resolveUnsaved('save')}
        onDiscard={() => void autosave.resolveUnsaved('discard')}
        onCancel={autosave.cancelUnsaved}
      />
      <ContextMenu menu={modals.contextMenu} onClose={() => modals.setContextMenu(null)} />
    </div>
  );
}
