import { useCallback, useEffect, useState } from 'react';
import { APP_CONFIG } from '../core/appConfig';
import type { ContextMenuModel } from '../core/contextMenu';
import type { HomeSectionId } from '../ui/HomeScreen';
import type { SettingsTabId } from '../ui/settings/SettingsWorkspaceView';

export interface AppNotice {
  id: number;
  message: string;
  tone: 'info' | 'error';
}

export function useAppModals() {
  const [isHomeOpen, setIsHomeOpen] = useState(APP_CONFIG.features.homeScreen);
  const [homeSection, setHomeSection] = useState<HomeSectionId>('home');
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>('appearance');
  const [isCommandBarOpen, setIsCommandBarOpen] = useState(false);

  const [showLeftPanel, setShowLeftPanel] = useState(APP_CONFIG.features.leftPanel);
  const [showRightPanel, setShowRightPanel] = useState(APP_CONFIG.features.rightPanel);
  const [showBottomPanel, setShowBottomPanel] = useState(
    APP_CONFIG.features.bottomPanel && APP_CONFIG.features.bottomPanelDefaultOpen
  );
  const [bottomCollapsed, setBottomCollapsed] = useState(false);
  const [panelsCollapsed, setPanelsCollapsed] = useState(false);

  const [contextMenu, setContextMenu] = useState<ContextMenuModel | null>(null);
  const [notice, setNotice] = useState<AppNotice | null>(null);

  const showNotice = useCallback((message: string, tone: 'info' | 'error' = 'info') => {
    setNotice({ id: Date.now(), message, tone });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const openHomeSection = useCallback((section: HomeSectionId) => {
    setHomeSection(section);
    setIsHomeOpen(true);
  }, []);

  const openSettings = useCallback((tab: SettingsTabId = 'appearance') => {
    setSettingsTab(tab);
    setHomeSection('settings');
    setIsHomeOpen(true);
  }, []);

  const toggleSettings = useCallback(() => {
    if (isHomeOpen && homeSection === 'settings') {
      setIsHomeOpen(false);
      return;
    }
    setHomeSection('settings');
    setIsHomeOpen(true);
  }, [homeSection, isHomeOpen]);

  const toggleLeftPanel = useCallback(() => {
    if (!APP_CONFIG.features.leftPanel) return;
    setPanelsCollapsed(false);
    setShowLeftPanel((v) => !v);
  }, []);

  const toggleRightPanel = useCallback(() => {
    if (!APP_CONFIG.features.rightPanel) return;
    setPanelsCollapsed(false);
    setShowRightPanel((v) => !v);
  }, []);

  const toggleBottomPanel = useCallback(() => {
    if (!APP_CONFIG.features.bottomPanel) return;
    setShowBottomPanel((v) => !v);
  }, []);

  const toggleSidePanels = useCallback(() => {
    setPanelsCollapsed((v) => !v);
  }, []);

  const isSettingsOpen = isHomeOpen && homeSection === 'settings';

  return {
    isHomeOpen,
    setIsHomeOpen,
    homeSection,
    setHomeSection,
    openHomeSection,
    isSettingsOpen,
    settingsTab,
    setSettingsTab,
    openSettings,
    toggleSettings,
    isCommandBarOpen,
    setIsCommandBarOpen,
    showLeftPanel: APP_CONFIG.features.leftPanel && !panelsCollapsed && showLeftPanel,
    showRightPanel: APP_CONFIG.features.rightPanel && !panelsCollapsed && showRightPanel,
    showBottomPanel: APP_CONFIG.features.bottomPanel && !panelsCollapsed && showBottomPanel,
    setShowRightPanel,
    setPanelsCollapsed,
    bottomCollapsed,
    setBottomCollapsed,
    toggleLeftPanel,
    toggleRightPanel,
    toggleBottomPanel,
    toggleSidePanels,
    contextMenu,
    setContextMenu,
    notice,
    showNotice,
  };
}
