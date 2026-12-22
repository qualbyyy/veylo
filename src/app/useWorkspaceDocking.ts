import { useCallback, useEffect, useState } from 'react';
import { useSettingsStore } from '../core/settings';

export const EDGE_PAD = 6;
export const PANEL_GAP = 6;
export const TOP_PAD = 6;
export const BOTTOM_PAD = 6;
export const TOOLBAR_W = 48;

export const LEFT_PANEL_MIN_W = 200;
export const LEFT_PANEL_MAX_W = 380;
export const LEFT_PANEL_DEFAULT_W = 260;

export const RIGHT_PANEL_MIN_W = 240;
export const RIGHT_PANEL_MAX_W = 440;
export const RIGHT_PANEL_DEFAULT_W = 290;

export const BOTTOM_PANEL_MIN_H = 120;
export const BOTTOM_PANEL_MAX_H = 420;
export const BOTTOM_COLLAPSED_H = 32;
export const BOTTOM_DEFAULT_H = 200;

export interface UseWorkspaceDockingOptions {
  showToolbar: boolean;
  showLeftPanel: boolean;
  showRightPanel: boolean;
  showBottomPanel: boolean;
  bottomCollapsed: boolean;
}

export function useWorkspaceDocking(opts: UseWorkspaceDockingOptions) {
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const [viewportSize, setViewportSize] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  useEffect(() => {
    const onResize = () => setViewportSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const [leftPreview, setLeftPreview] = useState<number | null>(null);
  const [rightPreview, setRightPreview] = useState<number | null>(null);
  const [bottomPreview, setBottomPreview] = useState<number | null>(null);
  const [floatingPreview, setFloatingPreview] = useState<{ x: number; y: number } | null>(null);

  const uiScaleRatio = settings.uiScale / 100;

  const leftWidth = Math.min(
    LEFT_PANEL_MAX_W,
    Math.max(
      LEFT_PANEL_MIN_W,
      leftPreview ?? settings.leftPanelWidth ?? Math.round(LEFT_PANEL_DEFAULT_W * uiScaleRatio)
    )
  );

  const rightWidth = Math.min(
    RIGHT_PANEL_MAX_W,
    Math.max(
      RIGHT_PANEL_MIN_W,
      rightPreview ?? settings.rightPanelWidth ?? Math.round(RIGHT_PANEL_DEFAULT_W * uiScaleRatio)
    )
  );

  const maxBottomForViewport = Math.max(
    BOTTOM_PANEL_MIN_H,
    Math.min(BOTTOM_PANEL_MAX_H, viewportSize.h - 280)
  );
  const rawBottomH =
    bottomPreview ?? settings.bottomPanelHeight ?? Math.round(BOTTOM_DEFAULT_H * uiScaleRatio);
  const resolvedBottomH = Math.min(
    maxBottomForViewport,
    Math.max(BOTTOM_PANEL_MIN_H, rawBottomH)
  );
  const bottomHeight = opts.showBottomPanel
    ? opts.bottomCollapsed
      ? BOTTOM_COLLAPSED_H
      : resolvedBottomH
    : 0;
  const dockBottomInset = BOTTOM_PAD + (opts.showBottomPanel ? bottomHeight + PANEL_GAP : 0);

  const startHorizontalResize = useCallback(
    (
      e: React.PointerEvent,
      initial: number,
      min: number,
      max: number,
      sign: 1 | -1,
      setPreview: (v: number | null) => void,
      commit: (v: number) => void
    ) => {
      e.preventDefault();
      const startX = e.clientX;
      let latest = initial;
      const onMove = (ev: PointerEvent) => {
        const next = Math.min(max, Math.max(min, Math.round(initial + (ev.clientX - startX) * sign)));
        latest = next;
        setPreview(next);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        setPreview(null);
        commit(latest);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    []
  );

  const handleLeftResizePointerDown = useCallback(
    (e: React.PointerEvent) => {
      const sign = settings.panelArrangement === 'swapped' ? -1 : 1;
      startHorizontalResize(
        e,
        leftWidth,
        LEFT_PANEL_MIN_W,
        LEFT_PANEL_MAX_W,
        sign,
        setLeftPreview,
        (w) => updateSettings({ leftPanelWidth: w })
      );
    },
    [leftWidth, settings.panelArrangement, startHorizontalResize, updateSettings]
  );

  const handleRightResizePointerDown = useCallback(
    (e: React.PointerEvent) => {
      const sign = settings.panelArrangement === 'swapped' ? 1 : -1;
      startHorizontalResize(
        e,
        rightWidth,
        RIGHT_PANEL_MIN_W,
        RIGHT_PANEL_MAX_W,
        sign,
        setRightPreview,
        (w) => updateSettings({ rightPanelWidth: w })
      );
    },
    [rightWidth, settings.panelArrangement, startHorizontalResize, updateSettings]
  );

  const handleBottomResizePointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      const startY = e.clientY;
      const startH = resolvedBottomH;
      let latest = startH;
      const onMove = (ev: PointerEvent) => {
        const delta = startY - ev.clientY;
        const next = Math.min(
          maxBottomForViewport,
          Math.max(BOTTOM_PANEL_MIN_H, Math.round(startH + delta))
        );
        latest = next;
        setBottomPreview(next);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        setBottomPreview(null);
        updateSettings({ bottomPanelHeight: latest });
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [resolvedBottomH, maxBottomForViewport, updateSettings]
  );

  const handleFloatingToolbarDragStart = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const origin = settings.toolbarFloatingPos ?? { x: 16, y: 56 };
      let latest = origin;
      const onMove = (ev: PointerEvent) => {
        latest = {
          x: Math.max(8, Math.min(viewportSize.w - 64, Math.round(origin.x + (ev.clientX - startX)))),
          y: Math.max(46, Math.min(viewportSize.h - 64, Math.round(origin.y + (ev.clientY - startY)))),
        };
        setFloatingPreview(latest);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        setFloatingPreview(null);
        updateSettings({ toolbarFloatingPos: latest });
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [settings.toolbarFloatingPos, viewportSize.w, viewportSize.h, updateSettings]
  );

  return {
    leftWidth,
    rightWidth,
    bottomHeight,
    dockBottomInset,
    floatingToolbarPos: floatingPreview ?? settings.toolbarFloatingPos ?? { x: 16, y: 56 },
    handleLeftResizePointerDown,
    handleRightResizePointerDown,
    handleBottomResizePointerDown,
    handleFloatingToolbarDragStart,
    resetLeftWidth: () => updateSettings({ leftPanelWidth: null }),
    resetRightWidth: () => updateSettings({ rightPanelWidth: null }),
    resetBottomHeight: () => updateSettings({ bottomPanelHeight: null }),
  };
}
