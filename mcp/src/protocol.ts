import { readFileSync, writeFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { APP_CONFIG } from '../../src/core/appConfig';
import { APP_VERSION } from '../../src/core/appInfo';
import { DOMAIN_TOOL_NAMES, listMcpTools, MCP_PREFIX } from './toolsCatalog';

export type RpcExecutor = (
  method: string,
  params?: Record<string, unknown>
) => Promise<Record<string, unknown>>;

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
}

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const PROJECT_EXT = `.${APP_CONFIG.fileExtension}`;

function assertProjectPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new Error('Укажите непустой путь к файлу');
  }
  const resolved = path.resolve(trimmed);
  if (!resolved.toLowerCase().endsWith(PROJECT_EXT) && !resolved.toLowerCase().endsWith('.timline')) {
    throw new Error(`Поддерживаются только файлы ${PROJECT_EXT} и .timline`);
  }
  return resolved;
}

function asJsonText(data: unknown): { content: Array<{ type: 'text'; text: string }> } {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
  };
}

export async function handleJsonRpcRequest(
  req: JsonRpcRequest,
  execRpc: RpcExecutor
): Promise<JsonRpcResponse | null> {
  const id = req.id ?? null;
  const method = req.method;

  if (typeof method !== 'string') {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32600, message: 'Invalid Request: missing method' },
    };
  }

  // Notifications have no id
  if (method.startsWith('notifications/')) {
    return null;
  }

  const params =
    req.params && typeof req.params === 'object' && !Array.isArray(req.params)
      ? req.params
      : {};

  try {
    switch (method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion:
              typeof params.protocolVersion === 'string'
                ? params.protocolVersion
                : '2025-03-26',
            capabilities: {
              tools: {},
              resources: {},
              prompts: {},
            },
            serverInfo: {
              name: `${APP_CONFIG.id}-mcp`,
              version: APP_VERSION,
            },
          },
        };

      case 'ping':
        return { jsonrpc: '2.0', id, result: {} };

      case 'tools/list':
        return {
          jsonrpc: '2.0',
          id,
          result: { tools: listMcpTools() },
        };

      case 'tools/call': {
        const toolName = typeof params.name === 'string' ? params.name : '';
        const args =
          params.arguments &&
          typeof params.arguments === 'object' &&
          !Array.isArray(params.arguments)
            ? (params.arguments as Record<string, unknown>)
            : {};

        try {
          let result: Record<string, unknown>;
          if (toolName === `${MCP_PREFIX}status`) {
            result = await execRpc('get_status');
          } else if (toolName === `${MCP_PREFIX}get_document`) {
            result = await execRpc('get_document');
          } else if (toolName === `${MCP_PREFIX}new_document`) {
            result = await execRpc('new_document', args);
          } else if (toolName === `${MCP_PREFIX}undo`) {
            result = await execRpc('undo', args);
          } else if (toolName === `${MCP_PREFIX}redo`) {
            result = await execRpc('redo', args);
          } else if (toolName === `${MCP_PREFIX}batch`) {
            result = await execRpc('execute_batch', args);
          } else if (toolName === `${MCP_PREFIX}open_file`) {
            const filePath = assertProjectPath(String(args.path ?? ''));
            const stat = statSync(filePath);
            if (stat.size > MAX_FILE_BYTES) {
              throw new Error(`Файл превышает лимит 20 МБ (${stat.size} байт)`);
            }
            const bytes = readFileSync(filePath);
            result = await execRpc('open_file_bytes', {
              path: filePath,
              base64: bytes.toString('base64'),
            });
          } else if (toolName === `${MCP_PREFIX}save_file`) {
            const filePath = assertProjectPath(String(args.path ?? ''));
            const built = await execRpc('build_document_bytes');
            const base64 = typeof built.base64 === 'string' ? built.base64 : '';
            if (!base64) throw new Error('Не удалось сериализовать документ');
            const buf = Buffer.from(base64, 'base64');
            writeFileSync(filePath, buf);
            result = { ok: true, path: filePath, size: buf.byteLength };
          } else if (toolName.startsWith(MCP_PREFIX)) {
            const domainName = toolName.slice(MCP_PREFIX.length);
            if (!DOMAIN_TOOL_NAMES.has(domainName)) {
              throw new Error(`Неизвестный инструмент MCP: ${toolName}`);
            }
            result = await execRpc('execute_tool', { name: domainName, args });
          } else {
            throw new Error(`Неизвестный инструмент MCP: ${toolName}`);
          }

          return {
            jsonrpc: '2.0',
            id,
            result: asJsonText(result),
          };
        } catch (toolErr) {
          const message = toolErr instanceof Error ? toolErr.message : String(toolErr);
          return {
            jsonrpc: '2.0',
            id,
            result: {
              isError: true,
              content: [{ type: 'text', text: message }],
            },
          };
        }
      }

      case 'resources/list':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            resources: [
              {
                uri: `${APP_CONFIG.id}://document`,
                name: 'Текущий документ',
                mimeType: 'application/json',
              },
              {
                uri: `${APP_CONFIG.id}://tools`,
                name: 'Каталог инструментов',
                mimeType: 'application/json',
              },
            ],
          },
        };

      case 'resources/read': {
        const uri = typeof params.uri === 'string' ? params.uri : '';
        if (uri === `${APP_CONFIG.id}://document`) {
          const doc = await execRpc('get_document');
          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [
                {
                  uri,
                  mimeType: 'application/json',
                  text: JSON.stringify(doc, null, 2),
                },
              ],
            },
          };
        }
        if (uri === `${APP_CONFIG.id}://tools`) {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [
                {
                  uri,
                  mimeType: 'application/json',
                  text: JSON.stringify(listMcpTools(), null, 2),
                },
              ],
            },
          };
        }
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32002, message: `Ресурс не найден: ${uri}` },
        };
      }

      case 'prompts/list':
        return { jsonrpc: '2.0', id, result: { prompts: [] } };

      case 'prompts/get':
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Промпты не настроены' },
        };

      default:
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Метод не найден: ${method}` },
        };
    }
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32603,
        message: err instanceof Error ? err.message : String(err),
      },
    };
  }
}
