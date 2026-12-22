import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface BridgeDiscovery {
  pid: number;
  port: number;
  token: string;
  version: string;
  startedAt: number;
}

export function resolveDiscoveryPath(): string {
  const override = process.env.TIMLINE_BRIDGE_FILE?.trim();
  if (override) return override;

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA?.trim();
    if (localAppData) return path.join(localAppData, 'timline', 'mcp-bridge.json');
  } else if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Caches', 'timline', 'mcp-bridge.json');
  } else {
    const xdg = process.env.XDG_CACHE_HOME?.trim();
    if (xdg) return path.join(xdg, 'timline', 'mcp-bridge.json');
    return path.join(os.homedir(), '.cache', 'timline', 'mcp-bridge.json');
  }
  return path.join(os.tmpdir(), 'timline', 'mcp-bridge.json');
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function readBridgeDiscovery(): BridgeDiscovery | null {
  const filePath = resolveDiscoveryPath();
  if (!existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<BridgeDiscovery>;
    if (
      typeof parsed.pid === 'number' &&
      typeof parsed.port === 'number' &&
      typeof parsed.token === 'string' &&
      parsed.port > 0 &&
      parsed.token.length > 0 &&
      isPidAlive(parsed.pid)
    ) {
      return {
        pid: parsed.pid,
        port: parsed.port,
        token: parsed.token,
        version: typeof parsed.version === 'string' ? parsed.version : '0.0.0',
        startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : 0,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export async function checkLiveBridgeHealth(
  discovery: BridgeDiscovery
): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${discovery.port}/health`, {
      headers: { Authorization: `Bearer ${discovery.token}` },
      signal: AbortSignal.timeout(1200),
    });
    if (!res.ok) return false;
    const json = (await res.json()) as { ok?: boolean };
    return json.ok === true;
  } catch {
    return false;
  }
}

export async function callLiveBridgeRpc(
  discovery: BridgeDiscovery,
  method: string,
  params: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  const res = await fetch(`http://127.0.0.1:${discovery.port}/rpc`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${discovery.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ method, params }),
    signal: AbortSignal.timeout(45_000),
  });
  const json = (await res.json()) as {
    ok?: boolean;
    result?: Record<string, unknown>;
    error?: string;
  };
  if (!res.ok || !json.ok) {
    throw new Error(json.error || `Ошибка live-моста Timline (HTTP ${res.status})`);
  }
  return json.result ?? {};
}
