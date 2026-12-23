import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearRecentProjects,
  loadRecentProjects,
  recordRecentProject,
  removeRecentProject,
} from '../src/core/recentProjects';
import { sanitizeSettings, useSettingsStore } from '../src/core/settings';
import {
  findShortcutConflict,
  matchShortcut,
  SHORTCUT_DEFINITIONS,
} from '../src/core/shortcuts';
import {
  applyThemeToDom,
  normalizeUiScale,
  THEME_PRESETS,
} from '../src/core/themes';
import { isBlockedWebViewport } from '../src/ui/WebMobileGate';

describe('Settings, themes, shortcuts, recentProjects & WebMobileGate', () => {
  beforeEach(() => {
    localStorage.clear();
    clearRecentProjects();
  });

  it('applies theme presets and clamps uiScale to 80..120', () => {
    expect(THEME_PRESETS.map((p) => p.id)).toEqual(['obsidian', 'studio']);
    expect(normalizeUiScale(50)).toBe(80);
    expect(normalizeUiScale(200)).toBe(120);
    expect(normalizeUiScale('large')).toBe(112);

    applyThemeToDom({ themeId: 'obsidian', uiScale: 95 });
    expect(document.documentElement.dataset.theme).toBe('obsidian');
    expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('0.950');
  });

  it('sanitizes corrupt settings and clamps bottomPanelHeight', () => {
    const clean = sanitizeSettings({
      themeId: 'invalid',
      uiScale: 999,
      bottomPanelHeight: 900,
      leftPanelWidth: 50,
      customCanvasBg: 'not-a-color',
    });
    expect(clean.themeId).toBe('obsidian');
    expect(clean.uiScale).toBe(120);
    expect(clean.bottomPanelHeight).toBe(420);
    expect(clean.leftPanelWidth).toBe(200);
    expect(clean.customCanvasBg).toBeNull();
    expect(clean.ytdlpCookiesBrowser).toBe('auto');
    expect(clean.mcpEnabled).toBe(true);

    // Скрытие ИИ не отключает MCP-мост
    const decoupled = sanitizeSettings({ hideAi: true, mcpEnabled: true });
    expect(decoupled.hideAi).toBe(true);
    expect(decoupled.mcpEnabled).toBe(true);

    const explicitFile = sanitizeSettings({ ytdlpCookiesBrowser: null, ytdlpCookiesPath: '/tmp/cookies.txt' });
    expect(explicitFile.ytdlpCookiesBrowser).toBeNull();
    expect(explicitFile.ytdlpCookiesPath).toBe('/tmp/cookies.txt');
  });

  it('defaults old or invalid preview settings to half quality', () => {
    expect(sanitizeSettings({}).previewQuality).toBe('half');
    expect(sanitizeSettings({ previewQuality: 0.5 }).previewQuality).toBe('half');
    expect(sanitizeSettings({ previewQuality: 'full' }).previewQuality).toBe('full');
  });

  it('restores the last preview quality from persisted settings', async () => {
    vi.useFakeTimers();
    try {
      const { load, updateSettings } = useSettingsStore.getState();
      await load();
      expect(useSettingsStore.getState().settings.previewQuality).toBe('half');
      updateSettings({ previewQuality: 'quarter' });
      await vi.advanceTimersByTimeAsync(150);
      expect(useSettingsStore.getState().settings.previewQuality).toBe('quarter');

      updateSettings({ previewQuality: 'full' });
      await load();
      expect(useSettingsStore.getState().settings.previewQuality).toBe('quarter');
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
      localStorage.clear();
      await useSettingsStore.getState().load();
    }
  });

  it('has no default shortcut conflicts and detects overrides', () => {
    for (const def of SHORTCUT_DEFINITIONS) {
      const conflict = findShortcutConflict(def.id, def.defaultCombo);
      expect(conflict, `Conflict for ${def.id}`).toBeNull();
    }

    expect(
      matchShortcut({
        code: 'Backquote',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: false,
      })
    ).toBe('view.toggleBottomPanel');

    expect(findShortcutConflict('file.new', 'Ctrl+KeyS')?.id).toBe('file.save');

    const key = (code: string, mods: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {}) => ({
      code,
      ctrlKey: mods.ctrlKey ?? false,
      metaKey: false,
      shiftKey: mods.shiftKey ?? false,
      altKey: mods.altKey ?? false,
    });
    expect(matchShortcut(key('KeyC', { ctrlKey: true }))).toBe('edit.copy');
    expect(matchShortcut(key('KeyX', { ctrlKey: true }))).toBe('edit.cut');
    expect(matchShortcut(key('KeyV', { ctrlKey: true }))).toBe('edit.paste');
    expect(matchShortcut(key('Delete', { shiftKey: true }))).toBe('edit.rippleDelete');
    expect(matchShortcut(key('Backspace', { shiftKey: true }))).toBe('edit.rippleDelete');
    expect(matchShortcut(key('KeyZ', { shiftKey: true }))).toBe('view.timelineZoomToFit');
  });

  it('deduplicates, caps and removes recent projects', () => {
    recordRecentProject({ name: 'Alpha', format: 'timline', path: '/a/alpha.timline' });
    recordRecentProject({ name: 'Alpha updated', format: 'timline', path: '/a/alpha.timline' });
    const list = loadRecentProjects();
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe('Alpha updated');

    const afterRemove = removeRecentProject(list[0].id);
    expect(afterRemove).toHaveLength(0);
  });

  it('blocks narrow viewports only in web demo mode', () => {
    expect(isBlockedWebViewport(500, true)).toBe(true);
    expect(isBlockedWebViewport(1024, true)).toBe(false);
    expect(isBlockedWebViewport(500, false)).toBe(false);
  });
});
