import { useEffect } from 'react';
import { APP_CONFIG } from '../core/appConfig';
import { useSettingsStore } from '../core/settings';
import { dispatchMcpMethod } from '../mcp/bridgeDispatch';
import { isTauri } from '../platform/io';

interface BridgeRequestPayload {
  id: string;
  method: string;
  params?: Record<string, unknown>;
}

export function useMcpBridge(): void {
  const mcpEnabled = useSettingsStore((s) => s.settings.mcpEnabled);

  useEffect(() => {
    if (!APP_CONFIG.features.mcpBridge || !mcpEnabled || !isTauri()) {
      return;
    }

    let cancelled = false;
    let unlisten: (() => void) | null = null;
    let queue: Promise<void> = Promise.resolve();

    void (async () => {
      const { invoke } = await import('@tauri-apps/api/core');
      const { listen } = await import('@tauri-apps/api/event');

      if (cancelled) return;

      unlisten = await listen<BridgeRequestPayload>(
        APP_CONFIG.mcpRequestEvent,
        (event) => {
          const payload = event.payload;
          if (!payload || typeof payload.id !== 'string' || typeof payload.method !== 'string') {
            return;
          }
          queue = queue.then(async () => {
            try {
              const result = await dispatchMcpMethod(
                payload.method,
                payload.params && typeof payload.params === 'object' ? payload.params : {}
              );
              await invoke('mcp_bridge_reply', {
                id: payload.id,
                result,
                error: null,
              });
            } catch (err) {
              const message = err instanceof Error ? err.message : String(err);
              await invoke('mcp_bridge_reply', {
                id: payload.id,
                result: null,
                error: message,
              }).catch(() => {});
            }
          });
        }
      );
    })();

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [mcpEnabled]);
}
